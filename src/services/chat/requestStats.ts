/**
 * 最近一次请求的图片使用情况（只存计数，不含图片内容）。
 * 诊断用它回答「历史图片到底发了几张」，而不是只报会话里有多少张。
 */
export type RequestImageStats = {
  at: number
  mode: string
  /** 本次请求实际带上的图片数（含本轮提问的图片） */
  imagesIncluded: number
  /** 因预算或补传失败被跳过的历史图片数 */
  imagesSkipped: number
}

const KEY = 'yejian:last-request-image-stats'

export const recordRequestImageStats = (stats: Omit<RequestImageStats, 'at'>) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), ...stats }))
  } catch {
    // 存不下不影响主流程
  }
}

export const getRequestImageStats = (): RequestImageStats | null => {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as RequestImageStats
    return typeof parsed?.imagesIncluded === 'number' ? parsed : null
  } catch {
    return null
  }
}
