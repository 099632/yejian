import type { MessageParam } from '../api/types.js'

export type DepthNote = { text: string; depth: number }

type UserContent = Extract<MessageParam, { role: 'user' }>['content']

const withNote = (content: UserContent, text: string): UserContent => {
  if (typeof content === 'string') {
    return content ? `${text}\n\n${content}` : text
  }
  return [{ type: 'text' as const, text }, ...content]
}

/**
 * 把作者注/世界书这类“应该靠近当前轮”的内容合并进最近的 user 消息。
 * 不再插入服务端不支持的 latest_reminder 角色；depth 表示从末尾往前数的消息位置。
 */
export const injectDepthNotes = (messages: MessageParam[], notes: DepthNote[]): MessageParam[] => {
  if (notes.length === 0) {
    return messages
  }
  const result = messages.map((message) => ({ ...message }))
  for (const note of notes) {
    const depth = Math.max(0, Math.min(result.length, Math.round(note.depth)))
    let index = Math.max(0, result.length - depth)
    while (index >= 0 && result[index]?.role !== 'user') {
      index -= 1
    }
    if (index < 0) {
      index = result.findIndex((message) => message.role === 'user')
    }
    const target = result[index]
    if (target?.role === 'user') {
      target.content = withNote(target.content, note.text)
    }
  }
  return result
}
