// 安装包和本地文件只在用户点击时打开下载页。
export const isStandalone = () =>
  typeof window.YeJianAndroid !== 'undefined' || !/^https?:$/.test(location.protocol)

export type ReleaseInfo = {
  version: string
  versionCode: number
  releaseDate: string
  notes: string[]
  downloadUrl: string
}

export type UpdateResult =
  | { status: 'update'; current: string; release: ReleaseInfo }
  | { status: 'current'; current: string; release: ReleaseInfo }
  | { status: 'newer'; current: string; release: ReleaseInfo }
  | { status: 'error'; current: string; message: string }

import { nativeAppVersion } from './nativeApp.js'
import { recordUpdateCheck } from './diagnosticsSignals.js'

export const currentVersion = () => {
  // APK：用安装包的 versionName，避免旧页面缓存导致「已更新还显示旧版」
  const installed = nativeAppVersion()
  if (installed) {
    return installed
  }
  return (
    document.querySelector('meta[name="application-version"]')?.getAttribute('content')?.trim() ||
    '0.0.0'
  )
}

export const versionCode = (version: string) => {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0)
  return major * 10000 + minor * 100 + patch
}

/**
 * 当前版本的升级号。
 * APK 内以**安装包的 versionName** 为准：页面 meta 可能来自旧包/旧缓存
 * （曾出现「装好 1.4.3 还提示更新 1.4.3」——1.4.3 包里内置的是 1.4.2 的页面，
 * meta 报 10402，服务端 10403，于是永远觉得有新版）。
 * 网页版才用构建时注入的 meta。
 */
export const currentVersionCode = () => {
  const installed = nativeAppVersion()
  if (installed) {
    return versionCode(installed)
  }
  const raw = document
    .querySelector('meta[name="application-version-code"]')
    ?.getAttribute('content')
  const value = raw ? Number.parseInt(raw, 10) : Number.NaN
  return Number.isSafeInteger(value) && value > 0 ? value : versionCode(currentVersion())
}

const isRelease = (value: unknown): value is ReleaseInfo => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const row = value as Record<string, unknown>
  return (
    typeof row.version === 'string' &&
    /^\d+\.\d+\.\d+$/.test(row.version) &&
    typeof row.versionCode === 'number' &&
    Number.isSafeInteger(row.versionCode) &&
    typeof row.releaseDate === 'string' &&
    Array.isArray(row.notes) &&
    row.notes.every((note) => typeof note === 'string' && note.length <= 300) &&
    typeof row.downloadUrl === 'string' &&
    row.downloadUrl.startsWith('/')
  )
}

/** 只读取同站静态 version.json；不需要后端服务 */

export const checkUpdate = async (): Promise<UpdateResult> => {
  const current = currentVersion()
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    const data: unknown = await response.json()
    if (!isRelease(data)) {
      throw new Error('version.json 格式不对')
    }
    const currentCode = currentVersionCode()
    if (data.versionCode > currentCode) {
      recordUpdateCheck('update', data.version)
      return { status: 'update', current, release: data }
    }
    if (data.versionCode < currentCode) {
      recordUpdateCheck('newer', data.version)
      return { status: 'newer', current, release: data }
    }
    recordUpdateCheck('current', data.version)
    return { status: 'current', current, release: data }
  } catch (error) {
    recordUpdateCheck('error', error instanceof Error ? error.message : String(error))
    return {
      status: 'error',
      current,
      message: error instanceof Error ? error.message : String(error),
    }
  }
}
