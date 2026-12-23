import type { CreateMessageRequest, MessageParam, MessageStreamEvent } from './types.js'

/**
 * OpenAI → 内部 Anthropic 形状的纯映射（无网络、无设置读取）。
 * 单独成文件：既避免与 client.ts 形成循环依赖，也让这些规则能被单测覆盖。
 */

export type OpenAIMessagePart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export type OpenAIMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string | OpenAIMessagePart[]
}

/**
 * 内容映射：文本照常；内联 base64 图片转 image_url data URL（OpenAI 兼容站没有
 * Files API，图片只能内联）；file_id 块与文档块在 OpenAI 兼容通道不支持，直接省略。
 * 纯文本时仍返回 string（多数网关更稳）；只有出现图片块才用数组。
 */
const contentOf = (message: MessageParam): string | OpenAIMessagePart[] => {
  if (typeof message.content === 'string') {
    return message.content
  }
  const parts: OpenAIMessagePart[] = []
  for (const block of message.content) {
    if (block.type === 'text') {
      if (block.text.trim()) {
        parts.push({ type: 'text', text: block.text })
      }
    } else if (block.type === 'image' && block.source.type === 'base64') {
      parts.push({
        type: 'image_url',
        image_url: {
          url: `data:${block.source.media_type};base64,${block.source.data}`,
        },
      })
    }
  }
  const text = parts.filter((part) => part.type === 'text').map((part) => part.text).join('\n')
  return parts.some((part) => part.type === 'image_url') ? parts : text
}

export const toOpenAIRequest = (
  body: CreateMessageRequest,
  includeUsage = true
): Record<string, unknown> => {
  const messages: OpenAIMessage[] = []
  if (body.system.trim()) {
    messages.push({ role: 'system', content: body.system })
  }
  for (const message of body.messages) {
    const content = contentOf(message)
    const empty =
      typeof content === 'string'
        ? !content.trim()
        : content.length === 0
    if (!empty) {
      messages.push({ role: message.role, content })
    }
  }
  return {
    model: body.model,
    messages,
    ...(body.max_tokens && body.max_tokens > 0 ? { max_tokens: body.max_tokens } : {}),
    stream: true,
    // 部分网关只有显式要求时才会在流末尾给 usage；有的网关不认这个字段，由适配器降级重试
    ...(includeUsage ? { stream_options: { include_usage: true } } : {}),
  }
}

const STOP_REASONS: Record<string, 'end_turn' | 'max_tokens' | 'refusal'> = {
  stop: 'end_turn',
  length: 'max_tokens',
  content_filter: 'refusal',
}

export type OpenAIUsage = {
  prompt_tokens?: number
  completion_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number; cache_creation_tokens?: number }
  /** DeepSeek 原生 OpenAI 兼容接口返回的缓存字段（SiliconFlow 等网关会透传） */
  prompt_cache_hit_tokens?: number
  prompt_cache_miss_tokens?: number
}

export type OpenAIChunk = {
  choices?: Array<{
    delta?: { content?: string | null; reasoning_content?: string | null }
    finish_reason?: string | null
  }>
  usage?: OpenAIUsage
  error?: { message?: string }
}

export type StreamState = { opened: boolean; closed: boolean; stopReason?: string }

const num = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0

/**
 * OpenAI Chat Completions 的 prompt_tokens 已经包含 cached_tokens；
 * 内部统一成 Anthropic 语义：input_tokens 只放“未命中缓存”的部分。
 * 缺失 cached 字段时不写 cache 字段，让 UI 显示“未知”而不是 0%。
 */
export type NormalizedUsage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}

export const normalizeOpenAIUsage = (
  usage: OpenAIUsage | undefined
): NormalizedUsage | undefined => {
  if (!usage) {
    return undefined
  }
  const prompt = num(usage.prompt_tokens)
  const detailsCached = usage.prompt_tokens_details?.cached_tokens
  const nativeCached = usage.prompt_cache_hit_tokens
  const hasCached =
    typeof detailsCached === 'number' || typeof nativeCached === 'number'
  const hasCreated = typeof usage.prompt_tokens_details?.cache_creation_tokens === 'number'
  const cached = Math.min(
    typeof detailsCached === 'number' ? detailsCached : num(nativeCached),
    prompt
  )
  const created = Math.min(num(usage.prompt_tokens_details?.cache_creation_tokens), Math.max(0, prompt - cached))
  return {
    input_tokens: Math.max(0, prompt - cached - created),
    output_tokens: num(usage.completion_tokens),
    ...(hasCached ? { cache_read_input_tokens: cached } : {}),
    ...(hasCreated ? { cache_creation_input_tokens: created } : {}),
  }
}

const usageOf = (usage: OpenAIUsage | undefined): NormalizedUsage | undefined =>
  normalizeOpenAIUsage(usage)

/** 收尾事件：content_block_stop + message_delta + message_stop（幂等） */
export const finishEvents = (
  state: StreamState,
  usage?: ReturnType<typeof usageOf>
): MessageStreamEvent[] => {
  if (state.closed) {
    return []
  }
  state.closed = true
  const events: MessageStreamEvent[] = []
  if (!state.opened) {
    state.opened = true
    events.push({
      type: 'message_start',
      message: { id: `openai-${Date.now()}`, model: '', usage },
    })
    events.push({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
  }
  events.push({ type: 'content_block_stop', index: 0 })
  events.push({
    type: 'message_delta',
    delta: {
      stop_reason: STOP_REASONS[state.stopReason ?? 'stop'] ?? 'end_turn',
      stop_sequence: null,
    },
    usage: usage ?? {
      input_tokens: 0,
      output_tokens: 0,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  })
  events.push({ type: 'message_stop' })
  return events
}

/**
 * 单个分片 → 若干内部事件。纯函数，便于单测。
 * 注意 usage 常在 `finish_reason` 之后的独立分片里，因此收尾要等 usage 或 `[DONE]`。
 */
export const mapChunk = (chunk: OpenAIChunk, state: StreamState): MessageStreamEvent[] => {
  const events: MessageStreamEvent[] = []
  const usageFields = usageOf(chunk.usage)
  const delta = chunk.choices?.[0]?.delta
  const finish = chunk.choices?.[0]?.finish_reason ?? undefined
  const text = delta?.content ?? ''

  if (text) {
    if (!state.opened) {
      state.opened = true
      events.push({
        type: 'message_start',
        message: { id: `openai-${Date.now()}`, model: '', usage: usageFields },
      })
      events.push({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      })
    }
    events.push({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })
  }

  if (finish) {
    state.stopReason = finish
    if (usageFields) {
      events.push(...finishEvents(state, usageFields))
    }
    return events
  }

  // 纯 usage 分片：用它收尾，避免 token 统计丢失
  if (usageFields && !chunk.choices?.length) {
    events.push(...finishEvents(state, usageFields))
  }
  return events
}
