/**
 * APK 原生镜像存储：files/store/session-<id>.json
 *
 * 目的：IndexedDB 被 Chromium 整体清空/重建时，会话仍能从 App 私有目录自动恢复，
 * 不依赖用户在备份横幅上点「恢复」。写入按会话节流，删除同步删除，避免复活。
 */
import type { Session } from './types.js'

type NativeStoreBridge = {
  saveStore?: (name: string, content: string) => boolean
  listStore?: () => string
  readStore?: (name: string) => string
  deleteStore?: (name: string) => boolean
  clearStore?: () => boolean
}

const bridge = () => {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (window as { YeJianAndroid?: NativeStoreBridge }).YeJianAndroid
}

export const nativeStoreAvailable = () => {
  const api = bridge()
  return (
    typeof api?.saveStore === 'function' &&
    typeof api.listStore === 'function' &&
    typeof api.readStore === 'function' &&
    typeof api.deleteStore === 'function'
  )
}

const PREFIX = 'session-'
const SUFFIX = '.json'
const fileName = (id: string) => `${PREFIX}${id}${SUFFIX}`

export type NativeSessionEntry = { id: string; name: string; size: number; at: number }

export const listNativeSessions = (): NativeSessionEntry[] => {
  if (!nativeStoreAvailable()) {
    return []
  }
  try {
    const parsed: unknown = JSON.parse(bridge()?.listStore?.() ?? '[]')
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.flatMap((row) => {
      if (!row || typeof row !== 'object') {
        return []
      }
      const item = row as { name?: unknown; size?: unknown; at?: unknown }
      if (typeof item.name !== 'string' || !item.name.startsWith(PREFIX) || !item.name.endsWith(SUFFIX)) {
        return []
      }
      return [
        {
          id: item.name.slice(PREFIX.length, -SUFFIX.length),
          name: item.name,
          size: typeof item.size === 'number' ? item.size : 0,
          at: typeof item.at === 'number' ? item.at : 0,
        },
      ]
    })
  } catch {
    return []
  }
}

export const readNativeSession = (id: string): Session | null => {
  if (!nativeStoreAvailable()) {
    return null
  }
  try {
    const raw = bridge()?.readStore?.(fileName(id)) ?? ''
    if (!raw) {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const session = parsed as Session
    if (typeof session.id !== 'string' || !Array.isArray(session.messages)) {
      return null
    }
    return session
  } catch {
    return null
  }
}

export const writeNativeSession = (session: Session): boolean => {
  if (!nativeStoreAvailable()) {
    return false
  }
  try {
    return bridge()?.saveStore?.(fileName(session.id), JSON.stringify(session)) === true
  } catch {
    return false
  }
}

export const deleteNativeSession = (id: string) => {
  if (!nativeStoreAvailable()) {
    return
  }
  try {
    bridge()?.deleteStore?.(fileName(id))
  } catch {
    // 忽略
  }
}

export const clearNativeStore = () => {
  if (!nativeStoreAvailable()) {
    return
  }
  try {
    bridge()?.clearStore?.()
  } catch {
    // 忽略
  }
}

export const nativeStoreStats = () => {
  const list = listNativeSessions()
  const latest = list.reduce((max, item) => (item.at > max ? item.at : max), 0)
  return { count: list.length, latest }
}

const timers = new Map<string, number>()

/** 保存会话后 1.5 秒写镜像（同一会话合并），避免流式输出时频繁写盘 */
export const mirrorSessionSoon = (session: Session) => {
  if (!nativeStoreAvailable()) {
    return
  }
  const existing = timers.get(session.id)
  if (existing) {
    window.clearTimeout(existing)
  }
  timers.set(
    session.id,
    window.setTimeout(() => {
      timers.delete(session.id)
      writeNativeSession(session)
    }, 1500)
  )
}

/** 全量对齐镜像：写入所有会话、删掉已经不存在的（导入/清空/大改动后用），分片执行避免卡顿 */
export const syncNativeMirror = (sessions: Session[]) => {
  if (!nativeStoreAvailable()) {
    return
  }
  const keep = new Set(sessions.map((session) => session.id))
  for (const entry of listNativeSessions()) {
    if (!keep.has(entry.id)) {
      deleteNativeSession(entry.id)
    }
  }
  const queue = [...sessions]
  const step = () => {
    const next = queue.shift()
    if (!next) {
      return
    }
    writeNativeSession(next)
    window.setTimeout(step, 40)
  }
  step()
}
