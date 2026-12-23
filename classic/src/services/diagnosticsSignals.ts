/**
 * 诊断信号计数：把「渲染失败 / 更新检查 / 语音 / 启动耗时」这类只发生一次、
 * 不写日志的事件计数并持久化，导出诊断时汇总进去。
 *
 * 只存事件名、次数、长度、时间和短错误信息（截断 120 字），不存聊天正文或附件内容。
 */

const KEY = 'yejian:diag-signals'
const MAX_COUNTERS = 40

export type DiagnosticsSignals = {
  counts: Record<string, number>
  /** 每个信号最近一次的简短说明（通常是长度或错误类型，不含正文） */
  last: Record<string, string>
  /** 启动各阶段耗时（毫秒，performance.now 相对页面开始） */
  boot: Record<string, number>
  /** 最近一次版本检查 */
  update: { at?: number; result?: string; detail?: string }
}

const empty = (): DiagnosticsSignals => ({ counts: {}, last: {}, boot: {}, update: {} })

const read = (): DiagnosticsSignals => {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) {
      return empty()
    }
    const parsed = JSON.parse(raw) as Partial<DiagnosticsSignals>
    return {
      counts: parsed.counts && typeof parsed.counts === 'object' ? parsed.counts : {},
      last: parsed.last && typeof parsed.last === 'object' ? parsed.last : {},
      boot: parsed.boot && typeof parsed.boot === 'object' ? parsed.boot : {},
      update: parsed.update && typeof parsed.update === 'object' ? parsed.update : {},
    }
  } catch {
    return empty()
  }
}

const write = (signals: DiagnosticsSignals) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(signals))
  } catch {
    // 存储不可用时只保留内存中的计数
  }
}

const trimCounters = (counts: Record<string, number>) => {
  const entries = Object.entries(counts)
  if (entries.length <= MAX_COUNTERS) {
    return counts
  }
  return Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_COUNTERS))
}

/** 记一次事件；detail 只放长度/类型/状态这类元信息 */
export const bumpDiagnosticSignal = (name: string, detail?: string) => {
  const signals = read()
  signals.counts[name] = (signals.counts[name] ?? 0) + 1
  signals.counts = trimCounters(signals.counts)
  if (detail) {
    signals.last[name] = detail.slice(0, 120)
  }
  write(signals)
}

/** 每次启动先清掉旧阶段的计时，否则 perf.boot 会永远停在第一次安装时的读数 */
export const resetBootStages = () => {
  try {
    const signals = read()
    signals.boot = {}
    write(signals)
  } catch {
    // 写不进就算了
  }
}

/** 启动阶段打点：entry / mounted / paint / ready */
export const recordBootStage = (stage: string) => {
  if (typeof performance === 'undefined') {
    return
  }
  const signals = read()
  if (signals.boot[stage] !== undefined) {
    return
  }
  signals.boot[stage] = Math.round(performance.now())
  write(signals)
}

/** 版本检查结果：current / update / newer / error */
export const recordUpdateCheck = (result: string, detail?: string) => {
  const signals = read()
  signals.update = { at: Date.now(), result, detail: detail?.slice(0, 120) }
  write(signals)
}

export const getDiagnosticsSignals = (): DiagnosticsSignals => read()
