/**
 * 完整 ZIP 备份：唯一保留的备份形式。
 * 内容 = 全部会话 + 分支 + 消息 + 图片附件 + 设置/角色卡/世界书/人设（见 exportHistory）。
 * APK 写入 files/zip-backups，分块传输；网页版只能手动下载。
 */
import { exportHistory, importHistory } from './backup.js'
import { isZipFile, readArchive, readEntry } from './history/zipReader.js'
import { applySettingsSnapshot } from '../settingsTransfer.js'
import { useChatStore } from './store.js'
import { useSettings } from '../settings.js'
import { deleteNativeBackup, listNativeBackups } from '../nativeBackup.js'
import { HOT_BACKUP_KEY } from './hotBackup.js'
import { markUserBackupDone } from '../backupReminder.js'
import {
  abortNativeZip,
  appendNativeZip,
  beginNativeZip,
  deleteNativeZip,
  exportNativeZip,
  finishNativeZip,
  listNativeZips,
  nativeZipBackupAvailable,
  readNativeZipChunk,
  type NativeZipInfo,
} from '../nativeZipBackup.js'

const CHUNK = 512 * 1024
const MAX_KEEP = 2
const INTERVAL_MS = 60 * 60 * 1000
const CHECK_MS = 60 * 1000
const VISIBILITY_MIN_MS = 5 * 60 * 1000

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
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

const uniqueName = (name: string) => {
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
  return name.replace(/\.zip$/i, '') + '-' + stamp + '.zip'
}

/** 清掉旧的部分备份：JSON 自动备份文件 + 热备份 key；只在已有完整 ZIP 后执行。 */
export const cleanupLegacyBackups = () => {
  try {
    for (const file of listNativeBackups()) {
      deleteNativeBackup(file.name)
    }
  } catch {
    // 忽略
  }
  try {
    localStorage.removeItem(HOT_BACKUP_KEY)
    localStorage.removeItem('yejian:auto-backup-at')
  } catch {
    // 忽略
  }
}

export const listZipBackups = (): NativeZipInfo[] =>
  nativeZipBackupAvailable() ? listNativeZips() : []

export type ZipSaveResult = {
  name: string
  size: number
  downloaded: boolean
}

const downloadBlob = (name: string, blob: Blob) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 生成并保存一份完整 ZIP；网页版直接触发下载 */
export const saveZipBackup = async (
  onProgress?: (done: number, total: number) => void
): Promise<ZipSaveResult> => {
  const { name, blob } = await exportHistory()
  const finalName = uniqueName(name)
  if (!nativeZipBackupAvailable()) {
    downloadBlob(finalName, blob)
    markUserBackupDone()
    return { name: finalName, size: blob.size, downloaded: true }
  }
  if (!beginNativeZip(finalName)) {
    throw new Error('begin-failed')
  }
  try {
    for (let offset = 0; offset < blob.size; offset += CHUNK) {
      const slice = blob.slice(offset, Math.min(offset + CHUNK, blob.size))
      const bytes = new Uint8Array(await slice.arrayBuffer())
      if (!appendNativeZip(finalName, bytesToBase64(bytes))) {
        throw new Error('append-failed')
      }
      onProgress?.(Math.min(offset + CHUNK, blob.size), blob.size)
    }
    if (!finishNativeZip(finalName)) {
      throw new Error('finish-failed')
    }
  } catch (error) {
    abortNativeZip(finalName)
    throw error
  }
  const files = listNativeZips()
  for (const file of files.slice(MAX_KEEP)) {
    deleteNativeZip(file.name)
  }
  cleanupLegacyBackups()
  markUserBackupDone()
  return { name: finalName, size: blob.size, downloaded: false }
}

