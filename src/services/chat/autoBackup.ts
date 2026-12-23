/**
 * 本机自动备份（仅 APK）：把「会话正文 + localStorage 里的角色卡/世界书/人设/设置」写进
 * App 私有目录，跑在原生层；WebView 的 IndexedDB 被系统清理后仍然能恢复。
 *
 * 只备份文字：附件原件（图片/文件 Blob）不在备份里，恢复后附件显示为缺失。
 */
import { addStagingSession, loadAllSessions } from './db.js'
import { mergeHistory, useChatStore } from './store.js'
import { useSettings } from '../settings.js'
import {
  deleteNativeBackup,
  exportNativeBackupToDownloads,
  getNativeBackupFolder,
  listNativeBackups,
  nativeBackupAvailable,
  readNativeBackup,
  saveNativeBackup,
  saveToNativeBackupFolder,
} from '../nativeBackup.js'
import type { Session } from './types.js'

export type AutoBackupSnapshot = {
  format: 'yejian-autobackup'
  version: 1
  createdAt: number
  sessions: Session[]
  /** localStorage 里 yejian: 前缀的文本数据（不含 API Key、诊断日志等） */
  localStorage: Record<string, string>
  /** 因为太大/敏感没有放进来的键 */
  skippedKeys?: string[]
  /** 会话太多时只保留最近的一部分 */
  truncated?: boolean
}

const LATEST_NAME = 'latest.json'
const DAILY_PREFIX = 'auto-'
const LAST_AUTO_KEY = 'yejian:auto-backup-at'
const MAX_SNAPSHOT_CHARS = 12_000_000
const MAX_LOCAL_VALUE_CHARS = 512_000
const SKIP_KEYS = new Set([
  'yejian:api-key',
  'yejian:api-cards',
  'yejian:diagnostics',
  'yejian:has-chat-data',
  'yejian:auto-backup-at',
  'yejian:last-backup-at',
  'yejian:backup-reminder-snooze',
])

const dateStamp = () => new Date().toISOString().slice(0, 10)

const collectLocalStorage = (): { values: Record<string, string>; skippedKeys: string[] } => {
  const values: Record<string, string> = {}
  const skippedKeys: string[] = []
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key || !key.startsWith('yejian:') || SKIP_KEYS.has(key)) {
        continue
      }
      const value = localStorage.getItem(key)
      if (value === null) {
        continue
      }
      if (value.length > MAX_LOCAL_VALUE_CHARS) {
        skippedKeys.push(key)
        continue
      }
      values[key] = value
    }
  } catch {
    // localStorage 不可用时只备份会话
  }
  return { values, skippedKeys }
}

/** 组装一份备份快照；会话按更新时间倒序，超过体积上限时从最旧的开始丢并标记 truncated。 */
export const buildAutoBackupSnapshot = async (): Promise<AutoBackupSnapshot | null> => {
  const sessions = await loadAllSessions().catch(() => [])
  const { values, skippedKeys } = collectLocalStorage()
  const ordered = [...sessions].sort((left, right) => right.updatedAt - left.updatedAt)
  let kept = ordered
  let truncated = false
  const sizeOf = () =>
    JSON.stringify({ sessions: kept, localStorage: values }).length
  while (kept.length > 0 && sizeOf() > MAX_SNAPSHOT_CHARS) {
    kept = kept.slice(0, Math.max(1, Math.floor(kept.length * 0.8)))
    truncated = true
  }
  if (sizeOf() > MAX_SNAPSHOT_CHARS) {
    // localStorage 本身就超限时放弃这次备份，避免写坏文件
    return null
  }
  return {
    format: 'yejian-autobackup',
    version: 1,
    createdAt: Date.now(),
    sessions: kept,
    localStorage: values,
    ...(skippedKeys.length > 0 ? { skippedKeys } : {}),
    ...(truncated ? { truncated } : {}),
  }
}

/** 写一份自动备份：latest.json + 当天一份，只保留 1 份日备份（合计 2 份）。 */
export const writeAutoBackup = async (): Promise<boolean> => {
  if (!nativeBackupAvailable()) {
    return false
  }
  const snapshot = await buildAutoBackupSnapshot()
  if (!snapshot) {
    return false
  }
  const text = JSON.stringify(snapshot)
  if (!saveNativeBackup(LATEST_NAME, text)) {
    return false
  }
  saveNativeBackup(`${DAILY_PREFIX}${dateStamp()}.json`, text)
  // 再写一份到用户自选文件夹；没设置就写默认「下载/夜笺」（卸载 App 也不会丢）。
  if (getNativeBackupFolder()) {
    saveToNativeBackupFolder(LATEST_NAME, text)
  } else {
    exportNativeBackupToDownloads(LATEST_NAME, text)
  }
  const daily = listNativeBackups()
    .filter((file) => file.name.startsWith(DAILY_PREFIX))
    .sort((left, right) => right.at - left.at)
  for (const file of daily.slice(1)) {
    deleteNativeBackup(file.name)
  }
  try {
    localStorage.setItem(LAST_AUTO_KEY, String(Date.now()))
  } catch {
    // 忽略
  }
  return true
}

