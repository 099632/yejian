import { create } from 'zustand'
import {
  loadCards,
  normalizeCard,
  parseCardJson,
  saveCards,
  type CharacterCard,
} from '../../services/cards.js'

/** 置顶优先，其余按创建时间倒序 */
export const sortCards = (cards: CharacterCard[]) =>
  [...cards].sort(
    (a, b) => Number(b.pinned === true) - Number(a.pinned === true) || b.createdAt - a.createdAt
  )

/** 角色卡库的响应式镜像；写操作同时落 localStorage。 */
export const useCards = create<{ cards: CharacterCard[] }>(() => ({
  cards: sortCards(loadCards()),
}))

export const setCards = (cards: CharacterCard[]) => {
  const sorted = sortCards(cards.map(normalizeCard))
  saveCards(sorted)
  useCards.setState({ cards: sorted })
}

export const refreshCards = () => useCards.setState({ cards: sortCards(loadCards()) })

const BUILTIN_CARDS_KEY = 'yejian:builtin-cards-imported'
const BUILTIN_CARDS: Array<{ id: string; path: string }> = [
  { id: 'builtin-narrator', path: './cards/narrator.json' },
  { id: 'builtin-oc-buddy', path: './cards/oc-buddy.json' },
]

/** 首次启动导入两张示例卡；用户删掉后不再强行塞回来（用 localStorage 标记） */
export const ensureBuiltinCards = async (): Promise<void> => {
  try {
    if (localStorage.getItem(BUILTIN_CARDS_KEY) === '1') {
      return
    }
    const current = loadCards()
    const existing = new Set(current.map((card) => card.id))
    const added: CharacterCard[] = []
    for (const item of BUILTIN_CARDS) {
      if (existing.has(item.id)) {
        continue
      }
      const response = await fetch(item.path)
      if (!response.ok) {
        return
      }
      const card = parseCardJson(await response.text())
      added.push({
        ...card,
        id: item.id,
        createdAt: Date.now(),
        pinned: false,
        tags: [...new Set([...(card.tags ?? []), '示例'])],
      })
    }
    if (added.length > 0) {
      setCards([...added, ...current])
    }
    localStorage.setItem(BUILTIN_CARDS_KEY, '1')
  } catch {
    // 离线首次启动失败：下次启动再试
  }
}
