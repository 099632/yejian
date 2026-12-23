/**
 * 服务端实际 token 与最近一次请求的图片使用情况。
 *
 * 本地 token 估算只是粗估（中文 0.75/字、其它 0.3/字），和服务端实际计费会差出几十个百分点；
 * 自动整理与硬上限如果只看粗估，就会出现「本地算 43%、服务端已经 70%」的漏判。
 * 这里记录服务端回传的真实 input token（含缓存读），供整理阈值与发送前保护取较大值。
 */

const TOKENS_KEY = 'yejian:actual-input-tokens'
const LAST_REQUEST_KEY = 'yejian:last-request-stats'
const MAX_SESSIONS = 40

export type RequestImageStats = {
  at: number
  /** 本次请求实际带上的历史图片数 */
  imagesIncluded: number
  /** 因为补传失败/预算被跳过的历史图片数 */
  imagesSkipped: number
}

const readMap = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(TOKENS_KEY)
    if (!raw) {
      return {}
    }
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

/** 记录服务端回传的本次输入 token（未命中 + 缓存读） */
export const recordActualInputTokens = (sessionId: string, tokens: number) => {
  if (!sessionId || !Number.isFinite(tokens) || tokens <= 0) {
    return
  }
  const map = readMap()
  map[sessionId] = Math.round(tokens)
  const keys = Object.keys(map)
  if (keys.length > MAX_SESSIONS) {
    for (const key of keys.slice(0, keys.length - MAX_SESSIONS)) {
      Reflect.deleteProperty(map, key)
    }
  }
  try {
    localStorage.setItem(TOKENS_KEY, JSON.stringify(map))
  } catch {
    // 存不下就只影响「按实际 token 触发整理」，不影响主流程
  }
}

export const getActualInputTokens = (sessionId: string): number | undefined => {
  const value = readMap()[sessionId]
  return typeof value === 'number' && value > 0 ? value : undefined
}

export const recordRequestImageStats = (stats: { imagesIncluded: number; imagesSkipped: number }) => {
  try {
    localStorage.setItem(
      LAST_REQUEST_KEY,
      JSON.stringify({ at: Date.now(), ...stats } satisfies RequestImageStats)
    )
  } catch {
    // 忽略
  }
}

export const getRequestImageStats = (): RequestImageStats | null => {
  try {
    const raw = localStorage.getItem(LAST_REQUEST_KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as RequestImageStats
    return typeof parsed?.imagesIncluded === 'number' ? parsed : null
  } catch {
    return null
  }
}
