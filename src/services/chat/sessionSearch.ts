import { loadSession } from './db.js'
import type { Message, Session, SessionSummary } from './types.js'

export type SessionSearchResult = {
  session: SessionSummary
  /** 标题命中时为空；正文命中时是匹配附近的一小段 */
  snippet?: string
  titleMatch: boolean
  /** 正文命中时用于跳到具体消息；标题命中为空 */
  messageId?: string
}

const textOf = (message: Message): string => {
  if (message.role === 'user') {
    return message.content
  }
  return message.blocks
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
}

const snippetOf = (text: string, query: string): string | undefined => {
  const index = text.toLowerCase().indexOf(query.toLowerCase())
  if (index < 0) {
    return undefined
  }
  const start = Math.max(0, index - 24)
  const end = Math.min(text.length, index + query.length + 40)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`
}

/**
 * 本地搜索：标题同步命中，正文按需从 IndexedDB 读取。
 * 只返回摘要和一小段上下文，不把整段对话带进列表。
 */
export const searchSessions = async (
  query: string,
  summaries: SessionSummary[],
  cached: Record<string, Session>
): Promise<SessionSearchResult[]> => {
  const needle = query.trim()
  if (!needle) {
    return []
  }
  const lower = needle.toLowerCase()
  const results = await Promise.all(
    summaries.map(async (summary): Promise<SessionSearchResult | null> => {
      const titleMatch = summary.title.toLowerCase().includes(lower)
      if (titleMatch) {
        return { session: summary, titleMatch: true }
      }
      const session = cached[summary.id] ?? (await loadSession(summary.id))
      if (!session) {
        return null
      }
      for (const message of [...session.messages].reverse()) {
        const text = textOf(message)
        if (text.toLowerCase().includes(lower)) {
          return {
            session: summary,
            snippet: snippetOf(text, needle),
            messageId: message.id,
            titleMatch: false,
          }
        }
      }
      return null
    })
  )
  return results
    .filter((result): result is SessionSearchResult => Boolean(result))
    .sort((a, b) => Number(b.titleMatch) - Number(a.titleMatch) || b.session.updatedAt - a.session.updatedAt)
    .slice(0, 60)
}
