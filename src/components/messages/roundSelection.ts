import { getVisibleMessages } from '../../services/chat/branches.js'
import type { Session } from '../../services/chat/types.js'

/**
 * 「按轮」选择：任意一条消息 → 它所在的一整轮。
 * 提问：本身 + 当前可见路径上的那条回答；回答：它和它的提问。
 * 一次提问有多条回答/分支时只取当前可见的那条，和屏幕上看到的一致。
 */
export const getRoundMessageIds = (session: Session, messageId: string): string[] => {
  const visible = getVisibleMessages(session)
  const index = visible.findIndex((message) => message.id === messageId)
  if (index !== -1) {
    const message = visible[index]
    if (message.role === 'user') {
      const answer = visible[index + 1]
      return answer?.role === 'assistant' ? [message.id, answer.id] : [message.id]
    }
    const question = visible[index - 1]
    return question?.role === 'user' ? [question.id, message.id] : [message.id]
  }
  // 不在当前可见路径上的消息（历史分支）：按存储顺序的相邻关系退回找同一轮。
  const position = session.messages.findIndex((message) => message.id === messageId)
  if (position === -1) {
    return [messageId]
  }
  const message = session.messages[position]
  if (message.role === 'user') {
    const answer = session.messages[position + 1]
    return answer?.parentId === message.id ? [message.id, answer.id] : [message.id]
  }
  const question = session.messages[position - 1]
  return question?.role === 'user' ? [question.id, message.id] : [message.id]
}
