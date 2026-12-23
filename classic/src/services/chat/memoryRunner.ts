import { translate } from '../../i18n/index.js'
import { MEMORY_COMPACT_TIMEOUT_SECONDS } from '../aiUtility.js'
import { AUTO_MEMORY_TOKENS, getContextUsage } from './context.js'
import { recordDiagnostic } from '../diagnostics.js'
import { getActualInputTokens } from './actualTokens.js'
import type { Locale } from '../settings.js'
import { isNetworkFailure } from './checkpointPrompt.js'
import { consolidateSessionMemory, MemoryCompactError } from './memory.js'
import type { Session, SessionMemory } from './types.js'

export type MemoryRunnerHost = {
  isBlocked: (sessionId: string) => boolean
  getSession: (sessionId: string) => Session | undefined
  isStreaming: (sessionId: string) => boolean
  isCompacting: (sessionId: string) => boolean
  getSettings: () => { apiKey?: string | null; locale: Locale; autoMemory: boolean }
  setCompacting: (sessionId: string, value: boolean) => void
  setProgress: (sessionId: string, progress: { done: number; total: number } | undefined) => void
  setError: (sessionId: string, error: string | null) => void
  setNotice: (sessionId: string, rounds: number) => void
  writeMemory: (sessionId: string, memory: SessionMemory) => void
}

const memoryErrorText = (error: MemoryCompactError): string => {
  switch (error.code) {
    case 'no-key':
      return translate('memoryCompactNeedKey')
    case 'no-rounds':
      return translate('memoryCompactNoRounds')
    case 'no-content':
      return translate('memoryCompactNotEnough')
    case 'empty':
      return translate('memoryCompactEmpty')
    default:
      if (error.message.includes('timeout')) {
        return translate('memoryCompactTimeout', { seconds: MEMORY_COMPACT_TIMEOUT_SECONDS })
      }
      if (error.message.includes('checkpoint headings')) {
        return translate('memoryCompactFormatFailed')
      }
      if (error.message.includes('checkpoint too long')) {
        return translate('memoryCompactTooLong')
      }
      if (isNetworkFailure(error.message)) {
        return translate('memoryCompactNetwork')
      }
      return translate('memoryCompactFailed', { message: error.message })
  }
}

/**
 * 记忆整理编排：把“什么时候整理、进度、错误、冷却”从 store 里拆出来。
 * 只通过 host 读写会话，不直接依赖 Zustand store 实现。
 */
export const createMemoryRunner = (host: MemoryRunnerHost) => {
  const controllers = new Map<string, AbortController>()

  const consolidate = async (
    sessionId: string,
    mode: 'manual' | 'auto' = 'manual',
    options?: { duringStream?: boolean; keep?: number; minimum?: number; maxSegments?: number }
  ) => {
    if (host.isBlocked(sessionId)) {
      return false
    }
    const session = host.getSession(sessionId)
    if (
      !session ||
      (!options?.duringStream && host.isStreaming(sessionId)) ||
      host.isCompacting(sessionId)
    ) {
      return false
    }
    const { apiKey, locale, autoMemory } = host.getSettings()
    if (mode === 'auto' && !autoMemory) {
      return false
    }
    if (!apiKey) {
      if (mode === 'manual') {
        host.setError(sessionId, translate('memoryCompactNeedKey'))
      }
      return false
    }
    const controller = new AbortController()
    controllers.set(sessionId, controller)
    host.setCompacting(sessionId, true)
    host.setError(sessionId, null)
    host.setProgress(sessionId, undefined)
    try {
      const result = await consolidateSessionMemory({
        session,
        apiKey,
        locale,
        options: {
          ...options,
          signal: controller.signal,
          onProgress: (done, total) => host.setProgress(sessionId, { done, total }),
        },
      })
      if (!host.getSession(sessionId)) {
        return false
      }
      host.writeMemory(sessionId, result.memory)
      recordDiagnostic(
        'info',
        `memory-compact ok mode=${mode} session=${sessionId} checkpointChars=${
          result.memory.checkpoint?.summary?.trim().length ?? 0
        } foldedRounds=${result.memory.foldedRounds ?? 0} rounds=${result.rounds ?? 0}`
      )
      const pending = result.pendingRounds ?? 0
      if (mode === 'auto') {
        host.setNotice(sessionId, result.rounds)
      } else if (pending > 0) {
        host.setError(
          sessionId,
          translate('memoryCheckpointPending', { count: pending })
        )
      }
      return true
    } catch (error) {
      if (controller.signal.aborted) {
        host.setError(sessionId, null)
        return false
      }
      recordDiagnostic(
        'error',
        `memory-compact failed mode=${mode} session=${sessionId}: ${error instanceof Error ? error.message : String(error)}`
      )
      if (mode === 'auto') {
        host.setError(
          sessionId,
          error instanceof MemoryCompactError
            ? memoryErrorText(error)
            : translate('memoryCompactFailed', {
                message: error instanceof Error ? error.message : String(error),
              })
        )
        return false
      }
      host.setError(
        sessionId,
        error instanceof MemoryCompactError
          ? memoryErrorText(error)
          : translate('memoryCompactFailed', {
              message: error instanceof Error ? error.message : String(error),
            })
      )
      return false
    } finally {
      controllers.delete(sessionId)
      host.setCompacting(sessionId, false)
      host.setProgress(sessionId, undefined)
    }
  }

  /** 自动整理冷却：一次成功整理后至少等 5 分钟，避免连续触发多次整理。 */
  const autoStates = new Map<string, { at: number; rounds: number }>()
  const AUTO_COOLDOWN_MS = 5 * 60_000

  /**
   * 用户开着「自动整理上下文」时：上下文到 58% 后台整理一次（最多 12 段，保留最近 12 轮）。
   * 只延后正文请求之后触发，不做发送前强制整理；关掉开关就完全不整理。
   */
  const auto = async (sessionId: string) => {
    if (!host.getSettings().autoMemory) {
      return false
    }
    const session = host.getSession(sessionId)
    if (!session || host.isStreaming(sessionId) || host.isCompacting(sessionId)) {
      return false
    }
    const usage = getContextUsage(session)
    if (Math.max(usage.usedTokens, getActualInputTokens(sessionId) ?? 0) < AUTO_MEMORY_TOKENS) {
      return false
    }
    const previous = autoStates.get(sessionId)
    if (previous && Date.now() - previous.at < AUTO_COOLDOWN_MS) {
      return false
    }
    autoStates.set(sessionId, { at: Date.now(), rounds: usage.rounds })
    recordDiagnostic(
      'info',
      `memory-auto trigger session=${sessionId} tokens=${Math.max(usage.usedTokens, getActualInputTokens(sessionId) ?? 0)} rounds=${usage.rounds}`
    )
    const ok = await consolidate(sessionId, 'auto')
    recordDiagnostic('info', `memory-auto ${ok ? 'done' : 'skip'} session=${sessionId}`)
    return ok
  }

  return {
    consolidate,
    auto,
    cancel: (sessionId: string) => controllers.get(sessionId)?.abort(),
  }
}
