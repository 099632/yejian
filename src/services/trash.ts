import { logAction } from './diagnostics.js'
import { create } from 'zustand'
import type { CharacterCard } from './cards.js'
import type { UserPersona } from './personas.js'
import type { WorldbookEntry } from './worldbook.js'
import { saveApiCards, useSettings, type ApiCard } from './settings.js'
import { setCards, useCards } from '../components/cards/cardsStore.js'
import { restoreSession } from './chat/store.js'
import type { Session } from './chat/types.js'
import { setPersonas, usePersonas } from '../components/personas/personasStore.js'
import { setWorldbook, useWorldbook } from '../components/worldbook/worldbookStore.js'

/** 可撤销的删除类型 */
export type TrashKind =
  | 'card'
  | 'persona'
  | 'worldbook'
  | 'cardBookEntry'
  | 'apiCard'
  | 'messages'
  | 'sessionSnapshot'

export type TrashItem = {
  id: string
  kind: TrashKind
  /** 显示名（角色名 / 人设名 / 条目名 / 站点名） */
  label: string
  deletedAt: number
  /** 恢复所需数据（JSON 可序列化） */
  data: unknown
}

const KEY = 'yejian:trash'
const MAX = 100
/** 回收站统一保留 7 天，过期自动彻底删除 */
export const TRASH_RETENTION_DAYS = 7
const MAX_AGE_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000

const isFresh = (item: TrashItem) =>
  typeof item.deletedAt === 'number' && Date.now() - item.deletedAt <= MAX_AGE_MS

const load = (): TrashItem[] => {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : []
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

/** 写入回收站；返回是否真的写进了 localStorage（配额满时合并前快照要据此提示）。 */
const save = (items: TrashItem[]): boolean => {
  try {
    localStorage.setItem(KEY, JSON.stringify(items))
    return true
  } catch {
    // 忽略：垃圾桶写不进去也不影响删除本身
    return false
  }
}

/** 全局垃圾桶：删除时存一份，之后可恢复 */
export const useTrash = create<{ items: TrashItem[] }>(() => ({ items: load() }))

export const pushTrash = (kind: TrashKind, label: string, data: unknown): string => {
  const item: TrashItem = {
    id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    label,
    deletedAt: Date.now(),
    data,
  }
  logAction('trash-push', `${kind}:${label}`)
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
  logAction('trash-clear')
  save([])
  useTrash.setState({ items: [] })
}

/** 批量删除消息时整段会话快照的回收站上限：localStorage 放不下太大的会话，超了就只保留 10 秒撤销 */
export const MESSAGE_TRASH_MAX_BYTES = 400_000
/** 最多保留几段消息删除快照，避免把 localStorage 写满 */
const MESSAGE_TRASH_MAX_ITEMS = 5

/**
 * 批量删除消息时把删除前的整段会话快照存进回收站。
 * 快照只保留最近 5 段、单段不超过 400KB；写入失败（空间不足）返回 null，不影响 10 秒撤销。
 */
export const pushMessagesTrash = (
  label: string,
  sessionId: string,
  snapshot: Session,
  count: number
): string | null => {
  const data = { sessionId, snapshot, count }
  try {
    if (JSON.stringify(data).length > MESSAGE_TRASH_MAX_BYTES) {
      return null
    }
  } catch {
    return null
  }
  logAction('trash-push', `messages:${label} count=${count}`)
  const item: TrashItem = {
    id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'messages',
    label,
    deletedAt: Date.now(),
    data,
  }
  const state = useTrash.getState().items
  const messageItems = state.filter((entry) => entry.kind === 'messages')
  const overflow = Math.max(0, messageItems.length - (MESSAGE_TRASH_MAX_ITEMS - 1))
  const dropped = new Set(messageItems.slice(0, overflow).map((entry) => entry.id))
  const items = [...state.filter((entry) => !dropped.has(entry.id)), item]
    .filter(isFresh)
    .slice(-MAX)
  save(items)
  useTrash.setState({ items })
  return item.id
}

/** 合并导入前的整段会话快照上限：localStorage 放不下太大内容，超了就不存快照并写诊断日志。 */
export const SESSION_SNAPSHOT_MAX_BYTES = 1_000_000
/** 最多保留几段合并前快照，避免把 localStorage 写满 */
const SESSION_SNAPSHOT_MAX_ITEMS = 3

/**
 * 合并导入前把目标会话的原快照写进回收站：合并后可从这里恢复到合并前的状态。
 * 会话太大或存储写满时返回 null，不阻断导入。
 */
export const pushSessionSnapshotTrash = (
  label: string,
  session: Session,
  note: string
): string | null => {
  const data = { sessionId: session.id, snapshot: session, note }
  let bytes = 0
  try {
    bytes = JSON.stringify(data).length
  } catch {
    logAction('trash-skip', `sessionSnapshot:${label} unserializable`)
    return null
  }
  if (bytes > SESSION_SNAPSHOT_MAX_BYTES) {
    logAction('trash-skip', `sessionSnapshot:${label} too-large bytes=${bytes}`)
    return null
  }
  const item: TrashItem = {
    id: `t-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: 'sessionSnapshot',
    label,
    deletedAt: Date.now(),
    data,
  }
  const state = useTrash.getState().items
  const snapshots = state.filter((entry) => entry.kind === 'sessionSnapshot')
  const overflow = Math.max(0, snapshots.length - (SESSION_SNAPSHOT_MAX_ITEMS - 1))
  const dropped = new Set(snapshots.slice(0, overflow).map((entry) => entry.id))
  const items = [...state.filter((entry) => !dropped.has(entry.id)), item]
    .filter(isFresh)
    .slice(-MAX)
  if (!save(items)) {
    // 写不进去就不能假装可恢复：调用方会提示「未保存合并前快照」。
    logAction('trash-skip', `sessionSnapshot:${label} storage-full bytes=${bytes}`)
    return null
  }
  logAction(
    'trash-push',
    `sessionSnapshot:${label} messages=${session.messages.length} bytes=${bytes} note=${note}`
  )
  useTrash.setState({ items })
  return item.id
}

/** 把一条垃圾桶记录恢复到对应存储；成功返回 true（消息快照是异步写回） */
export const restoreTrashItem = (item: TrashItem): boolean | Promise<boolean> => {
  logAction('trash-restore', `${item.kind}:${item.label}`)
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
    if (item.kind === 'apiCard') {
      const card = item.data as ApiCard
      const cards = useSettings.getState().apiCards
      if (cards.some((existing) => existing.id === card.id)) {
        return false
      }
      saveApiCards([...cards, card])
      return true
    }
    if (item.kind === 'messages') {
      const { sessionId, snapshot } = item.data as { sessionId: string; snapshot: Session }
      // 会话在最近使用列表里才恢复；已被删除的会话走回收站的会话恢复
      return restoreSession(sessionId, snapshot)
    }
    if (item.kind === 'sessionSnapshot') {
      const { sessionId, snapshot } = item.data as { sessionId: string; snapshot: Session }
      // 合并导入只改会话内容，不删除会话；恢复时整体覆盖回合并前的快照。
      return restoreSession(sessionId, snapshot)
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
