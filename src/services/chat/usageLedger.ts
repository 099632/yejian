import type { MessageUsage } from '../api/types.js'
import { estimateUsageCost } from './usage.js'

/** 调用用途：聊天回复、记忆整理、前情分析、角色卡生成、导入分析、其它 */
export type UsageKind = 'chat' | 'memory' | 'continuity' | 'profile' | 'import' | 'other'

export type UsageLedgerEntry = {
  id: string
  at: number
  kind: UsageKind
  sessionId?: string
  sessionTitle?: string
  model: string
  /** 未命中缓存输入 + 缓存写 + 缓存读 */
  input: number
  cacheRead: number
  output: number
  cost: number | null
}

const KEY = 'yejian:usage-ledger'
const MAX_ENTRIES = 400
/** 累计记录数：列表被截断后仍能看到真实总量（诊断用） */
const TOTAL_KEY = 'yejian:usage-ledger-total'

export const totalUsageCalls = (): number => {
  try {
    return Number(localStorage.getItem(TOTAL_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

const read = (): UsageLedgerEntry[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) {
      return []
    }
    return raw
      .filter((entry): entry is UsageLedgerEntry => Boolean(entry && typeof entry === 'object'))
      .filter(
        (entry) =>
          typeof entry.at === 'number' &&
          (typeof entry.cost === 'number' || entry.cost === null) &&
          typeof entry.input === 'number'
      )
  } catch {
    return []
  }
}

const write = (entries: UsageLedgerEntry[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)))
  } catch {
    // 本地存储不可用时只保留内存，不阻断聊天
  }
}

export const loadUsageLedger = (): UsageLedgerEntry[] => read().sort((a, b) => b.at - a.at)

/** 记一条用量（聊天与后台任务都走这里）；只存 token/费用元数据，不存任何正文 */
export const recordUsage = ({
  kind,
  usage,
  model,
  sessionId,
  sessionTitle,
  at = Date.now(),
}: {
  kind: UsageKind
  usage: MessageUsage
  model: string | null | undefined
  sessionId?: string
  sessionTitle?: string
  at?: number
}): UsageLedgerEntry => {
  const entry: UsageLedgerEntry = {
    id: `${at.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at,
    kind,
    sessionId,
    sessionTitle,
    model: model || 'unknown',
    input:
      (usage.input_tokens ?? 0) +
      (usage.cache_creation_input_tokens ?? 0) +
      (usage.cache_read_input_tokens ?? 0),
    cacheRead: usage.cache_read_input_tokens ?? 0,
    output: usage.output_tokens ?? 0,
    // 第三方模型没有官方价目：记 null，汇总时不参与金额
    cost: estimateUsageCost(model, usage, at),
  }
  const entries = read()
  entries.push(entry)
  write(entries)
  try {
    localStorage.setItem(TOTAL_KEY, String(totalUsageCalls() + 1))
  } catch {
    // 计数写不进也不影响主流程
  }
  return entry
}

export type UsageKindSummary = {
  kind: UsageKind
  count: number
  cost: number
  /** 没有官方价、未计入金额的调用数（第三方/自定义模型） */
  unknownCost: number
  input: number
  cacheRead: number
  output: number
}

export const summarizeUsage = (
  entries: UsageLedgerEntry[],
  options: { sessionId?: string; since?: number } = {}
): { total: UsageKindSummary; byKind: UsageKindSummary[]; entries: UsageLedgerEntry[] } => {
  const filtered = entries.filter(
    (entry) =>
      (!options.sessionId || entry.sessionId === options.sessionId) &&
      (!options.since || entry.at >= options.since)
  )
  const map = new Map<UsageKind, UsageKindSummary>()
  const total: UsageKindSummary = {
    kind: 'chat',
    count: 0,
    cost: 0,
    unknownCost: 0,
    input: 0,
    cacheRead: 0,
    output: 0,
  }
  for (const entry of filtered) {
    const current = map.get(entry.kind) ?? {
      kind: entry.kind,
      count: 0,
      cost: 0,
      unknownCost: 0,
      input: 0,
      cacheRead: 0,
      output: 0,
    }
    current.count += 1
    current.cost += entry.cost ?? 0
    current.unknownCost += entry.cost === null ? 1 : 0
    current.input += entry.input
    current.cacheRead += entry.cacheRead
    current.output += entry.output
    map.set(entry.kind, current)
    total.count += 1
    total.cost += entry.cost ?? 0
    total.unknownCost += entry.cost === null ? 1 : 0
    total.input += entry.input
    total.cacheRead += entry.cacheRead
    total.output += entry.output
  }
  return {
    total,
    byKind: [...map.values()].sort((a, b) => b.cost - a.cost),
    entries: filtered.sort((a, b) => b.at - a.at),
  }
}

export const clearUsageLedger = () => write([])
