/** 触发浏览器下载一份纯文本文件；APK 的 WebView 里同样走 blob + a[download] */
export const safeFileName = (name: string, fallback = 'yejian') => {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return (cleaned || fallback).slice(0, 80)
}

/** 触发下载任意 Blob（docx / zip 等二进制产物）；APK 的 WebView 里同样走 blob + a[download] */
export const downloadBlob = (filename: string, blob: Blob) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const downloadText = (filename: string, content: string, mime = 'application/json') =>
  downloadBlob(filename, new Blob([content], { type: `${mime};charset=utf-8` }))
