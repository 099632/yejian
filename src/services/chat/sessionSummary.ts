import type { SessionSummary } from './types.js'

/** 置顶优先，其次按置顶时间、更新时间倒序。 */
export const sortSessions = (sessions: SessionSummary[]) =>
  [...sessions].sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      (b.pinnedAt ?? 0) - (a.pinnedAt ?? 0) ||
      b.updatedAt - a.updatedAt
  )

export const sameSummary = (a: SessionSummary, b: SessionSummary) =>
  a.title === b.title &&
  a.createdAt === b.createdAt &&
  a.updatedAt === b.updatedAt &&
  a.pinned === b.pinned &&
  a.pinnedAt === b.pinnedAt
