/** 完整 ZIP 备份的原生桥（files/zip-backups），分块读写，网页版安全降级。 */
export type NativeZipInfo = { name: string; size: number; at: number }

type ZipBridge = {
  beginZipBackup?: (name: string) => boolean
  appendZipBackup?: (name: string, base64Chunk: string) => boolean
  finishZipBackup?: (name: string) => boolean
  abortZipBackup?: (name: string) => void
  listZipBackups?: () => string
  readZipBackupChunk?: (name: string, offset: number, length: number) => string
  deleteZipBackup?: (name: string) => boolean
  exportZipBackup?: (name: string) => boolean
}

const bridge = () => {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (window as { YeJianAndroid?: ZipBridge }).YeJianAndroid
}

export const nativeZipBackupAvailable = () => {
  const api = bridge()
  return (
    typeof api?.beginZipBackup === 'function' &&
    typeof api.appendZipBackup === 'function' &&
    typeof api.finishZipBackup === 'function' &&
    typeof api.listZipBackups === 'function' &&
    typeof api.readZipBackupChunk === 'function' &&
    typeof api.deleteZipBackup === 'function'
  )
}

export const beginNativeZip = (name: string) => bridge()?.beginZipBackup?.(name) === true
export const appendNativeZip = (name: string, chunk: string) =>
  bridge()?.appendZipBackup?.(name, chunk) === true
export const finishNativeZip = (name: string) => bridge()?.finishZipBackup?.(name) === true
export const abortNativeZip = (name: string) => bridge()?.abortZipBackup?.(name)
export const deleteNativeZip = (name: string) => bridge()?.deleteZipBackup?.(name) === true
export const exportNativeZip = (name: string) => bridge()?.exportZipBackup?.(name) === true

export const listNativeZips = (): NativeZipInfo[] => {
  try {
    const raw = bridge()?.listZipBackups?.()
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .map((item) => ({
        name: typeof item.name === 'string' ? item.name : '',
        size: typeof item.size === 'number' ? item.size : 0,
        at: typeof item.at === 'number' ? item.at : 0,
      }))
      .filter((item) => item.name.length > 0)
  } catch {
    return []
  }
}

export const readNativeZipChunk = (name: string, offset: number, length: number): string => {
  try {
    return bridge()?.readZipBackupChunk?.(name, offset, length) ?? ''
  } catch {
    return ''
  }
}
