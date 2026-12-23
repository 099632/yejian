type AndroidShareBridge = {
  isLocalMode?: () => boolean
  hasSharedZip: () => boolean
  getSharedName: () => string
  getSharedSize: () => number
  readSharedChunk: (offset: number, length: number) => string
  clearSharedZip: () => void
}

declare global {
  interface Window {
    YeJianAndroid?: AndroidShareBridge
  }
}

export const androidShareBridge = () =>
  typeof window !== 'undefined' ? window.YeJianAndroid : undefined

const MAX_ANDROID_SHARE = 256 * 1024 * 1024
const CHUNK = 512 * 1024

/** 从 APK 原生分享缓存中分块读取 ZIP，避免一次性把大文件交给桥 */
export const readAndroidSharedFile = (): File | null => {
  const bridge = androidShareBridge()
  if (!bridge?.hasSharedZip()) {
    return null
  }
  const size = bridge.getSharedSize()
  if (!Number.isFinite(size) || size <= 0) {
    return null
  }
  if (size > MAX_ANDROID_SHARE) {
    throw new Error('android-share-large')
  }
  const parts: ArrayBuffer[] = []
  let offset = 0
  while (offset < size) {
    const encoded = bridge.readSharedChunk(offset, Math.min(CHUNK, size - offset))
    if (!encoded) {
      throw new Error('android-share-read')
    }
    const binary = atob(encoded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    parts.push(bytes.buffer as ArrayBuffer)
    offset += bytes.length
  }
  const blob = new Blob(parts, { type: 'application/zip' })
  const name = bridge.getSharedName() || 'shared-import.zip'
  bridge.clearSharedZip()
  return new File([blob], name.endsWith('.zip') ? name : `${name}.zip`, {
    type: 'application/zip',
  })
}
