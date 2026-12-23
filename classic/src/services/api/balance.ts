import { apiOrigin, assertApiConnection } from './client.js'
import { useSettings } from '../settings.js'

export type BalanceInfo = {
  currency: string
  total_balance: string
  granted_balance: string
  topped_up_balance: string
}

export type BalanceResponse = {
  is_available: boolean
  balance_infos: BalanceInfo[]
}

/** GET /user/balance；只读，不产生模型费用 */
export const fetchBalance = async (apiKey: string, signal?: AbortSignal): Promise<BalanceResponse> => {
  assertApiConnection(useSettings.getState().apiConnectionRevision, apiKey)
  const response = await fetch(`${apiOrigin()}/user/balance`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw new Error(`balance ${response.status}`)
  }
  const data = (await response.json()) as Partial<BalanceResponse>
  if (!Array.isArray(data.balance_infos)) {
    throw new Error('balance invalid')
  }
  return {
    is_available: data.is_available === true,
    balance_infos: data.balance_infos.flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return []
      }
      const row = item as Record<string, unknown>
      return [
        {
          currency: typeof row.currency === 'string' ? row.currency : '',
          total_balance: typeof row.total_balance === 'string' ? row.total_balance : '0',
          granted_balance: typeof row.granted_balance === 'string' ? row.granted_balance : '0',
          topped_up_balance: typeof row.topped_up_balance === 'string' ? row.topped_up_balance : '0',
        },
      ]
    }),
  }
}

export const formatBalance = (info: BalanceInfo | undefined): string => {
  if (!info) {
    return '—'
  }
  const symbol = info.currency === 'CNY' ? '¥' : info.currency === 'USD' ? '$' : `${info.currency} `
  return `${symbol}${info.total_balance}`
}
