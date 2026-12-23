import { ApiError, request, DEFAULT_API_ORIGIN, DEFAULT_API_PATH, type ApiEndpoint } from './client.js'
import { findPresetByEndpoint } from './providerPresets.js'

export type FetchModelsResult =
  | { ok: true; models: string[] }
  | { ok: false; reason: 'no-key' | 'auth' | 'not-found' | 'network' | 'empty' }

const parseModels = (data: unknown): string[] => {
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

/** 按一张供应商配置自己的地址/Key 拉取模型列表，不要求它是当前生效配置。 */
export const fetchCardModels = async (
  endpoint: ApiEndpoint & { apiKey: string },
  signal?: AbortSignal
): Promise<FetchModelsResult> => {
  const key = endpoint.apiKey.trim()
  if (!key) {
    return { ok: false, reason: 'no-key' }
  }
  const origin = (endpoint.origin.trim() || DEFAULT_API_ORIGIN).replace(/\/+$/, '')
  const path = (endpoint.path.trim() || DEFAULT_API_PATH).replace(/\/+$/, '')
  const preset = findPresetByEndpoint(endpoint.origin, endpoint.path)
  const candidates = [
    ...new Set(
      [
        preset?.modelsPath,
        `${path}/models`,
        '/v1/models',
        '/models',
      ].filter((suffix): suffix is string => Boolean(suffix))
    ),
  ]
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  const combined = signal
    ? AbortSignal.any
      ? AbortSignal.any([signal, controller.signal])
      : controller.signal
    : controller.signal
  try {
    for (const suffix of candidates) {
      let response: Response
      try {
        response = await request(`${origin}${suffix}`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${key}`,
            'x-api-key': key,
            'anthropic-version': '2023-06-01',
            Accept: 'application/json',
          },
          signal: combined,
        })
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.status === 401 || error.status === 403) {
            return { ok: false, reason: 'auth' }
          }
          // request() 会把 404/405 也抛成错误，继续试下一个常见路径
          if (error.status === 404 || error.status === 405) {
            continue
          }
          if (error.kind === 'network') {
            return { ok: false, reason: 'network' }
          }
          continue
        }
        return { ok: false, reason: 'network' }
      }
      const models = [...new Set(parseModels(await response.json().catch(() => null)))]
        .map((model) => model.trim())
        .filter(Boolean)
        .sort()
      if (models.length > 0) {
        return { ok: true, models }
      }
    }
    return { ok: false, reason: 'empty' }
  } finally {
    clearTimeout(timer)
  }
}
