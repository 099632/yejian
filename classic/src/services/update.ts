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

export const currentVersion = () =>
  document.querySelector('meta[name="application-version"]')?.getAttribute('content')?.trim() || '0.0.0'

export const versionCode = (version: string) => {
  const [major = 0, minor = 0, patch = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0)
  return major * 10000 + minor * 100 + patch
}

/** 当前安装包/网页的构建号，由发布时写入 build.json；APK 内是本地资源。 */
export const currentBuildCode = async (): Promise<number> => {
  try {
    const response = await fetch(`/build.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) {
      return 0
    }
    const raw: unknown = await response.json()
    if (raw && typeof raw === 'object' && 'versionCode' in raw) {
      const value = (raw as { versionCode?: unknown }).versionCode
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }
  } catch {
    // 忽略
  }
  return 0
}

/** 经典版资源里有 variant.json；APK 离线资源/网页都能读，避免把新版 1.5.x 当成更新。 */
const isClassicVariant = async (): Promise<boolean> => {
  try {
    const response = await fetch(`/variant.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) {
      return false
    }
    const raw: unknown = await response.json()
    return Boolean(raw && typeof raw === 'object' && (raw as { variant?: unknown }).variant === 'classic')
  } catch {
    return false
  }
}

/** 只检测经典版通道；新版 version.json 不参与。 */
import { recordUpdateCheck } from './diagnosticsSignals.js'

export const checkUpdate = async (): Promise<UpdateResult> => {
  const current = currentVersion()
  const currentBuild = await currentBuildCode()
  const classic = await isClassicVariant()
  // 经典版站点自己就有一份经典版 version.json：同源读取，避免跨域被 CORS 拦掉（历史版本曾跨域请求新域名，实际一直失败）
  void classic
  const endpoint = '/version.json'
  try {
    const response = await fetch(`${endpoint}?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`)
    }
    const raw: unknown = await response.json()
    if (!raw || typeof raw !== 'object') {
      throw new Error('bad response')
    }
    const data = raw as {
      version?: unknown
      versionCode?: unknown
      releaseDate?: unknown
      notes?: unknown
    }
    const release: ReleaseInfo = {
      version: typeof data.version === 'string' ? data.version : current,
      versionCode: typeof data.versionCode === 'number' ? data.versionCode : 0,
      releaseDate: typeof data.releaseDate === 'string' ? data.releaseDate : '',
      notes: Array.isArray(data.notes) ? data.notes.filter((item): item is string => typeof item === 'string') : [],
      downloadUrl: '/',
    }
    if (currentBuild > 0 && release.versionCode > currentBuild) {
      recordUpdateCheck('update', release.version)
      return { status: 'update', current, release }
    }
    if (currentBuild > 0 && release.versionCode < currentBuild) {
      recordUpdateCheck('newer', release.version)
      return { status: 'newer', current, release }
    }
    recordUpdateCheck('current', release.version)
    return { status: 'current', current, release }
  } catch (error) {
    recordUpdateCheck('error', error instanceof Error ? error.message : String(error))
    return {
      status: 'error',
      current,
      message: error instanceof Error ? error.message : String(error),
    }
  }
}
