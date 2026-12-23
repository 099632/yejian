import { translate, type TranslationMessage } from '../../i18n/index.js'
import { recordApiCall, type ApiCallKind } from '../apiCalls.js'
import {
  DEFAULT_API_PATH,
  getActiveProtocol,
  useSettings,
  type ApiProtocol,
  type ApiProtocolChoice,
} from '../settings.js'
import { readMessageEvent } from './parseEvent.js'
import { sanitizeRequest } from './sanitize.js'
import { readServerSentEvents } from './sse.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
} from './types.js'

/** 官方 API 地址；用户可在设置里覆盖为兼容 Anthropic 的第三方地址 */
export const DEFAULT_API_ORIGIN = 'https://api.deepseek.com'
export const apiOrigin = () => useSettings.getState().apiOrigin || DEFAULT_API_ORIGIN

/** 显式指定站点（多张 API 卡各自测试时用），不传则跟随当前站点设置 */
export type ApiEndpoint = { origin: string; path: string; protocol?: ApiProtocolChoice }

/** 拼出 Messages 基址；显式站点的 origin 留空表示官方地址，path 留空回落到默认路径 */
export const apiBaseOf = (endpoint?: ApiEndpoint) => {
  const origin = (
    endpoint ? endpoint.origin.trim() || DEFAULT_API_ORIGIN : apiOrigin()
  ).replace(/\/+$/, '')
  const path = (
    endpoint
      ? endpoint.path.trim() || DEFAULT_API_PATH
      : useSettings.getState().apiPath || DEFAULT_API_PATH
  ).replace(/\/+$/, '')
  // 允许用户把版本段写在 origin 里（如 .../v1）；避免拼成 /v1/v1。
  return origin.endsWith(path) ? origin : `${origin}${path}`
}
const apiBase = () => apiBaseOf()

/** auto 协议的解析：探测失败时保守回落到 anthropic（官方站点形态） */
const resolveAutoProtocol = async (
  apiKey: string,
  endpoint: ApiEndpoint | undefined,
  signal: AbortSignal
): Promise<ApiProtocol> => {
  const { detectProtocol } = await import('./detect.js')
  const detected = await detectProtocol(apiKey, endpoint, signal)
  return detected === 'openai' ? 'openai' : 'anthropic'
}
/** 引用 Files API 上传的图片、调用 Anthropic 兼容 Files API 时必须携带 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

const hostOf = (url: string): string => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}

const kindOf = (path: string): ApiCallKind => {
  if (path.endsWith('/messages')) {
    return 'chat'
  }
  if (path.endsWith('/models')) {
    return 'probe'
  }
  return path.includes('/files') ? 'files' : 'other'
}

/** 只从请求体里取 model；不碰 headers，更不碰 Authorization */
const modelOf = (init: RequestInit): string | undefined => {
  if (typeof init.body !== 'string' || init.body.length > 200_000) {
    return undefined
  }
  try {
    const body = JSON.parse(init.body) as { model?: unknown }
    return typeof body.model === 'string' ? body.model : undefined
  } catch {
    return undefined
  }
}

const requestIdOf = (response: Response): string | undefined =>
  response.headers.get('x-oneapi-request-id') ?? response.headers.get('x-request-id') ?? undefined

/** 统一出口：所有 API 调用都在这里记一条日志（只记元数据，不含 Key 与正文） */
export const request = async (url: string, init: RequestInit): Promise<Response> => {
  const started = Date.now()
  const path = pathOf(url)
  const meta = {
    method: (init.method ?? 'GET').toUpperCase(),
    host: hostOf(url),
    path,
    kind: kindOf(path),
    model: modelOf(init),
  }
  let response: Response
  try {
    response = await fetch(url, init)
  } catch (error) {
    if (init.signal?.aborted) {
      recordApiCall({ ...meta, ms: Date.now() - started, ok: false, error: 'cancelled' })
      throw error
    }
    const message = error instanceof Error ? error.message : String(error)
    recordApiCall({ ...meta, ms: Date.now() - started, ok: false, error: `network：${message}` })
    throw new ApiError('network', message)
  }
  if (!response.ok) {
    const apiError = await readErrorResponse(response)
    recordApiCall({
      ...meta,
      status: response.status,
      ms: Date.now() - started,
      ok: false,
      error: apiError.message,
      requestId: requestIdOf(response),
    })
    throw apiError
  }
  recordApiCall({
    ...meta,
    status: response.status,
    ms: Date.now() - started,
    ok: true,
    requestId: requestIdOf(response),
  })
  return response
}

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek/Anthropic 兼容接口；第三方（硅基流动等）也接受 Bearer。
  'x-api-key': apiKey,
  Authorization: `Bearer ${apiKey}`,
  // Files API 和通过 file_id 引用图片时必传；纯文本聊天无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

/**
 * 用 GET /models 校验 API Key（不产生费用）。
 * 官方 DeepSeek 在 origin/models；硅基流动/OpenRouter 等在 /v1/models。
 * 先试当前 Messages 基址，再回退 origin；401 直接失败，404/405 才继续试下一个。
 */
export const verifyApiKey = async (apiKey: string, signal?: AbortSignal): Promise<void> => {
  const origin = apiOrigin().replace(/\/+$/, '')
  const urls = [
    ...new Set([
      `${apiBase()}/models`,
      `${origin}/v1/models`,
      `${origin}/models`,
    ]),
  ]
  let lastError: unknown
  for (const url of urls) {
    try {
      await request(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal,
      })
      return
    } catch (error) {
      lastError = error
      if (error instanceof ApiError && error.status === 401) {
        throw error
      }
      if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
        continue
      }
      throw error
    }
  }
  throw lastError instanceof Error ? lastError : new ApiError('http', 'models probe failed')
}

