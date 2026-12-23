/**
 * 选区导出后的三个出口：保存到手机、分享、复制。
 *
 * - APK：保存走原生桥（文字用 exportToDownloads，二进制用 beginDownload/writeChunk/endDownload）；
 *   分享走原生 shareText（系统分享面板）。
 * - 网页：保存走 blob 下载；分享优先 Web Share API，不支持时提示复制。
 */

type ExportBridge = {
  exportToDownloads?: (name: string, content: string) => boolean
  beginDownload?: (name: string, mime: string) => number
  writeChunk?: (token: number, base64: string) => boolean
  endDownload?: (token: number) => void
  abortDownload?: (token: number) => void
  shareText?: (text: string) => boolean
}

const bridge = (): ExportBridge | undefined => {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (window as { YeJianAndroid?: ExportBridge }).YeJianAndroid
}

const downloadBlob = (filename: string, blob: Blob) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 保存纯文本文件；APK 直接写下载目录，网页走浏览器下载 */
export const saveTextExport = (filename: string, content: string, mime: string): 'native' | 'web' => {
  const api = bridge()
  if (api?.exportToDownloads?.(filename, content) === true) {
    return 'native'
  }
  downloadBlob(filename, new Blob([content], { type: `${mime};charset=utf-8` }))
  return 'web'
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/** 保存二进制文件（docx 等）；APK 走分块写文件桥，网页走 blob 下载 */
export const saveBinaryExport = (filename: string, mime: string, bytes: Uint8Array): 'native' | 'web' => {
  const api = bridge()
  const token = api?.beginDownload?.(filename, mime) ?? -1
  if (api?.writeChunk && api.endDownload && token >= 0) {
    const base64 = bytesToBase64(bytes)
    const size = 48 * 1024
    for (let index = 0; index < base64.length; index += size) {
      if (api.writeChunk(token, base64.slice(index, index + size)) !== true) {
        api.abortDownload?.(token)
        return 'web'
      }
    }
    api.endDownload(token)
    return 'native'
  }
  downloadBlob(filename, new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime }))
  return 'web'
}

export type ShareResult = 'shared' | 'copied' | 'unsupported'

/**
 * 分享一段文字（选区对话）。APK 走系统分享面板；网页优先 Web Share，
 * 不支持时退回复制——对「分享到 DeepSeek 官方 App」来说复制粘贴同样可用。
 */
export const shareTextExport = async (title: string, text: string): Promise<ShareResult> => {
  const api = bridge()
  if (api?.shareText) {
    try {
      if (api.shareText(text)) {
        return 'shared'
      }
    } catch {
      // 落到下面的网页分享
    }
  }
  const share = typeof navigator !== 'undefined' ? navigator.share?.bind(navigator) : undefined
  if (share) {
    try {
      await share({ title, text })
      return 'shared'
    } catch {
      // 用户取消或浏览器拒绝，退回复制
    }
  }
  return copyTextExport(text) ? 'copied' : 'unsupported'
}

/** 复制失败时的兜底：QQ/微信内置浏览器常常没有 navigator.clipboard，用隐藏 textarea + execCommand */
const fallbackCopy = (text: string): boolean => {
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.top = '-1000px'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    area.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export const copyTextExport = (text: string): boolean => {
  try {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).catch(() => {
        fallbackCopy(text)
      })
      return true
    }
  } catch {
    // 落到兜底
  }
  return fallbackCopy(text)
}
