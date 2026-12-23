import type { MessageUsage } from '../api/types.js'
import type { AssistantMessage } from './types.js'

/** 官方价（人民币/百万 token，高峰全价），2026-11 官方定价页。 */
const RATES: Record<string, { input: number; output: number; cacheRead: number }> = {
  'deepseek-flash': { input: 2, output: 8, cacheRead: 0.04 },
  'deepseek-v4-pro': { input: 9, output: 27, cacheRead: 0.3 },
}
export type UsageStats = {
  input: number
  output: number
  total: number
  /** null 表示服务端没给缓存明细，UI 应隐藏而不是显示 0% */
  cacheHit: number | null
  /** null 表示"不算/不显示金额"：第三方模型没有官方价目 */
  cost: number | null
}

const PEAK_RANGES: [number, number][] = [
  [9 * 60, 12 * 60],
  [14 * 60, 18 * 60],
]

const isPeak = (timestamp: number) => {
  const date = new Date(timestamp + 8 * 3600_000)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) {
    return false
  }
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  return PEAK_RANGES.some(([start, end]) => minutes >= start && minutes < end)
}

/**
 * 按模型官方价估算一条用量的费用（人民币，按高峰/低谷折算）。
 * 只认识 RATES 里的官方模型；model 为空或第三方自定义模型返回 null，
 * 调用方不显示预估金额，避免把 GPT/Claude 等第三方模型按 DeepSeek 价乱算。
 */
export const estimateUsageCost = (
  model: string | null | undefined,
  usage: MessageUsage,
  at = Date.now()
): number | null => {
  const base = (model ?? '').split('@')[0]
  if (!base || !RATES[base]) {
    return null
  }
  const rate = RATES[base]
  const cny =
    (((usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0)) * rate.input +
      (usage.cache_read_input_tokens ?? 0) * rate.cacheRead +
      (usage.output_tokens ?? 0) * rate.output) /
    1e6
  return cny * (isPeak(at) ? 1 : 0.5)
}

export const getUsageStats = (message: AssistantMessage): UsageStats | null => {
  const usage = message.usage
  if (!usage) {
    return null
  }
  const input =
    (usage.input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0)
  const output = usage.output_tokens ?? 0
  const cost = estimateUsageCost(message.model, usage, message.createdAt)
  // 没有缓存明细时给 null：UI 隐藏该行，而不是报 0%
  const hasCacheDetail =
    typeof usage.cache_read_input_tokens === 'number' ||
    typeof usage.cache_creation_input_tokens === 'number'
  return {
    input,
    output,
    total: input + output,
    cacheHit:
      hasCacheDetail && input > 0
        ? Math.round(((usage.cache_read_input_tokens ?? 0) / input) * 100)
        : null,
    cost,
  }
}

export type UsageTotals = {
  input: number
  cacheRead: number
  cacheCreation: number
  output: number
  total: number
  cost: number
}

export const emptyUsageTotals = (): UsageTotals => ({
  input: 0,
  cacheRead: 0,
  cacheCreation: 0,
  output: 0,
  total: 0,
  cost: 0,
})

/** 汇总一条回复的用量；用于会话/全库预估账单。 */
export const addMessageUsage = (totals: UsageTotals, message: AssistantMessage): UsageTotals => {
  const usage = message.usage
  if (!usage) {
    return totals
  }
  const stats = getUsageStats(message)
  const input = usage.input_tokens ?? 0
  const cacheRead = usage.cache_read_input_tokens ?? 0
  const cacheCreation = usage.cache_creation_input_tokens ?? 0
  const output = usage.output_tokens ?? 0
  return {
    input: totals.input + input,
    cacheRead: totals.cacheRead + cacheRead,
    cacheCreation: totals.cacheCreation + cacheCreation,
    output: totals.output + output,
    total: totals.total + input + cacheRead + cacheCreation + output,
    cost: totals.cost + (stats?.cost ?? 0),
  }
}

export const fmtTokens = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n)

export const fmtCost = (n: number) =>
  n === 0 ? '0' : n < 0.0001 ? '<0.0001' : n < 1 ? n.toFixed(4) : n.toFixed(2)
