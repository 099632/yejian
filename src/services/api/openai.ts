import { ApiError, apiBaseOf, request, type ApiEndpoint } from './client.js'
import { finishEvents, mapChunk, toOpenAIRequest, type OpenAIChunk } from './openaiMap.js'
import { readServerSentEvents } from './sse.js'
import { recordDiagnostic } from '../diagnostics.js'
import type { CreateMessageRequest, MessageStreamEvent } from './types.js'

/**
 * OpenAI 兼容协议适配器：把 `POST {base}/chat/completions` 的流式分片
 * 翻译成夜笺内部使用的 Anthropic 形状事件，上层（reply/store/渲染/计费）零改动。
 *
 * 能力差异（由能力表负责在 UI 上隐藏）：服务端联网、引用、Files API、流内标题。
 */

const readErrorMessage = async (response: Response): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || response.statusText
  try {
    const parsed = JSON.parse(text) as { error?: { message?: unknown } }
    if (typeof parsed.error?.message === 'string' && parsed.error.message) {
      message = parsed.error.message
    }
  } catch {
    // 非 JSON 原样展示
  }
  return new ApiError('http', message, response.status)
}

/** POST {base}/chat/completions，逐片翻译成内部事件 */
export async function* streamOpenAIReply(
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal,
  endpoint?: ApiEndpoint
): AsyncGenerator<MessageStreamEvent> {
  const url = `${apiBaseOf(endpoint)}/chat/completions`
  const send = (includeUsage: boolean) =>
    request(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        // OpenRouter 等聚合站用它做来源标识；没有这些头也能用，只是统计/排行会少
        ...(/openrouter\.ai/i.test(endpoint?.origin ?? '')
          ? { 'HTTP-Referer': 'https://github.com/099632/yejian', 'X-Title': 'YeJian' }
          : {}),
      },
      body: JSON.stringify(toOpenAIRequest(body, includeUsage)),
      signal,
    })

  type AttemptResult = { rawFinish?: string; finished: boolean; sawText: boolean }
  const attempt = async function* (
    includeUsage: boolean
  ): AsyncGenerator<MessageStreamEvent, AttemptResult> {
    let response: Response
    try {
      response = await send(includeUsage)
    } catch (error) {
      // 一些 OpenAI 兼容网关不认 stream_options；去掉后重试一次
      if (
        includeUsage &&
        error instanceof ApiError &&
        error.status === 400 &&
        /stream_options|unsupported/i.test(error.message)
      ) {
        response = await send(false)
      } else {
        throw error
      }
    }
    const contentType = response.headers.get('Content-Type') ?? ''
    if (!response.body || !contentType.includes('text/event-stream')) {
      if (!response.ok) {
        throw await readErrorMessage(response)
      }
      throw new ApiError('protocol', '该站点没有返回流式响应（text/event-stream）', response.status)
    }

    const state = { opened: false, closed: false, stopReason: undefined as string | undefined }
    let sawText = false
    for await (const { data } of readServerSentEvents(response.body, signal)) {
      const trimmed = data.trim()
      if (!trimmed) {
        continue
      }
      if (trimmed === '[DONE]') {
        for (const event of finishEvents(state)) {
          yield event
        }
        return { rawFinish: state.stopReason, finished: true, sawText }
      }
      let chunk: OpenAIChunk
      try {
        chunk = JSON.parse(trimmed) as OpenAIChunk
      } catch {
        continue
      }
      if (chunk.error?.message) {
        throw new ApiError('stream', chunk.error.message)
      }
      for (const event of mapChunk(chunk, state)) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta' && event.delta.text) {
          sawText = true
        }
        yield event
      }
      if (state.closed) {
        return { rawFinish: state.stopReason, finished: true, sawText }
      }
    }
    if (!state.closed) {
      for (const event of finishEvents(state)) {
        yield event
      }
    }
    return { rawFinish: state.stopReason, finished: true, sawText }
  }

  const drain = async (gen: AsyncGenerator<MessageStreamEvent, AttemptResult>) => {
    const events: MessageStreamEvent[] = []
    let step = await gen.next()
    while (!step.done) {
      events.push(step.value)
      step = await gen.next()
    }
    return { events, result: step.value }
  }

  const first = await drain(attempt(true))
  const firstRaw = first.result.rawFinish ?? ''
  const blocked = /safety|content_filter|blocked|refus/i.test(firstRaw)
  if (first.result.sawText || blocked) {
    yield* first.events
    if (!first.result.sawText && blocked) {
      recordDiagnostic('warn', `openai-blocked model=${body.model} finish=${firstRaw}`)
    }
    return
  }
  // 空正文且不是审查拦截：去掉 stream_options 再试一次（部分 Gemini/中转网关对它处理有问题）
  recordDiagnostic('info', `openai-empty-retry model=${body.model} finish=${firstRaw || 'none'}`)
  const second = await drain(attempt(false))
  yield* second.events
  if (!second.result.sawText) {
    recordDiagnostic('warn', `openai-empty model=${body.model} finish=${second.result.rawFinish ?? 'none'}`)
  }
}