/** 恢复一份 ZIP：分块读回 → 交给现有导入流程（合并，不覆盖现有会话） */
export const restoreZipBackup = async (name: string): Promise<number> => {
  const info = listNativeZips().find((item) => item.name === name)
  if (!info) {
    throw new Error('missing')
  }
  const parts: Uint8Array[] = []
  for (let offset = 0; offset < info.size; offset += CHUNK) {
    const chunk = readNativeZipChunk(name, offset, Math.min(CHUNK, info.size - offset))
    if (!chunk) {
      throw new Error('read-failed')
    }
    parts.push(base64ToBytes(chunk))
  }
  const file = new File([new Blob(parts.map((part) => part.buffer as ArrayBuffer))], name, {
    type: 'application/zip',
  })
  // 先恢复聊天与附件（必须保证），再尝试恢复 ZIP 里的设置/角色卡/世界书/人设
  // 恢复备份沿用合并语义：本机同 id 的会话并入，不额外生成重复对话。
  const result = await importHistory(file, { mode: 'merge', snapshot: false })
  const count = result.created.length + result.merged.length
  try {
    if (await isZipFile(file)) {
      let snapshot: unknown = null
      for await (const entry of readArchive(file, {
        onlyPaths: new Set(['yejian/settings.json']),
      })) {
        if (entry.path === 'yejian/settings.json') {
          snapshot = JSON.parse(await (await readEntry(entry)).text())
        }
      }
      if (snapshot) {
        await applySettingsSnapshot(snapshot)
      }
    }
  } catch {
    // 设置恢复失败不影响聊天记录已恢复
  }
  return count
}

export const exportZipBackup = (name: string): boolean =>
  nativeZipBackupAvailable() ? exportNativeZip(name) : false

export const deleteZipBackup = (name: string): boolean =>
  nativeZipBackupAvailable() ? deleteNativeZip(name) : false

export const zipBackupStats = () => {
  const files = listZipBackups()
  return {
    count: files.length,
    bytes: files.reduce((sum, file) => sum + file.size, 0),
    latest: files.reduce((max, file) => (file.at > max ? file.at : max), 0),
  }
}

let started = false
let timer = 0
let dirty = false
let saving = false
let lastAt = 0

/** 自动备份：每分钟检查一次；有变化且距上次 ≥1 小时才生成；聊天中跳过 */
export const initZipBackup = (): (() => void) => {
  if (started || !nativeZipBackupAvailable()) {
    return () => {}
  }
  started = true
  const refreshLast = () => {
    const stats = zipBackupStats()
    lastAt = stats.latest
    if (stats.count === 0) {
      dirty = true
    }
    if (stats.count > 0) {
      cleanupLegacyBackups()
    }
  }
  refreshLast()
  const unsubscribeStore = useChatStore.subscribe((state, previous) => {
    if (state.sessions !== previous.sessions || state.sessionCache !== previous.sessionCache) {
      dirty = true
    }
  })
  const unsubscribeSettings = useSettings.subscribe(() => {
    dirty = true
  })
  const maybeSave = async (force = false) => {
    if (saving || !useSettings.getState().autoBackup) {
      return
    }
    if (!force && (!dirty || Date.now() - lastAt < INTERVAL_MS)) {
      return
    }
    if (Object.keys(useChatStore.getState().streaming).length > 0) {
      return
    }
    saving = true
    try {
      await saveZipBackup()
      dirty = false
      refreshLast()
    } catch {
      // 失败保持 dirty，下轮重试
    } finally {
      saving = false
    }
  }
  const tick = () => {
    void maybeSave()
  }
  timer = window.setInterval(tick, CHECK_MS)
  const onVisibility = () => {
    if (document.visibilityState === 'hidden' && dirty && Date.now() - lastAt >= VISIBILITY_MIN_MS) {
      void maybeSave(true)
    }
  }
  document.addEventListener('visibilitychange', onVisibility)
  // 首次打开/升级：没有 ZIP 或超过 24 小时，空闲几秒后补一份
  if (zipBackupStats().count === 0 || Date.now() - lastAt > 24 * 60 * 60 * 1000) {
    window.setTimeout(() => void maybeSave(true), 5_000)
  }
  return () => {
    started = false
    window.clearInterval(timer)
    unsubscribeStore()
    unsubscribeSettings()
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
