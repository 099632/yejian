import { translate } from '../i18n/index.js'
import { ApiError, DEFAULT_API_ORIGIN, streamMessage } from './api/client.js'
import { useSettings } from './settings.js'

/** 测试连接的上限；第三方中转（尤其 auto 路由）出首字节慢，给足 2 分钟 */
export const API_TEST_TIMEOUT_MS = 120_000

/** 连通性测试结果：成功带回耗时与模型实际输出，失败带回可直接展示的原因 */
export type ApiTestResult =
  | { ok: true; ms: number; text: string; tokens: number }
  | { ok: false; message: string }

export type ApiTestInput = {
  /** 站点根地址；留空表示官方地址 */
  origin: string
  /** Messages 基址路径，如 /anthropic/v1、/v1 */
  path: string
  apiKey: string
  /** 该站点已选模型；不传则回落到当前聊天模型 */
  model?: string
  /** 站点协议；缺省按 Anthropic */
  protocol?: 'anthropic' | 'openai' | 'auto'
}

const hostOf = (origin: string): string => {
  try {
    return new URL(origin || DEFAULT_API_ORIGIN).hostname
  } catch {
    return ''
  }
}

const errorMessage = (error: unknown, timedOut: boolean): string => {
  if (timedOut) {
    return translate('apiTestTimeout', { seconds: Math.round(API_TEST_TIMEOUT_MS / 1000) })
  }
  if (error instanceof ApiError && typeof error.status === 'number') {
    return translate('apiTestHttp', { status: error.status, message: error.message.slice(0, 120) })
  }
  return error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160)
}

/**
 * 真实调用一次极短请求：验证 Key、端点和流式协议，花费约 1 次最小调用。
 * 可显式指定 origin/path（每张 API 卡各测各的），不指定则跟随当前站点设置。
 */
export const testApiConnection = async ({
  origin,
  path,
  apiKey,
  model,
  protocol = 'anthropic' as 'anthropic' | 'openai' | 'auto',
}: ApiTestInput): Promise<ApiTestResult> => {
  const key = apiKey.trim()
  if (!key) {
    return { ok: false, message: translate('apiTestNoKey') }
  }
  const started = Date.now()
  let resolved = protocol
  if (resolved === 'auto') {
    const { detectProtocol } = await import('./api/detect.js')
    const detected = await detectProtocol(key, { origin, path })
    resolved = detected === 'openai' ? 'openai' : 'anthropic'
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), API_TEST_TIMEOUT_MS)
  // 只有官方站点才发 DeepSeek 扩展字段；第三方网关会因未知字段直接 400
  const official = hostOf(origin) === hostOf('')
  let text = ''
  let tokens = 0
  try {
    for await (const event of streamMessage(
      key,
      {
        model: model?.trim() || useSettings.getState().model,
        system: '只回复 OK，不要解释。',
        messages: [{ role: 'user', content: '连接测试' }],
        thinking: { type: 'disabled' },
        tools: [],
        ...(official ? { safety_check: { level: 'low' as const } } : {}),
      },
      controller.signal,
      { origin, path, protocol: resolved }
    )) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        text += event.delta.text
      }
      if (event.type === 'message_delta') {
        tokens = event.usage?.output_tokens ?? tokens
      }
    }
    return {
      ok: true,
      ms: Date.now() - started,
      text: text.trim().slice(0, 40) || 'OK',
      tokens,
    }
  } catch (error) {
    // 超时是我们自己 abort 的，别把浏览器原文「The user aborted a request.」丢给用户
    return { ok: false, message: errorMessage(error, controller.signal.aborted) }
  } finally {
    clearTimeout(timer)
  }
}

/** 把测试结果转成一条 toast 文案，两个入口共用 */
export const formatApiTestResult = (result: ApiTestResult): string =>
  result.ok
    ? translate('apiTestOk', { ms: result.ms, text: result.text, tokens: result.tokens })
    : translate('apiTestFailed', { message: result.message })
