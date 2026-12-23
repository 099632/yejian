/**
 * 期望数据指纹：记住「本机应该有多少条会话、最后一条是什么」。
 *
 * 用途：启动时如果列表是空的、但指纹显示以前有数据，就能明确告诉用户
 * 「本机记录已被系统清理（原本 N 条）」，而不是让人对着空列表点「恢复」。
 */
import type { SessionSummary } from './types.js'

const KEY = 'yejian:data-fingerprint'

export type DataFingerprint = {
  count: number
  latestUpdatedAt: number
  lastTitle: string
}

export const readFingerprint = (): DataFingerprint | null => {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const row = parsed as Record<string, unknown>
    if (typeof row.count !== 'number' || typeof row.latestUpdatedAt !== 'number') {
      return null
    }
    return {
      count: row.count,
      latestUpdatedAt: row.latestUpdatedAt,
      lastTitle: typeof row.lastTitle === 'string' ? row.lastTitle : '',
    }
  } catch {
    return null
  }
}

export const writeFingerprint = (sessions: SessionSummary[]) => {
  if (sessions.length === 0) {
    return
  }
  let latest = sessions[0]
  for (const session of sessions) {
    if (session.updatedAt > latest.updatedAt) {
      latest = session
    }
  }
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        count: sessions.length,
        latestUpdatedAt: latest.updatedAt,
        lastTitle: latest.title || '',
      } satisfies DataFingerprint)
    )
  } catch {
    // 忽略
  }
}

export const clearFingerprint = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 忽略
  }
}
