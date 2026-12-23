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
