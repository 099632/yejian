import type { CharacterCard } from '../cards.js'
import { runUtilityCall } from '../aiUtility.js'
import { getVisibleMessages } from './branches.js'
import { loadSession } from './db.js'

export type DetectedCharacter = {
  name: string
  aliases: string[]
}

const SYSTEM = `你是角色扮演对话分析助手。请从给定对话中识别出 AI 正在扮演的主要角色。
只输出 JSON：{"characters":[{"name":"角色名","aliases":["别名"]}]}
最多返回 3 个；按出场频率排序；不要返回用户扮演的角色；没有明确角色就输出空数组；不要解释。`

const parse = (text: string): DetectedCharacter[] => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    return []
  }
  try {
    const data = JSON.parse(text.slice(start, end + 1)) as {
      characters?: { name?: unknown; aliases?: unknown }[]
    }
    return (data.characters ?? [])
      .flatMap((item) => {
        const name = typeof item.name === 'string' ? item.name.trim() : ''
        if (!name) {
          return []
        }
        const aliases = Array.isArray(item.aliases)
          ? item.aliases.filter((alias): alias is string => typeof alias === 'string').slice(0, 4)
          : []
        return [{ name, aliases }]
      })
      .slice(0, 3)
  } catch {
    return []
  }
}

/** 用一次轻量模型调用识别这段旧对话里的主要角色；费用由用户确认后产生 */
export const detectSessionCharacters = async (sessionId: string): Promise<DetectedCharacter[]> => {
  const session = await loadSession(sessionId)
  if (!session) {
    return []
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
    .filter(Boolean)
    .join('\n')
  if (!text.trim()) {
    return []
  }
  const output = await runUtilityCall({
    apiKey: (await import('../settings.js')).useSettings.getState().apiKey ?? '',
    purpose: 'import-analysis',
    system: SYSTEM,
    user: text.slice(0, 30_000),
  })
  return parse(output)
}

/** 检测结果和现有角色卡做名称/别名匹配，只给建议 */
export const matchDetectedToCards = (
  detected: DetectedCharacter[],
  cards: CharacterCard[]
): CharacterCard | undefined => {
  for (const item of detected) {
    const names = [item.name, ...item.aliases].map((name) => name.toLowerCase())
    const card = cards.find((candidate) => {
      const cardName = candidate.name.trim().toLowerCase()
      return cardName.length >= 2 && names.includes(cardName)
    })
    if (card) {
      return card
    }
  }
  return undefined
}
