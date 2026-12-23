import { translate } from '../../i18n/index.js'
import { monthKey } from '../../utils/format.js'
import type { SessionSummary } from './types.js'

const DAY = 86_400_000

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** 分组：今天 / 昨天 / 7 天内 / 30 天内 / 按月 */
export const groupSessions = (sessions: SessionSummary[], now: number, t = translate) => {
  const groups: { key: string; label: string; sessions: SessionSummary[] }[] = []
  const pinned = sessions.filter((session) => session.pinned)
  if (pinned.length > 0) {
    groups.push({ key: 'pinned', label: t('sessionPinnedGroup'), sessions: pinned })
  }
  for (const session of sessions) {
    if (session.pinned) {
      continue
    }
    const diff = Math.floor((now - startOfDay(session.updatedAt)) / DAY)
    const key =
      diff <= 0
        ? 'sessionHistoryTimelineLabelToday'
        : diff <= 1
          ? 'sessionHistoryTimelineLabelYesterday'
          : diff < 7
            ? 'sessionHistoryTimelineLabel7days'
            : diff < 30
              ? 'sessionHistoryTimelineLabel30days'
              : null
    const groupKey = key ?? monthKey(session.updatedAt) ?? ''
    const last = groups.at(-1)
    if (last?.key === groupKey) {
      last.sessions.push(session)
    } else {
      groups.push({ key: groupKey, label: key ? t(key) : groupKey, sessions: [session] })
    }
  }
  return groups
}

/** 折叠时保留的置顶条数 */
export const PINNED_PREVIEW_COUNT = 3

export type PinnedGroupView = {
  /** 是否显示「展开/收起」按钮 */
  collapsible: boolean
  visible: SessionSummary[]
  /** 被折叠掉的条数（用于「展开置顶（还有 N 个）」） */
  hiddenCount: number
}

/**
 * 「置顶」分组要显示哪些会话（2026-11-26 个性化设置）。
 * - 设置关闭：全部展开，不显示折叠按钮；
 * - 设置打开：超过 3 条折叠成 3 条；当前打开的对话即使不在前 3 也保留显示，
 *   免得用户找不到自己正在聊的那条；用户手动展开后全部显示。
 */
export const pinnedGroupView = (
  pinned: SessionSummary[],
  options: { activeId: string | null; collapse: boolean; expanded: boolean }
): PinnedGroupView => {
  const collapsible = options.collapse && pinned.length > PINNED_PREVIEW_COUNT
  if (!collapsible || options.expanded) {
    return { collapsible, visible: pinned, hiddenCount: 0 }
  }
  const top = pinned.slice(0, PINNED_PREVIEW_COUNT)
  const active = options.activeId ? pinned.find((session) => session.id === options.activeId) : undefined
  const visible = active && !top.some((session) => session.id === active.id) ? [...top, active] : top
  const hiddenCount = pinned.length - visible.length
  // 当前对话被保留后可能一条都不剩，这时不显示「展开置顶（还有 0 个）」
  return { collapsible: hiddenCount > 0, visible, hiddenCount }
}
