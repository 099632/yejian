import { create } from 'zustand'

/** 一次 API 调用的元数据。只记"调用本身"，不记 API Key，也不记对话内容。 */
export type ApiCallKind = 'chat' | 'probe' | 'files' | 'other'

export type ApiCall = {
  id: string
  /** 时间戳（毫秒） */
  at: number
  kind: ApiCallKind
  method: string
  /** 目标域名，如 api.example.com；用来区分官方 / 第三方 */
  host: string
  /** 只保留路径，查询串丢掉 */
  path: string
  /** 请求体里的 model 字段（有就记） */
  model?: string
  status?: number
  /** 耗时（毫秒） */
  ms: number
  ok: boolean
  /** 失败原因：HTTP 错误原文 / network / protocol / stream / interrupted / cancelled */
  error?: string
  /** 网关回传的请求 id，报障时给对方最有用的东西 */
  requestId?: string
}

const STORAGE_KEY = 'yejian:api-calls'
/** 只留最近 200 条：够分析，不会把 localStorage 撑爆 */
const MAX = 200
/** 累计调用数：列表被截断后仍能看到真实总量（诊断用） */
const TOTAL_KEY = 'yejian:api-calls-total'

export const totalApiCalls = (): number => {
  try {
    return Number(localStorage.getItem(TOTAL_KEY) ?? 0) || 0
  } catch {
    return 0
  }
}

const isApiCall = (value: unknown): value is ApiCall => {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const item = value as Partial<ApiCall>
  return typeof item.at === 'number' && typeof item.path === 'string' && typeof item.method === 'string'
}

const read = (): ApiCall[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter(isApiCall).slice(0, MAX) : []
  } catch {
    return []
  }
}

const persist = (entries: ApiCall[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  } catch {
    // 隐私模式 / 配额满：日志写不进去不影响聊天
  }
}

export const useApiCalls = create<{ entries: ApiCall[] }>(() => ({ entries: read() }))

let seq = 0

/**
 * 记一条调用日志。任何异常都吞掉——日志永远不能影响请求本身。
 * 注意：调用方只能传元数据，禁止把 Authorization 或消息正文塞进来。
 */
export const recordApiCall = (call: Omit<ApiCall, 'id' | 'at' | 'kind'> & { kind?: ApiCallKind }) => {
  try {
    const entry: ApiCall = {
      ...call,
      kind: call.kind ?? 'other',
      id: `${Date.now().toString(36)}-${(seq++).toString(36)}`,
      at: Date.now(),
    }
    const entries = [entry, ...useApiCalls.getState().entries].slice(0, MAX)
    useApiCalls.setState({ entries })
    persist(entries)
    localStorage.setItem(TOTAL_KEY, String(totalApiCalls() + 1))
  } catch {
    // 同上：记日志失败不影响业务
  }
}

export const clearApiCalls = () => {
  useApiCalls.setState({ entries: [] })
  persist([])
}

const pad = (value: number) => String(value).padStart(2, '0')

/** 界面上的短时间：11-16 21:03:12 */
export const formatTime = (at: number): string => {
  const time = new Date(at)
  return `${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}`
}

/** 一行一条，贴在工单里就能看懂 */
export const formatApiCall = (call: ApiCall): string => {
  const stamp = formatTime(call.at)
  const parts = [
    stamp,
    `${call.method} ${call.host}${call.path}`,
    call.model ? `model=${call.model}` : '',
    call.status ? String(call.status) : '—',
    `${call.ms}ms`,
    call.ok ? 'ok' : `失败：${call.error ?? '未知'}`,
    call.requestId ? `req=${call.requestId}` : '',
  ]
  return parts.filter(Boolean).join('  ')
}

export const formatApiCalls = (calls: ApiCall[]): string => calls.map(formatApiCall).join('\n')
