/**
 * 识别当前构建是「新版」还是「经典版」。
 *
 * 经典版的 public/ 里有 variant.json（{"variant":"classic"}），新版没有。
 * 诊断报告以前只有 version 号，只能靠 1.5.x / 0.21.x 两条号段区分两条线，
 * 号段一旦重叠就会把版本判错（2026-11-25「TEXT 文本框」反馈排查时就卡在这里）。
 *
 * APK 离线包同样内置 dist/，所以离线时读本地 variant.json 也能得到正确答案。
 */
export const detectVariant = async (
  fetchImpl: typeof fetch = fetch
): Promise<'new' | 'classic'> => {
  if (typeof location !== 'undefined' && !/^https?:$/.test(location.protocol)) {
    return 'classic'
  }
  try {
    const response = await fetchImpl(`variant.json?t=${Date.now()}`, { cache: 'no-store' })
    if (!response.ok) {
      return 'new'
    }
    const raw: unknown = await response.json()
    return raw &&
      typeof raw === 'object' &&
      (raw as { variant?: unknown }).variant === 'classic'
      ? 'classic'
      : 'new'
  } catch {
    // 读不到（离线、被 SW 拦掉、文件不存在）一律按新版：经典版一定有这个文件
    return 'new'
  }
}
