/** 数据管理用的存储占用统计：总量、分类、备份文件；纯本地读取，不上传。 */
import { listNativeBackups, nativeBackupAvailable } from './nativeBackup.js'
import { loadAllSessions, measureFiles } from './chat/db.js'
import { HOT_BACKUP_KEY, readHotBackup } from './chat/hotBackup.js'
import { listNativeSessions, nativeStoreAvailable } from './chat/nativeStore.js'

export type StorageUsage = {
  usage: number
  quota: number
  sessions: { count: number; messages: number; bytes: number }
  files: { count: number; bytes: number }
  localStorage: { bytes: number; entries: { key: string; bytes: number }[] }
  hotBackup: { bytes: number; at: number } | null
  nativeStore: { count: number; bytes: number } | null
  nativeBackups: { count: number; bytes: number } | null
}

const encode = (text: string) => new TextEncoder().encode(text).length

export const measureStorage = async (): Promise<StorageUsage> => {
  let usage = 0
  let quota = 0
  try {
    const estimate = await navigator.storage?.estimate?.()
    usage = estimate?.usage ?? 0
    quota = estimate?.quota ?? 0
  } catch {
    // 忽略
  }

  const sessions = { count: 0, messages: 0, bytes: 0 }
  try {
    for (const session of await loadAllSessions()) {
      sessions.count += 1
      sessions.messages += session.messages.length
      sessions.bytes += encode(JSON.stringify(session))
    }
  } catch {
    // 忽略
  }

  const files = await measureFiles().catch(() => ({ count: 0, bytes: 0 }))

  const entries: { key: string; bytes: number }[] = []
  let localStorageBytes = 0
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index) ?? ''
      const value = localStorage.getItem(key) ?? ''
      const bytes = encode(key) + encode(value)
      localStorageBytes += bytes
      entries.push({ key, bytes })
    }
  } catch {
    // 忽略
  }
  entries.sort((left, right) => right.bytes - left.bytes)

  const hot = readHotBackup()
  const hotBytes = (() => {
    try {
      return encode(localStorage.getItem(HOT_BACKUP_KEY) ?? '')
    } catch {
      return 0
    }
  })()

  const nativeSessions = nativeStoreAvailable() ? listNativeSessions() : []
  const nativeBackups = nativeBackupAvailable() ? listNativeBackups() : []

  return {
    usage,
    quota,
    sessions,
    files,
    localStorage: { bytes: localStorageBytes, entries: entries.slice(0, 8) },
    hotBackup: hot ? { bytes: hotBytes, at: hot.createdAt } : null,
    nativeStore: nativeStoreAvailable()
      ? {
          count: nativeSessions.length,
          bytes: nativeSessions.reduce((sum: number, item: { size: number }) => sum + item.size, 0),
        }
      : null,
    nativeBackups: nativeBackupAvailable()
      ? {
          count: nativeBackups.length,
          bytes: nativeBackups.reduce((sum: number, item: { size: number }) => sum + item.size, 0),
        }
      : null,
  }
}

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B'
  }
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value >= 10 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`
}

export const formatBackupName = (name: string): string => {
  if (name === 'latest.json') {
    return 'latest'
  }
  const match = name.match(/^auto-(\d{4}-\d{2}-\d{2})\.json$/)
  return match ? match[1] : name
}
