import type { CharacterCard } from '../cards.js'
import { getVisibleMessages } from './branches.js'
import { loadSession } from './db.js'

/**
 * 本地角色匹配：看这段导入对话里出现了哪些现有角色卡名字。
 * 不调用模型，只做名称命中；命中多个时取出现次数最多的。
 */
export const suggestCardForSession = async (
  sessionId: string,
  cards: CharacterCard[]
): Promise<string | null> => {
  const session = await loadSession(sessionId)
  if (!session || cards.length === 0) {
    return null
  }
  const text = getVisibleMessages(session)
    .map((message) =>
      message.role === 'user'
        ? message.content
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n')
    )
    .join('\n')
    .slice(0, 200_000)
  if (!text.trim()) {
    return null
  }
  let best: { id: string; score: number } | null = null
  for (const card of cards) {
    const name = card.name.trim()
    if (name.length < 2) {
      continue
    }
    let count = 0
    let index = text.indexOf(name)
    while (index >= 0) {
      count += 1
      index = text.indexOf(name, index + name.length)
    }
    if (count > 0 && (!best || count > best.score)) {
      best = { id: card.id, score: count }
    }
  }
  return best?.id ?? null
}
