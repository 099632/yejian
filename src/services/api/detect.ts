import { apiBaseOf, type ApiEndpoint } from './client.js'
import type { ApiProtocol } from '../settings.js'

/**
 * 站点协议探测：只发一个空 JSON 的 POST，不产生计费（服务端在鉴权/校验阶段就会拒）。
 *   400/401/422 → 路由存在（只是参数/鉴权不对）
 *   404/405     → 路由不存在
 * 两条都探不到就返回 unknown，由调用方回落到用户选择。
 */
const probe = async (url: string, apiKey: string, signal?: AbortSignal): Promise<number | null> => {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: '{}',
      signal,
    })
    return response.status
  } catch {
    return null
  }
}

const exists = (status: number | null): boolean =>
  status === 400 || status === 401 || status === 403 || status === 422

const cache = new Map<string, ApiProtocol>()

export const detectProtocol = async (
  apiKey: string,
  endpoint?: ApiEndpoint,
  signal?: AbortSignal
): Promise<ApiProtocol | 'unknown'> => {
  const base = apiBaseOf(endpoint)
  const key = `${base}|${apiKey.slice(-6)}`
  const cached = cache.get(key)
  if (cached) {
    return cached
  }
  const messages = await probe(`${base}/messages`, apiKey, signal)
  if (exists(messages)) {
    cache.set(key, 'anthropic')
    return 'anthropic'
  }
  const chat = await probe(`${base}/chat/completions`, apiKey, signal)
  if (exists(chat)) {
    cache.set(key, 'openai')
    return 'openai'
  }
  return 'unknown'
}
