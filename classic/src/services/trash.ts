/** 回收站：角色卡 / 人设 / 世界书条目删除后先放这里，7 天内可恢复。 */
import { create } from 'zustand'
import type { CharacterCard } from './cards.js'
import type { UserPersona } from './personas.js'
import type { WorldbookEntry } from './worldbook.js'
import { setCards, useCards } from '../components/cards/cardsStore.js'
import { setPersonas, usePersonas } from '../components/personas/personasStore.js'
import { setWorldbook, useWorldbook } from '../components/worldbook/worldbookStore.js'

export type TrashKind = 'card' | 'persona' | 'worldbook' | 'cardBookEntry'
export type TrashItem = {
  id: string
  kind: TrashKind
  label: string
  deletedAt: number
  data: unknown
}

const KEY = 'yejian:trash'
const MAX = 100
export const TRASH_RETENTION_DAYS = 7
const MAX_AGE_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000
const isFresh = (item: TrashItem) =>
  typeof item.deletedAt === 'number' && Date.now() - item.deletedAt <= MAX_AGE_MS

const load = (): TrashItem[] => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    const items = Array.isArray(parsed) ? (parsed as TrashItem[]) : []
    const fresh = items.filter(isFresh)
    if (fresh.length !== items.length) {
      save(fresh)
    }
    return fresh
  } catch {
    return []
  }
}

const save = (items: TrashItem[]): boolean => {
  try {
    localStorage.setItem(KEY, JSON.stringify(items))
    return true
  } catch {
    return false
  }
}

export const useTrash = create<{ items: TrashItem[] }>(() => ({ items: load() }))

export const pushTrash = (kind: TrashKind, label: string, data: unknown): string => {
  const item: TrashItem = {
    id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    label,
    deletedAt: Date.now(),
    data,
  }
  const items = [...useTrash.getState().items, item].filter(isFresh).slice(-MAX)
  save(items)
  useTrash.setState({ items })
  return item.id
}

export const purgeTrashItem = (id: string) => {
  const items = useTrash.getState().items.filter((item) => item.id !== id)
  save(items)
  useTrash.setState({ items })
}

export const clearTrash = () => {
  save([])
  useTrash.setState({ items: [] })
}

/** 恢复到对应存储；同 id 已存在时返回 false。 */
export const restoreTrashItem = (item: TrashItem): boolean => {
  try {
    if (item.kind === 'card') {
      const card = item.data as CharacterCard
      const cards = useCards.getState().cards
      if (cards.some((existing) => existing.id === card.id)) {
        return false
      }
      setCards([card, ...cards])
      return true
    }
    if (item.kind === 'persona') {
      const persona = item.data as UserPersona
      setPersonas([...usePersonas.getState().personas, persona])
      return true
    }
    if (item.kind === 'worldbook') {
      const entry = item.data as WorldbookEntry
      const entries = useWorldbook.getState().entries
      if (entries.some((existing) => existing.id === entry.id)) {
        return false
      }
      setWorldbook([...entries, entry])
      return true
    }
    if (item.kind === 'cardBookEntry') {
      const { cardId, entry } = item.data as { cardId: string; entry: WorldbookEntry }
      const cards = useCards.getState().cards
      const card = cards.find((existing) => existing.id === cardId)
      if (!card) {
        return false
      }
      setCards(
        cards.map((existing) =>
          existing.id === cardId
            ? { ...existing, characterBook: [...existing.characterBook, entry] }
            : existing
        )
      )
      return true
    }
  } catch {
    return false
  }
  return false
}
