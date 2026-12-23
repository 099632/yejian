/**
 * 轻量性能监视：只记录计数/毫秒，不含任何聊天内容。
 * 用于回答「卡不卡、卡在哪」——长任务数量 + 滚动期间的动画帧间隔。
 *
 * 统计会累计到 localStorage，重启 App 后仍保留（用户经常卡了就重启再导报告）。
 */
type PerfTotals = {
  longTasks: number
  longTaskMax: number
  scrollFrames: number
  scrollSlow: number
  scrollWorst: number
  sessionLoads: number
  sessionLoadMsLast: number
  sessionLoadMsMax: number
  since: number
}

const KEY = 'yejian:perf-stats'

const empty = (): PerfTotals => ({
  longTasks: 0,
  longTaskMax: 0,
  scrollFrames: 0,
  scrollSlow: 0,
  scrollWorst: 0,
  sessionLoads: 0,
  sessionLoadMsLast: 0,
  sessionLoadMsMax: 0,
  since: Date.now(),
})

const load = (): PerfTotals => {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PerfTotals>
      if (parsed && typeof parsed.since === 'number') {
        return { ...empty(), ...parsed }
      }
    }
  } catch {
    // 损坏就重新计
  }
  return empty()
}

const state = load()
let started = false
let tracking = false
let lastScrollAt = 0
let prevFrame = 0
let saveTimer = 0

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    // 存不进不影响
  }
}

const scheduleSave = () => {
  if (saveTimer) {
    return
  }
  saveTimer = window.setTimeout(() => {
    saveTimer = 0
    save()
  }, 800)
}

const tick = () => {
  const now = performance.now()
  const delta = now - prevFrame
  prevFrame = now
  if (tracking) {
    state.scrollFrames += 1
    if (delta > 34) {
      state.scrollSlow += 1
    }
    if (delta > state.scrollWorst) {
      state.scrollWorst = Math.round(delta)
    }
  }
  if (now - lastScrollAt < 250 && tracking) {
    requestAnimationFrame(tick)
  } else {
    tracking = false
    scheduleSave()
  }
}

const onScroll = () => {
  lastScrollAt = performance.now()
  if (tracking) {
    return
  }
  tracking = true
  prevFrame = performance.now()
  requestAnimationFrame(tick)
}

export const initPerfMonitor = () => {
  if (started || typeof window === 'undefined') {
    return
  }
  started = true
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.longTasks += 1
        if (entry.duration > state.longTaskMax) {
          state.longTaskMax = Math.round(entry.duration)
        }
      }
      scheduleSave()
    })
    observer.observe({ entryTypes: ['longtask'] })
  } catch {
    // 旧内核没有 longtask，忽略
  }
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  window.addEventListener('pagehide', () => {
    save()
  })
}

/** 会话从点击到载入内存的耗时（含 IndexedDB 读取 + 归一化） */
export const recordSessionLoad = (ms: number) => {
  const value = Math.max(0, Math.round(ms))
  state.sessionLoads += 1
  state.sessionLoadMsLast = value
  if (value > state.sessionLoadMsMax) {
    state.sessionLoadMsMax = value
  }
  scheduleSave()
}

export const getPerfSnapshot = (): PerfTotals => ({ ...state })
