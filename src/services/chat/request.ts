import type { CreateMessageRequest, MessageParam } from '../api/types.js'
import { sanitizeSurrogates } from '../../utils/safeText.js'
import { stripSpecialTokens } from '../../utils/specialTokens.js'
import { isDeepSeekProModel } from './modelSpec.js'
import { supportsImages } from './modelCapabilities.js'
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
    (block) =>
      (block.type === 'text' && block.text.trim().length > 0) ||
      // 内联 base64 图片是标准块，第三方网关可透明转发；file_id 块仍会被丢（Files API 不支持）
      (block.type === 'image' && block.source.type === 'base64')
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

/** V4 Pro 不支持图片：去掉图片块，避免历史里的旧图片让整次请求 400 */
const stripImageBlocks = (messages: MessageParam[]): MessageParam[] =>
  messages.map((message) => {
    if (typeof message.content === 'string') {
      return message
    }
    const blocks = message.content.filter((block) => block.type !== 'image')
    if (blocks.length === 0) {
      return {
        role: message.role,
        content: [{ type: 'text', text: '（图片附件已省略：当前模型不支持图片）' }],
      } as MessageParam
    }
    return { ...message, content: blocks } as MessageParam
  })

const cleanText = (text: string, assistant: boolean): string =>
  assistant ? stripSpecialTokens(sanitizeSurrogates(text)) : sanitizeSurrogates(text)

/** 出站兜底：assistant 历史里的特殊 token 不能再回传；所有文本的孤立代理都修掉 */
const cleanMessages = (messages: MessageParam[]): MessageParam[] =>
  messages.map((message) => {
    const assistant = message.role === 'assistant'
    if (typeof message.content === 'string') {
      const content = cleanText(message.content, assistant)
      if (!assistant) {
        return content === message.content ? message : { ...message, content }
      }
      return { role: 'assistant', content: [{ type: 'text', text: content }] } as MessageParam
    }
    return {
      ...message,
      content: message.content.map((block) => {
        if (block.type === 'text') {
          const text = cleanText(block.text, assistant)
          return text === block.text ? block : { ...block, text }
        }
        if (block.type === 'thinking') {
          const thinking = sanitizeSurrogates(block.thinking)
          return thinking === block.thinking ? block : { ...block, thinking }
        }
        return block
      }),
    } as MessageParam
  })

const URL_PATTERN = /https?:\/\/[^\s"'<>]+/i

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
  maxTokens,
  questionText = '',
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
  /** 本轮输出 token 上限；不传交给服务端默认 */
  maxTokens?: number
  /** 本轮提问正文；只有带链接时才声明读链接工具，避免每轮都把请求推进 32768 扩展模式 */
  questionText?: string
}): CreateMessageRequest => {
  // V4 Pro 不支持服务端工具/标题生成，即使官方地址也不能带
  const canUseServerTools = official && !isDeepSeekProModel(model)
  const cleanedSystem = stripSpecialTokens(sanitizeSurrogates(system))
  const cleanedMessages = cleanMessages(messages)
  const body: CreateMessageRequest = {
    model,
    system: cleanedSystem,
    ...(maxTokens && maxTokens > 0 ? { max_tokens: Math.round(maxTokens) } : {}),
    // 第三方：历史里的 thinking / 服务端工具 / 附件块全部降级成纯文本
    messages: official
      ? supportsImages(model)
        ? cleanedMessages
        : stripImageBlocks(cleanedMessages)
      : stripNonStandardMessages(cleanedMessages),
    thinking: { type: thinking ? 'enabled' : 'disabled' },
    tools: canUseServerTools
      ? [
          ...(URL_PATTERN.test(questionText)
            ? [{ type: 'deepseek_read_url', name: 'deepseek_read_url' } as const]
            : []),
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
  if (safety !== 'none') {
    body.safety_check = { level: safety }
  }
  // Pro 不支持服务端标题生成；标题改由本地兜底
  if (wantsTitle && canUseServerTools) {
    body.title = { enabled: true }
  }
  return body
}
