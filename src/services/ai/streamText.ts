import { streamMessage } from '../api/client.js'
import type { CreateMessageRequest, MessageUsage } from '../api/types.js'
import { isOfficialEndpoint, useSettings } from '../settings.js'

/**
 * 通用流式文本调用：文游叙述 / 写文章节都用它。
 * 不碰聊天 store、不写会话；调用方负责把结果落进自己的存档。
 */
export type StreamTextOptions = {
  system: string
  user: string
  signal?: AbortSignal
  /** 输出 token 上限；不传交给服务端默认 */
  maxTokens?: number
  /** 覆盖设置里的思考开关（空回复重试时关掉思考） */
  thinking?: boolean
  onDelta?: (delta: string) => void
}

export type StreamTextResult = {
  text: string
  stopReason?: string
  usage?: MessageUsage
}

export const runStreamText = async ({
  system,
  user,
  signal,
  maxTokens,
  thinking: thinkingOverride,
  onDelta,
}: StreamTextOptions): Promise<StreamTextResult> => {
  const settings = useSettings.getState()
  const thinking = thinkingOverride ?? settings.thinking
  const body: CreateMessageRequest = {
    model: settings.model || 'deepseek-flash',
    system,
    messages: [{ role: 'user', content: user }],
    thinking: { type: thinking ? 'enabled' : 'disabled' },
    tools: [],
    ...(maxTokens && maxTokens > 0 ? { max_tokens: Math.round(maxTokens) } : {}),
    ...(isOfficialEndpoint() && settings.safety !== 'none'
      ? { safety_check: { level: settings.safety } }
      : {}),
  }
  let text = ''
  let stopReason: string | undefined
  let usage: MessageUsage | undefined
  for await (const event of streamMessage(settings.apiKey ?? '', body, signal ?? new AbortController().signal)) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      text += event.delta.text
      onDelta?.(event.delta.text)
    } else if (event.type === 'message_start') {
      if (event.message.usage) {
        usage = event.message.usage
      }
    } else if (event.type === 'message_delta') {
      stopReason = event.delta.stop_reason ?? stopReason
      if (event.usage) {
        usage = {
          ...(usage ?? { input_tokens: 0, output_tokens: 0 }),
          ...event.usage,
          cache_read_input_tokens:
            event.usage.cache_read_input_tokens && event.usage.cache_read_input_tokens > 0
              ? event.usage.cache_read_input_tokens
              : usage?.cache_read_input_tokens ?? event.usage.cache_read_input_tokens,
          cache_creation_input_tokens:
            event.usage.cache_creation_input_tokens && event.usage.cache_creation_input_tokens > 0
              ? event.usage.cache_creation_input_tokens
              : usage?.cache_creation_input_tokens ?? event.usage.cache_creation_input_tokens,
        }
      }
    }
  }
  return { text, stopReason, usage }
}
