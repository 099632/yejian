import { loadCards } from '../cards.js'
import { useSettings } from '../settings.js'
import {
  buildWorldbookRoster,
  buildWorldbookSelection,
  visibleWorldbookEntries,
  type WorldbookEntry,
  type WorldbookSelection,
} from '../worldbook.js'
import { getVisibleMessages } from './branches.js'
import type { Session } from './types.js'

const EMPTY: WorldbookSelection = {
  prompt: '',
  matches: [],
  usedChars: 0,
  skipped: 0,
  skippedDetails: [],
}

/** 会话绑定/当前卡自带的世界书条目；角色卡自带条目始终参与 */
export const cardBookEntriesFor = (
  session: Session,
  cardIdOverride?: string
): WorldbookEntry[] => {
  const bookCards = session.groupCardIds?.length
    ? session.groupCardIds
        .map((id) => loadCards().find((card) => card.id === id))
        .filter((card): card is NonNullable<typeof card> => Boolean(card))
    : (() => {
        const cardId =
          cardIdOverride ??
          (session.cardId === undefined
            ? useSettings.getState().roleplay.activeCardId
            : session.cardId)
        return cardId
          ? [loadCards().find((card) => card.id === cardId)].filter(
              (card): card is NonNullable<typeof card> => Boolean(card)
            )
          : []
      })()
  return bookCards.flatMap((card) =>
    card.characterBook.map((entry, index) => ({
      id: `card:${card.id}:${index}`,
      name: entry.name,
      keys: entry.keys,
      secondaryKeys: entry.secondaryKeys,
      content: entry.content,
      enabled: entry.enabled,
      constant: entry.constant,
      order: entry.order,
      priority: entry.priority,
      wholeWord: false,
      caseSensitive: false,
      source: `card:${card.id}` as const,
      createdAt: card.createdAt,
    }))
  )
}

/**
 * 喂给关键词匹配的额外上下文：前情档案、检查点、长期笔记里出现过的专名也算「提过」。
 * 长会话里角色名滚出最近 20 条消息后，靠这一段保住命中，避免模型「忘了这个人」。
 */
const promptMatchingContext = (session: Session): string => {
  const parts: string[] = []
  const continuity = session.continuity
  if (continuity) {
    parts.push(
      continuity.summary,
      continuity.lastScene,
      ...continuity.threads,
      continuity.relationship,
      continuity.characterName,
      continuity.userName
    )
  }
  const checkpoint = session.memory?.checkpoint?.summary
  if (checkpoint) {
    parts.push(checkpoint)
  }
  for (const note of session.memory?.notes ?? []) {
    parts.push(note.text)
  }
  return parts.filter(Boolean).join('\n').slice(0, 4000)
}

/**
 * 按「会话可见历史 + 本场绑定」算这一轮会注入的世界书。
 * 发送路径和上下文估算共用，避免两处各算一套导致百分比失真。
 */
export const buildSessionWorldbook = (
  session: Session,
  history?: Parameters<typeof buildWorldbookSelection>[0],
  question?: Parameters<typeof buildWorldbookSelection>[1],
  cardIdOverride?: string
): WorldbookSelection => {
  const settings = useSettings.getState()
  if (!settings.worldbookEnabled) {
    return EMPTY
  }
  const messages = history ?? getVisibleMessages(session)
  const last = messages.at(-1)
  const ask = question ?? (last?.role === 'user' ? last : undefined)
  if (!ask) {
    return EMPTY
  }
  return buildWorldbookSelection(
    messages,
    ask,
    cardBookEntriesFor(session, cardIdOverride),
    settings.worldbookMaxChars,
    2,
    session.worldbookBookIds,
    promptMatchingContext(session)
  )
}

/**
 * 世界名册：本轮没被关键词命中的条目压成一句摘要常驻在 system 里。
 * 和关键词世界书共用同一份可见条目集合，避免两处各算一套。
 */
export const buildSessionWorldbookRoster = (
  session: Session,
  selection: WorldbookSelection,
  cardIdOverride?: string
): string => {
  const settings = useSettings.getState()
  if (!settings.worldbookEnabled || selection.skipped === 0) {
    return ''
  }
  const entries = visibleWorldbookEntries(
    cardBookEntriesFor(session, cardIdOverride),
    session.worldbookBookIds
  )
  return buildWorldbookRoster(entries, new Set(selection.matches.map((match) => match.id)))
}