/**
 * 上传超时：文档上传后要在服务端解析，官方给的是「上传 120 秒 + 解析，总时长 180 秒」。
 * 这里留到 240 秒，避免 PDF / Word 解析到一半被本地提前掐断；弱网卡死也仍会超时。
 */
const UPLOAD_TIMEOUT_MS = 240_000

/**
 * POST /anthropic/v1/files 上传附件（不设过期时间，会话里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal
): Promise<FileObject> => {
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', file)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS)
  const onAbort = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason)
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  }
  try {
    const response = await request(`${apiBase()}/files`, {
      method: 'POST',
      headers: anthropicHeaders(apiKey, true),
      body: form,
      signal: controller.signal,
    })
    // 部分中转站会对 /files 返回 200 + 错误 JSON（或 HTML），不能把这种响应当成成功，
    // 否则附件会停在「上传中/已完成但没有 file_id」的状态。
    const body: unknown = await response.json().catch(() => null)
    const uploaded = body as FileObject | null
    if (!uploaded || typeof uploaded.id !== 'string' || uploaded.id.length === 0) {
      throw new ApiError('protocol', { key: 'uploadEndpointUnsupported' })
    }
    return uploaded
  } catch (error) {
    // 用户主动取消：原样抛出，由调用方把任务清掉，不要误报超时
    if (signal?.aborted) {
      throw error
    }
    if (controller.signal.aborted) {
      throw new ApiError('http', 'upload timeout', 408)
    }
    throw error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

/** DELETE /anthropic/v1/files/{file_id} */
export const deleteFile = async (apiKey: string, fileId: string): Promise<void> => {
  await request(`${apiBase()}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some(
        (block) =>
          (block.type === 'image' || block.type === 'document') &&
          block.source.type === 'file'
      )
  )

/**
 * POST /anthropic/v1/messages（stream: true），逐个产出流式事件，收到 message_stop 时结束。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 * 流阶段的错误（协议不对、错误帧、断流）在 streamMessage 里补日志，HTTP 层由 request() 记。
 */
async function* streamMessageEvents(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  endpoint?: ApiEndpoint
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(`${apiBaseOf(endpoint)}/messages`, {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasFile(body)),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    // 网关对请求体的 JSON 校验很严格：先清掉孤立代理项/控制字符再序列化
    body: JSON.stringify({ ...sanitizeRequest(body), stream: true }),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  try {
    for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
      let payload: unknown
      try {
        payload = JSON.parse(data)
      } catch {
        if (eventName !== 'error') {
          continue
        }
      }
      if (isErrorBody(payload)) {
        throw new ApiError('stream', payload.error.message)
      }
      if (eventName === 'error') {
        throw new ApiError('stream', data)
      }
      const event = readMessageEvent(payload)
      if (!event) {
        continue
      }
      yield event
      if (event.type === 'message_stop') {
        return
      }
    }
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    if (error instanceof ApiError) {
      throw error
    }
    // 流读取阶段的 TypeError/DOMException（网络断开、网关掐断长连接）归到网络错误，
    // 避免把浏览器原文 "network error / Failed to fetch" 直接甩给用户。
    const message = error instanceof Error ? error.message : String(error)
    throw new ApiError('network', message)
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}

export async function* streamMessage(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  endpoint?: ApiEndpoint
): AsyncGenerator<MessageStreamEvent> {
  const started = Date.now()
  // OpenAI 兼容站点走 /chat/completions，事件由适配器翻译成同一套内部事件
  const chosen = endpoint?.protocol ?? getActiveProtocol()
  // auto：发请求前探测一次（结果在本次会话内缓存），避免用户选错类型
  const protocol =
    chosen === 'auto'
      ? await resolveAutoProtocol(apiKey, endpoint, signal)
      : (chosen as ApiProtocol)
  const url = `${apiBaseOf(endpoint)}/${protocol === 'openai' ? 'chat/completions' : 'messages'}`
  const path = pathOf(url)
  const meta = {
    method: 'POST',
    host: hostOf(url),
    path,
    kind: 'chat' as const,
    model: body.model as string,
  }
  try {
    if (protocol === 'openai') {
      // 动态引入：适配器需要 client 的 request/错误类型，静态引入会形成循环依赖
      const { streamOpenAIReply } = await import('./openai.js')
      yield* streamOpenAIReply(apiKey, body, signal, endpoint)
    } else {
      yield* streamMessageEvents(apiKey, body, signal, endpoint)
    }
  } catch (error) {
    // http 层失败已经在 request() 记过，这里只补流阶段的（含未包装的网络读取错误）
    if (error instanceof ApiError && error.kind !== 'http') {
      recordApiCall({
        ...meta,
        status: error.status,
        ms: Date.now() - started,
        ok: false,
        error: `${error.kind}：${error.message || '连接中断'}`,
      })
    } else if (!(error instanceof Error && error.name === 'AbortError')) {
      recordApiCall({
        ...meta,
        ms: Date.now() - started,
        ok: false,
        error: `stream：${error instanceof Error ? error.message : String(error)}`,
      })
    }
    throw error
  }
}
