import type { CreateMessageRequest, MessageParam } from './types.js'

/**
 * Go 写的网关（New API / one-api 一类）用严格 JSON 解析请求体：
 * 遇到孤立代理项（\uD800 之类）或裸控制字符会直接 400，原文往往是
 * 「解析请求体失败」/「invalid character」——聊天短句常撞不上，一键整理
 * 把整段历史拼成一条长文本时才容易踩到（多半来自导入的旧记录）。
 *
 * 这里在发请求前清掉这些字符：正常中文、emoji（成对代理项）原样保留。
 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
/** 除 \t \n \r 之外的控制字符（就是要匹配控制字符，故关掉该规则） */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
/** 快速判断：不含可疑字符时直接原样返回，避免每次请求都跑正则替换 */
// eslint-disable-next-line no-control-regex
const SUSPECT = /[\uD800-\uDFFF\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export const sanitizeText = (text: string): string => {
  if (!SUSPECT.test(text)) {
    return text
  }
  return text.replace(LONE_SURROGATE, '').replace(CONTROL, '')
}

const sanitizeMessage = (message: MessageParam): MessageParam => {
  if (typeof message.content === 'string') {
    const content = sanitizeText(message.content)
    // 只有 user 消息允许字符串内容；保持 role 字面量才能通过类型收窄
    return content === message.content ? message : { role: 'user', content }
  }
  let changed = false
  const content = message.content.map((block) => {
    if (block.type !== 'text') {
      return block
    }
    const text = sanitizeText(block.text)
    if (text === block.text) {
      return block
    }
    changed = true
    return { ...block, text }
  })
  return changed ? ({ ...message, content } as MessageParam) : message
}

/** 发请求前统一过一遍：system + 每条消息里的文本块 */
export const sanitizeRequest = (body: CreateMessageRequest): CreateMessageRequest => ({
  ...body,
  system: sanitizeText(body.system),
  messages: body.messages.map(sanitizeMessage),
})

/**
 * 按长度截断但别把代理项劈成两半——截断本身就会造出孤立代理项，
 * 这类“自己切坏的字”同样会让网关拒收整包。
 */
export const sliceText = (text: string, max: number): string => {
  if (text.length <= max) {
    return text
  }
  const last = text.charCodeAt(max - 1)
  const cut = last >= 0xd800 && last <= 0xdbff ? max - 1 : max
  return text.slice(0, cut)
}