export type LatestAutoBackup = {
  createdAt: number
  sessionCount: number
  snapshot: AutoBackupSnapshot
}

const parseSnapshot = (text: string): AutoBackupSnapshot | null => {
  try {
    const parsed: unknown = JSON.parse(text)
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const snapshot = parsed as AutoBackupSnapshot
    if (snapshot.format !== 'yejian-autobackup' || !Array.isArray(snapshot.sessions)) {
      return null
    }
    return snapshot
  } catch {
    return null
  }
}

/** 读取最新一份本机备份（不存在/损坏返回 null） */
export const readLatestAutoBackup = (): LatestAutoBackup | null => {
  if (!nativeBackupAvailable()) {
    return null
  }
  const snapshot = parseSnapshot(readNativeBackup(LATEST_NAME))
  if (!snapshot) {
    return null
  }
  return {
    createdAt: snapshot.createdAt,
    sessionCount: snapshot.sessions.length,
    snapshot,
  }
}

export type RestoreResult = { sessions: number; settings: number }

/** 恢复：会话按 id 合并（不覆盖已有），localStorage 只补缺失的键，随后需要刷新页面生效。 */
/** 读取指定名字的本机自动备份文件（storage manager 里逐份查看/恢复） */
export const readAutoBackupFile = (name: string): AutoBackupSnapshot | null => {
  try {
    const raw = readNativeBackup(name)
    if (!raw) {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const snapshot = parsed as AutoBackupSnapshot
    if (snapshot.format !== 'yejian-autobackup' || !Array.isArray(snapshot.sessions)) {
      return null
    }
    return snapshot
  } catch {
    return null
  }
}

export const restoreAutoBackup = async (snapshot: AutoBackupSnapshot): Promise<RestoreResult> => {
  let settings = 0
  try {
    for (const [key, value] of Object.entries(snapshot.localStorage ?? {})) {
      if (key.startsWith('yejian:') && !SKIP_KEYS.has(key) && localStorage.getItem(key) === null) {
        localStorage.setItem(key, value)
        settings += 1
      }
    }
  } catch {
    // localStorage 不可用时只恢复会话
  }
  let sessions = 0
  if (snapshot.sessions.length > 0) {
    sessions = await mergeHistory(async () => {
      for (const session of snapshot.sessions) {
        await addStagingSession(session)
      }
    }).catch(() => 0)
  }
  return { sessions, settings }
}

let started = false
let timer = 0
let lastWrite = 0

/** 启动自动备份：会话变化后节流写入；切后台时立即写一次；启动时超过 24 小时补一份。 */
export const initAutoBackup = (): (() => void) => {
  if (started || !nativeBackupAvailable()) {
    return () => {}
  }
  started = true
  const schedule = (delay = 20_000) => {
    if (timer) {
      return
    }
    timer = window.setTimeout(() => {
      timer = 0
      if (Date.now() - lastWrite < 10_000) {
        return
      }
      lastWrite = Date.now()
      if (useSettings.getState().autoBackup) {
        void writeAutoBackup()
      }
    }, delay)
  }
  const unsubscribe = useChatStore.subscribe((state, previous) => {
    if (state.sessions !== previous.sessions || state.sessionCache !== previous.sessionCache) {
      schedule()
    }
  })
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      schedule(0)
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  const lastAuto = Number((() => {
    try {
      return localStorage.getItem(LAST_AUTO_KEY) ?? '0'
    } catch {
      return '0'
    }
  })())
  if (Date.now() - lastAuto > 24 * 60 * 60 * 1000 && useSettings.getState().autoBackup) {
    schedule(2_000)
  }
  // 开关打开时立即补一份
  const unsubscribeSettings = useSettings.subscribe((state, previous) => {
    if (state.autoBackup && !previous.autoBackup) {
      lastWrite = 0
      schedule(500)
    }
  })
  return () => {
    started = false
    unsubscribe()
    unsubscribeSettings()
    document.removeEventListener('visibilitychange', onVisibility)
    if (timer) {
      window.clearTimeout(timer)
      timer = 0
    }
  }
}
