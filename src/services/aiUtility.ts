import { streamMessage } from './api/client.js'
import { sliceText } from './api/sanitize.js'
import { isOfficialEndpoint, useSettings } from './settings.js'
import type { CreateMessageRequest, MessageUsage } from './api/types.js'
import { recordUsage, type UsageKind } from './chat/usageLedger.js'

const kindOfPurpose = (purpose: UtilityPurpose): UsageKind => {
  switch (purpose) {
    case 'memory':
    case 'memory-deep':
    case 'memory-checkpoint':
    case 'memory-bootstrap':
      return 'memory'
    case 'continuity':
      return 'continuity'
    case 'profile':
      return 'profile'
    case 'import-analysis':
      return 'import'
    default:
      return 'other'
  }
}

export type UtilityPurpose =
  | 'memory'
  | 'memory-deep'
  | 'memory-checkpoint'
  | 'memory-bootstrap'
  | 'profile'
  | 'import-analysis'
  | 'continuity'

type UtilityPolicy = {
  timeoutMs: number
  maxInputChars: number
}

/** 非聊天 AI 调用的统一策略：固定 flash、关闭思考、不开工具、低审查、限制输入 */
/** 检查点/深度整理单段最长等待；放在这里让进度提示和实际超时一致。 */
export const MEMORY_COMPACT_TIMEOUT_SECONDS = 600

const POLICY: Record<UtilityPurpose, UtilityPolicy> = {
  memory: { timeoutMs: 120_000, maxInputChars: 30_000 },
  'memory-deep': { timeoutMs: MEMORY_COMPACT_TIMEOUT_SECONDS * 1000, maxInputChars: 120_000 },
  'memory-checkpoint': { timeoutMs: MEMORY_COMPACT_TIMEOUT_SECONDS * 1000, maxInputChars: 120_000 },
  'memory-bootstrap': { timeoutMs: 150_000, maxInputChars: 90_000 },
  profile: { timeoutMs: 120_000, maxInputChars: 26_000 },
  'import-analysis': { timeoutMs: 120_000, maxInputChars: 32_000 },
  continuity: { timeoutMs: 120_000, maxInputChars: 60_000 },
}

export class UtilityCallError extends Error {
  // 不用构造函数参数属性：node --experimental-strip-types 跑纯测试时不支持该语法
  readonly purpose: UtilityPurpose

  constructor(purpose: UtilityPurpose, message: string) {
    super(message)
    this.purpose = purpose
    this.name = 'UtilityCallError'
  }
}

/** 所有记忆/档案/迁移类调用都走这里，避免每个功能各写一套模型参数 */
export const runUtilityCall = async ({
  apiKey,
  purpose,
  system,
  user,
  signal,
  sessionId,
}: {
  apiKey: string
  purpose: UtilityPurpose
  system: string
  user: string
  signal?: AbortSignal
  /** 归属会话，仅用于费用明细统计，不进请求 */
  sessionId?: string
}): Promise<string> => {
  if (!apiKey) {
    throw new UtilityCallError(purpose, 'no-key')
  }
  const policy = POLICY[purpose]
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), policy.timeoutMs)
  const onAbort = () => controller.abort(signal?.reason)
  if (signal) {
    if (signal.aborted) {
      controller.abort(signal.reason)
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  }
  const { model, utilityModel } = useSettings.getState()
  const utilityTarget = utilityModel && utilityModel !== 'follow' ? utilityModel : model
  const body: CreateMessageRequest = {
    model: utilityTarget || 'deepseek-flash',
    system,
    messages: [{ role: 'user', content: sliceText(user, policy.maxInputChars) }],
    thinking: { type: 'disabled' },
    tools: [],
    ...(isOfficialEndpoint() ? { safety_check: { level: 'low' as const } } : {}),
  }
  let output = ''
  let usage: MessageUsage | undefined
  try {
    for await (const event of streamMessage(apiKey, body, controller.signal)) {
      if (event.type === 'message_start') {
        usage = event.message.usage ?? usage
      } else if (event.type === 'message_delta') {
        usage = event.usage ?? usage
      } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        output += event.delta.text
      }
    }
  } catch (error) {
    if (controller.signal.aborted) {
      throw new UtilityCallError(purpose, 'timeout')
    }
    throw new UtilityCallError(
      purpose,
      error instanceof Error ? error.message : String(error)
    )
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
    // 后台任务也计入费用明细：按用途归类，只存 token/费用，不存正文
    if (usage) {
      recordUsage({
        kind: kindOfPurpose(purpose),
        usage,
        model: body.model,
        sessionId,
      })
    }
  }
  return output
}
