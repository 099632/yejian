/**
 * APK 原生备份桥：把文字备份写进 App 私有目录（files/backups）。
 * 网页版没有这套桥，所有方法安全降级为「不可用」，不影响其它功能。
 */
export type NativeBackupInfo = { name: string; size: number; at: number }

type BackupBridge = {
  saveBackup?: (name: string, content: string) => boolean
  listBackups?: () => string
  readBackup?: (name: string) => string
  deleteBackup?: (name: string) => boolean
  exportToDownloads?: (name: string, content: string) => boolean
  chooseBackupFolder?: () => void
  getBackupFolder?: () => string
  clearBackupFolder?: () => void
  saveToBackupFolder?: (name: string, content: string) => boolean
  saveZipToBackupFolder?: (name: string) => boolean
}

const bridge = (): BackupBridge | undefined => {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (window as { YeJianAndroid?: BackupBridge }).YeJianAndroid
}

/** 只有 APK 且原生层是 0.21.58+ 才具备四个备份方法 */
export const nativeBackupAvailable = (): boolean => {
  const api = bridge()
  return Boolean(api?.saveBackup && api.listBackups && api.readBackup && api.deleteBackup)
}

export const saveNativeBackup = (name: string, content: string): boolean => {
  try {
    return bridge()?.saveBackup?.(name, content) === true
  } catch {
    return false
  }
}

export const listNativeBackups = (): NativeBackupInfo[] => {
  try {
    const raw = bridge()?.listBackups?.()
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

export const exportNativeBackupToDownloads = (name: string, content: string): boolean => {
  try {
    return bridge()?.exportToDownloads?.(name, content) === true
  } catch {
    return false
  }
}

export const readNativeBackup = (name: string): string => {
  try {
    return bridge()?.readBackup?.(name) ?? ''
  } catch {
    return ''
  }
}

export const deleteNativeBackup = (name: string): boolean => {
  try {
    return bridge()?.deleteBackup?.(name) === true
  } catch {
    return false
  }
}

/** 是否支持「用户自选备份文件夹」（APK 0.21.88+） */
export const nativeBackupFolderAvailable = (): boolean =>
  Boolean(bridge()?.chooseBackupFolder && bridge()?.saveToBackupFolder)

/** 弹出系统文件夹选择器；选完后原生层保存持久权限，网页用 getNativeBackupFolder 读取 */
export const chooseNativeBackupFolder = (): void => {
  try {
    bridge()?.chooseBackupFolder?.()
  } catch {
    // 忽略
  }
}

/** 当前自选备份文件夹（空字符串表示未设置，走默认「下载/夜笺」） */
export const getNativeBackupFolder = (): string => {
  try {
    return bridge()?.getBackupFolder?.() ?? ''
  } catch {
    return ''
  }
}

export const clearNativeBackupFolder = (): void => {
  try {
    bridge()?.clearBackupFolder?.()
  } catch {
    // 忽略
  }
}

/** 把文字备份写进用户选的文件夹 */
export const saveToNativeBackupFolder = (name: string, content: string): boolean => {
  try {
    return bridge()?.saveToBackupFolder?.(name, content) === true
  } catch {
    return false
  }
}

/** 把完整 ZIP 备份复制一份到用户选的文件夹 */
export const saveZipToNativeBackupFolder = (name: string): boolean => {
  try {
    return bridge()?.saveZipToBackupFolder?.(name) === true
  } catch {
    return false
  }
}
