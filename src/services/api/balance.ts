import type { ApiCard } from '../settings.js'

export type BalanceDisplay = { text: string }

const TRIM = (value: string) => value.trim().replace(/\/+$/, '')

const symbolOf = (currency: string, origin: string) => {
  if (currency.toUpperCase() === 'USD') {
    return '$'
  }
  if (currency.toUpperCase() === 'CNY') {
    return '¥'
  }
  return origin.includes('.com') && !origin.includes('.cn') ? '$' : '¥'
}

const numberText = (value: unknown): string | null => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value.toFixed(2)
  }
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) {
    return Number(value).toFixed(2)
  }
  return null
}

/** DeepSeek 官方（以及实现了 /user/balance 的兼容站点） */
const parseBalanceInfos = (data: unknown, origin: string): BalanceDisplay | null => {
  if (!data || typeof data !== 'object') {
    return null
  }
  const infos = (data as { balance_infos?: unknown }).balance_infos
  if (!Array.isArray(infos)) {
    return null
  }
  const rows = infos.filter(
    (item): item is { currency: string; total_balance: string } =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as { total_balance?: unknown }).total_balance === 'string'
  )
  const row = rows.find((item) => item.currency === 'CNY') ?? rows[0]
  if (!row) {
    return null
  }
  return { text: `${symbolOf(row.currency, origin)}${row.total_balance}` }
}

/** 硅基流动：GET /v1/user/info -> data.totalBalance */
const parseSiliconFlow = (data: unknown, origin: string): BalanceDisplay | null => {
  if (!data || typeof data !== 'object') {
    return null
  }
  const payload = (data as { data?: unknown }).data
  if (!payload || typeof payload !== 'object') {
    return null
  }
  const total = numberText((payload as { totalBalance?: unknown }).totalBalance)
  if (total === null) {
    return null
  }
  return { text: `${symbolOf(origin.includes('.cn') ? 'CNY' : 'USD', origin)}${total}` }
}

/** OpenRouter：GET /api/v1/credits -> total_credits - total_usage */
const parseOpenRouter = (data: unknown): BalanceDisplay | null => {
  if (!data || typeof data !== 'object') {
    return null
  }
  const payload = (data as { data?: unknown }).data
  if (!payload || typeof payload !== 'object') {
    return null
  }
  const credits = (payload as { total_credits?: unknown }).total_credits
  const usage = (payload as { total_usage?: unknown }).total_usage
  if (typeof credits !== 'number' || !Number.isFinite(credits)) {
    return null
  }
  const remaining = credits - (typeof usage === 'number' && Number.isFinite(usage) ? usage : 0)
  return { text: `$${remaining.toFixed(2)}` }
}

/** 通用兼容：balance / total_balance / totalBalance / data.balance 等 */
const parseGeneric = (data: unknown, origin: string): BalanceDisplay | null => {
  if (!data || typeof data !== 'object') {
    return null
  }
  const row = data as Record<string, unknown>
  const nested = row.data && typeof row.data === 'object' ? (row.data as Record<string, unknown>) : null
  const keys = ['total_balance', 'totalBalance', 'balance', 'credits', 'remaining']
  for (const key of keys) {
    const direct = numberText(row[key])
    if (direct !== null) {
      return { text: `${symbolOf(origin.includes('.cn') ? 'CNY' : 'USD', origin)}${direct}` }
    }
    if (nested) {
      const value = numberText(nested[key])
      if (value !== null) {
        return { text: `${symbolOf(origin.includes('.cn') ? 'CNY' : 'USD', origin)}${value}` }
      }
    }
  }
  return null
}

/**
 * 按“当前选中的站点”查余额：
 * - 有余额接口就返回展示文本；
 * - 不支持 / Key 无效 / 网络失败都抛错，界面据此隐藏余额。
 * 不改变聊天请求，只看余额。
 */
export const fetchBalance = async (
  card: ApiCard,
  signal?: AbortSignal
): Promise<BalanceDisplay> => {
  const apiKey = card.apiKey.trim()
  if (!apiKey) {
    throw new Error('balance-no-key')
  }
  const origin = TRIM(card.origin || 'https://api.deepseek.com')
  const path = card.path.trim() || '/v1'
  const requests: { url: string; parse: (data: unknown) => BalanceDisplay | null }[] = []

  if (card.provider === 'siliconflow') {
    requests.push({
      url: `${origin}/v1/user/info`,
      parse: (data) => parseSiliconFlow(data, origin),
    })
  } else if (card.provider === 'openrouter') {
    requests.push({
      url: 'https://openrouter.ai/api/v1/credits',
      parse: parseOpenRouter,
    })
  } else {
    // 官方 / 自定义：先试标准 /user/balance，再试带路径的版本
    requests.push({
      url: `${origin}/user/balance`,
      parse: (data) => parseBalanceInfos(data, origin) ?? parseGeneric(data, origin),
    })
    requests.push({
      url: `${origin}${path}/user/balance`,
      parse: (data) => parseBalanceInfos(data, origin) ?? parseGeneric(data, origin),
    })
  }

  for (const request of requests) {
    try {
      const response = await fetch(request.url, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        signal,
      })
      if (!response.ok) {
        continue
      }
      const data: unknown = await response.json()
      const parsed = request.parse(data)
      if (parsed) {
        return parsed
      }
    } catch {
      // 继续试下一个候选地址
    }
  }
  throw new Error('balance-unavailable')
}
