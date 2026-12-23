/** APK 原生层的版本/缓存桥；网页版安全降级。 */
type NativeAppBridge = {
  getAppVersion?: () => string
  clearWebCache?: () => void
}

const bridge = () => {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (window as { YeJianAndroid?: NativeAppBridge }).YeJianAndroid
}

/** 已安装 APK 的 versionName；网页版返回 null */
export const nativeAppVersion = (): string | null => {
  try {
    const value = bridge()?.getAppVersion?.()
    return value && /^\d+\.\d+\.\d+$/.test(value) ? value : null
  } catch {
    return null
  }
}

/** 清 WebView 网页缓存并重载首页；返回是否交给原生处理 */
export const clearWebCacheAndReload = (): boolean => {
  try {
    if (typeof bridge()?.clearWebCache !== 'function') {
      return false
    }
    bridge()?.clearWebCache?.()
    return true
  } catch {
    return false
  }
}
