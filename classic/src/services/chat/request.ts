import type { CreateMessageRequest, MessageParam } from '../api/types.js'
import type { SafetyLevel, ThinkingEffort } from '../settings.js'

/**
 * 第三方中转只认标准 Anthropic 字段：多发一个 `safety_check` / `title` /
 * `deepseek_read_url` 工具，严一点的网关就回「请求参数无效或当前模型不支持」。
 * 所以扩展字段只在官方地址（apiOrigin 为空）时发送；第三方一律走纯净请求。
 */

/**
 * 第三方网关只认标准 Anthropic 内容块。导入的 DeepSeek 历史里会带：
 *   `thinking`（需签名）、`server_tool_use` / `web_fetch_tool_result`（DeepSeek 专有）、
 *   `file_id` 附件（Files API 不支持）——任何一个都会让整包被 400。
 * 这里统一降级成纯文本，并保持 user/assistant 交替、首条为 user。
 */
const textOnly = (message: MessageParam): MessageParam | null => {
  if (typeof message.content === 'string') {
    return message.content.trim() ? message : null
  }
  const blocks = message.content.filter(
    (block) => block.type === 'text' && block.text.trim().length > 0
  )
  return blocks.length > 0 ? ({ role: message.role, content: blocks } as MessageParam) : null
}

const blocksOf = (message: MessageParam) =>
  typeof message.content === 'string'
    ? [{ type: 'text' as const, text: message.content }]
    : message.content

export const stripNonStandardMessages = (messages: MessageParam[]): MessageParam[] => {
  const out: MessageParam[] = []
  for (const message of messages) {
    const clean = textOnly(message)
    if (!clean) {
      continue
    }
    const last = out.at(-1)
    if (last && last.role === clean.role) {
      out[out.length - 1] = {
        role: last.role,
        content: [...blocksOf(last), ...blocksOf(clean)],
      } as MessageParam
      continue
    }
    out.push(clean)
  }
  // 首条必须是 user：丢掉的附件消息可能让列表以 assistant 开头
  while (out.length > 0 && out[0].role === 'assistant') {
    out.shift()
  }
  return out
}

export const buildChatRequest = ({
  official,
  model,
  system,
  messages,
  thinking,
  effort,
  safety,
  search,
  wantsTitle,
}: {
  official: boolean
  model: string
  system: string
  messages: MessageParam[]
  thinking: boolean
  effort: ThinkingEffort
  safety: SafetyLevel
  search: boolean
  wantsTitle: boolean
}): CreateMessageRequest => {
  const isPro = model === 'deepseek-v4-pro'
  const body: CreateMessageRequest = {
    model,
    system,
    // 第三方：历史里的 thinking / 服务端工具 / 附件块全部降级成纯文本
    messages: official ? messages : stripNonStandardMessages(messages),
    thinking: { type: thinking ? 'enabled' : 'disabled' },
    tools: official && !isPro
      ? [
          { type: 'deepseek_read_url', name: 'deepseek_read_url' },
          ...(search ? [{ type: 'deepseek_web_search', name: 'deepseek_web_search' } as const] : []),
        ]
      : [],
  }
  if (!official) {
    return body
  }
  if (thinking) {
    body.output_config = { effort }
  }
  body.safety_check = { level: safety }
  if (wantsTitle && !isPro) {
    body.title = { enabled: true }
  }
  return body
}
