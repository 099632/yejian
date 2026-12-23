/** 完整 ZIP 备份：全部会话 + 分支 + 消息 + 附件；APK 分块写入私有目录，网页版直接下载。 */
import { exportHistory, importHistory } from './backup.js'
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
const MAX_KEEP = 3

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

const downloadBlob = (name: string, blob: Blob) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export type ZipSaveResult = { name: string; size: number; downloaded: boolean }

export const listZipBackups = (): NativeZipInfo[] =>
  nativeZipBackupAvailable() ? listNativeZips() : []

/** 生成并保存一份完整 ZIP；网页版直接触发下载 */
export const saveZipBackup = async (
  onProgress?: (done: number, total: number) => void
): Promise<ZipSaveResult> => {
  const { name, blob } = await exportHistory()
  const finalName = uniqueName(name)
  if (!nativeZipBackupAvailable()) {
    downloadBlob(finalName, blob)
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
  return { name: finalName, size: blob.size, downloaded: false }
}

/** 恢复一份 ZIP：分块读回，交给现有导入流程（合并，不覆盖现有会话） */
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
  return importHistory(file)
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
