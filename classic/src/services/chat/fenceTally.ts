import type { Message } from './types.js'
import { hasFence, isWholeFence } from '../markdown/proseFence.js'

export type FenceTally = {
  /** 有正文的助手回复数 */
  replies: number
  /** 整条回复被一层围栏包住 */
  whole: number
  /** 正文中间夹了围栏（不是整条） */
  inline: number
}

const replyText = (message: Message): string =>
  message.role === 'assistant'
    ? message.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
    : ''

/**
 * 统计回复里的 Markdown 围栏（2026-11-25「对话里还是会有 TEXT 那种文本框」）。
 *
 * 只输出计数、不带正文，可以直接进诊断报告：以后用户再反馈这个问题，
 * 报告里 `replyFences=whole:2/...` 就能直接证明是模型把正文包进了围栏，
 * 不用再猜「是界面问题还是模型问题」。
 */
export const tallyReplyFences = (
  sessions: ReadonlyArray<{ messages: ReadonlyArray<Message> }>
): FenceTally => {
  let replies = 0
  let whole = 0
  let inline = 0
  for (const session of sessions) {
    for (const message of session.messages ?? []) {
      if (message.role !== 'assistant') {
        continue
      }
      const text = replyText(message)
      if (text.trim() === '') {
        continue
      }
      replies += 1
      if (isWholeFence(text)) {
        whole += 1
      } else if (hasFence(text)) {
        inline += 1
      }
    }
  }
  return { replies, whole, inline }
}
