/** 是否运行在夜笺 APK 或已安装的 PWA 中；这类环境不应该再显示「获取源码」 */
export const isInstalledApp = () => {
  if (typeof window === 'undefined') {
    return false
  }
  return (
    /YeJianApp/i.test(navigator.userAgent) ||
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** 老内核判定阈值：Chrome 主版本低于它就算老内核（Chrome 91 等旧 WebView 导入大 ZIP 容易内存不足） */
export const OLD_KERNEL_CHROME_VERSION = 100

/** 从 UA 解析 Chrome 主版本；Safari / Firefox 等非 Chrome 内核返回 null */
export const chromeMajorVersion = (userAgent: string): number | null => {
  const match = /Chrome\/(\d+)/.exec(userAgent)
  return match ? Number(match[1]) : null
}

/** 当前设备的 Chrome 主版本；非浏览器环境或非 Chrome 内核返回 null */
export const currentChromeMajorVersion = (): number | null =>
  typeof navigator === 'undefined' ? null : chromeMajorVersion(navigator.userAgent)
