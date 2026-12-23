/**
 * 网页侧「本地热备份」：把最近会话正文 gzip+base64 写进 localStorage。
 *
 * 为什么需要它：2026-11-18 的事故里，WebView 的 IndexedDB（会话 + 附件）被整体清空/重建，
 * 而 localStorage 完好（旧调用日志还在）。所以把最近会话压进 localStorage，
 * 能在 IDB 被清后救回大部分文字；和 APK 的 files/backups 自动备份互补。
 */
import { gzipSync, gunzipSync, strFromU8, strToU8 } from 'fflate'
import { getVisibleMessages } from './branches.js'
import { addStagingSession, loadAllSessions } from './db.js'
import { mergeHistory, useChatStore } from './store.js'
import type { Message, Session } from './types.js'

export const HOT_BACKUP_KEY = 'yejian:hot-backup'
const KEY = HOT_BACKUP_KEY
const AT_KEY = 'yejian:hot-backup-at'
/** localStorage 通常 5MB，给角色卡/世界书/诊断留余量 */
const MAX_BASE64_CHARS = 1_500_000
const MAX_SESSIONS = 20
const MAX_MESSAGES = 40
const MAX_MESSAGE_CHARS = 4_000

export type HotSnapshot = {
  format: 'yejian-hotbackup'
  version: 1
  createdAt: number
  sessions: Session[]
  truncated?: boolean
}

export type HotBackupInfo = {
  createdAt: number
  sessionCount: number
  snapshot: HotSnapshot
}

const truncate = (text: string, limit = MAX_MESSAGE_CHARS) =>
  text.length <= limit ? text : `${text.slice(0, limit)}…`

const compactMessage = (message: Message): Message =>
  message.role === 'user'
    ? { ...message, content: truncate(message.content) }
    : {
        ...message,
        blocks: message.blocks.map((block) =>
          block.type === 'text' ? { ...block, text: truncate(block.text) } : block
        ),
      }

/** 只保留当前选中路径上最近的一段，并重新串成线性消息（分支信息丢一点，换取体积） */
const compactSession = (session: Session): Session => {
  const path = getVisibleMessages(session).slice(-MAX_MESSAGES)
  const messages = path.map((message, index) => ({
    ...compactMessage(message),
    parentId: index > 0 ? path[index - 1].id : null,
    selectedChildId: path[index + 1]?.id,
  }))
  return { ...session, messages, rootMessageId: messages[0]?.id ?? null }
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

const base64ToBytes = (value: string): Uint8Array => {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const compress = (snapshot: HotSnapshot): string =>
  bytesToBase64(gzipSync(strToU8(JSON.stringify(snapshot)), { level: 6 }))

/** 写热备份：会话变化后调用；压缩后超过 localStorage 预算就从最旧的开始丢 */
export const writeHotBackup = async (): Promise<boolean> => {
  try {
    const sessions = (await loadAllSessions()).sort((left, right) => right.updatedAt - left.updatedAt)
    if (sessions.length === 0) {
      return false
    }
    let kept = sessions.slice(0, MAX_SESSIONS).map(compactSession)
    let truncated = sessions.length > MAX_SESSIONS
    let encoded = ''
    while (kept.length > 0) {
      const snapshot: HotSnapshot = {
        format: 'yejian-hotbackup',
        version: 1,
        createdAt: Date.now(),
        sessions: kept,
        ...(truncated ? { truncated: true } : {}),
      }
      encoded = compress(snapshot)
      if (encoded.length <= MAX_BASE64_CHARS || kept.length === 1) {
        break
      }
      kept = kept.slice(0, Math.max(1, Math.floor(kept.length * 0.7)))
      truncated = true
    }
    if (!encoded || encoded.length > MAX_BASE64_CHARS) {
      return false
    }
    localStorage.setItem(KEY, encoded)
    localStorage.setItem(AT_KEY, String(Date.now()))
    return true
  } catch {
    // localStorage 满 / 被禁用：静默失败，不影响主流程
    return false
  }
}

export const readHotBackup = (): HotBackupInfo | null => {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) {
      return null
    }
    const parsed: unknown = JSON.parse(strFromU8(gunzipSync(base64ToBytes(raw))))
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const snapshot = parsed as HotSnapshot
    if (snapshot.format !== 'yejian-hotbackup' || !Array.isArray(snapshot.sessions)) {
      return null
    }
    return {
      createdAt: snapshot.createdAt,
      sessionCount: snapshot.sessions.length,
      snapshot,
    }
  } catch {
    return null
  }
}

/** 从热备份恢复：会话按 id 合并，不覆盖现存会话 */
export const restoreHotBackup = async (snapshot: HotSnapshot): Promise<number> => {
  if (snapshot.sessions.length === 0) {
    return 0
  }
  return mergeHistory(async () => {
    for (const session of snapshot.sessions) {
      await addStagingSession(session)
    }
  }).catch(() => 0)
}

let started = false
let timer = 0
let lastWrite = 0

/** 启动热备份调度：变化后节流 60 秒；切后台立即写；启动超过 24 小时补一份。 */
export const initHotBackup = (): (() => void) => {
  if (started) {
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
      void writeHotBackup()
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
  let lastAt = 0
  let hasBackup = false
  try {
    lastAt = Number(localStorage.getItem(AT_KEY) ?? '0')
    hasBackup = localStorage.getItem(KEY) !== null
  } catch {
    lastAt = 0
  }
  if (!hasBackup) {
    // 第一次会话出现后尽快落一份，避免「聊到一半突然关机，热备份还来不及写」
    schedule(1_500)
  } else if (Date.now() - lastAt > 24 * 60 * 60 * 1000) {
    schedule(5_000)
  }
  return () => {
    started = false
    unsubscribe()
    document.removeEventListener('visibilitychange', onVisibility)
    if (timer) {
      window.clearTimeout(timer)
      timer = 0
    }
  }
}
