import type { ApiCard } from '../settings.js'

export type FetchModelsResult =
  | { ok: true; models: string[] }
  | { ok: false; reason: 'no-key' | 'auth' | 'not-found' | 'network' | 'empty' }

const parse = (data: unknown): string[] => {
  if (!data || typeof data !== 'object') {
    return []
  }
  const row = data as { data?: unknown; models?: unknown }
  const list = Array.isArray(row.data) ? row.data : Array.isArray(row.models) ? row.models : []
  return list.flatMap((item) => {
    if (typeof item === 'string') {
      return [item]
    }
    if (item && typeof item === 'object') {
      const id = (item as { id?: unknown }).id ?? (item as { name?: unknown }).name
      return typeof id === 'string' ? [id] : []
    }
    return []
  })
}

/** 按站点拉取模型列表；官方走 /models，中转先试 chatPath/models 再试常见路径 */
export const fetchCardModels = async (card: ApiCard): Promise<FetchModelsResult> => {
  if (!card.apiKey.trim()) {
    return { ok: false, reason: 'no-key' }
  }
  const origin = (card.origin || 'https://api.deepseek.com').replace(/\/+$/, '')
  const path = card.path.replace(/\/+$/, '')
  const candidates =
    card.provider === 'deepseek' && !card.origin
      ? ['/models']
      : [...new Set([`${path}/models`, '/v1/models', '/models'].filter(Boolean))]
  for (const suffix of candidates) {
    try {
      const response = await fetch(`${origin}${suffix}`, {
        headers: { Authorization: `Bearer ${card.apiKey.trim()}` },
      })
      if (response.status === 401 || response.status === 403) {
        return { ok: false, reason: 'auth' }
      }
      if (response.status === 404) {
        continue
      }
      if (!response.ok) {
        continue
      }
      const models = parse(await response.json())
      if (models.length === 0) {
        continue
      }
      return { ok: true, models: [...new Set(models)].sort() }
    } catch {
      return { ok: false, reason: 'network' }
    }
  }
  return { ok: false, reason: 'not-found' }
}
