import { create } from 'zustand'
import { logAction, recordDiagnostic } from '../diagnostics.js'
import { createId } from '../../utils/id.js'
import { throwIfAborted } from '../../utils/abort.js'
import { clearFingerprint } from './dataFingerprint.js'
import {
  clearNativeStore,
  listNativeSessions,
  nativeStoreAvailable,
  readNativeSession,
  syncNativeMirror,
} from './nativeStore.js'
import { cleanOoc, type OocCleanOptions, type OocCounts } from './oocClean.js'
import { ApiError, streamMessage } from '../api/client.js'
import { buildChatRequest } from './request.js'
import type { ChatModel } from '../api/types.js'
import {
  extractFileIds,
  getFileErrorCode,
  describeUpstreamRejection,
  isOversizeImageMessage,
  isRetryableApiError,
} from '../api/errors.js'
import {
  cancelUpload,
  clearUploadTasks,
  describeUploadError,
  forceReencodeImage,
  isSupportedImageBlob,
  isUploadFailure,
  shrinkOversizeImage,
  uploadAttachment,
  useUploads,
  blobToDataUrl,
} from '../attachments.js'
import { setActiveApiCard, setModel, useSettings } from '../settings.js'
import { loadCards, saveCards, type CharacterCard } from '../cards.js'
import {
  appendBranch,
  getVisibleMessages,
  normalizeSession,
  removeMessages,
  selectVersion,
} from './branches.js'
import { applyUserMacros, cleanReplyWithPlugins } from '../plugins/runtime.js'
import { sameSummary, sortSessions } from './sessionSummary.js'
import * as db from './db.js'
import {
  clearAllDrafts,
  clearDraft,
  clearSentDraft,
  getDraft,
  prepareDraftMessage,
} from './drafts.js'
import { createLatestReminder } from './latestReminder.js'
import { recordUsage } from './usageLedger.js'
import { buildSessionWorldbook, buildSessionWorldbookRoster } from './worldbookPrompt.js'
import { retrieveKnowledge } from '../knowledge/retrieve.js'
import { knowledgeScopeOfSession } from '../../core/knowledge/store.js'
import { buildSystemPromptSegments } from './systemPrompt.js'
import { assemblePrompt } from './prompt.js'
import { recordPromptFingerprint } from './promptFingerprint.js'
import { createMemoryRunner } from './memoryRunner.js'
import { usePromptDebug } from './promptDebug.js'
import { injectDepthNotes } from './promptInjection.js'
import { analyzeSessionContinuity } from './continuity.js'
import { generateCardFromSession } from './cardFromHistory.js'
import { contextWindowTokens, estimateTokens, getContextUsage } from './context.js'
import {
  effectiveReplyTarget,
  outputTokenBudget,
  replyContentChars,
  replyTargetRange,
} from './replyTarget.js'
import { shouldAutoContinue } from './autoContinue.js'
import { buildTailNote, formatClockTime } from './tailNotes.js'
import { runTwoStepSearch } from './twoStepSearch.js'
import {
  addManualNote,
  bootstrapSessionMemory,
  extractAddressPreference,
  clearSessionMemory,
  MAX_MEMORY_INSTRUCTION_CHARS,
  deleteMemoryNote,
  MemoryCompactError,
  editMemoryNote,
  normalizeMemory,
  setMemoryNoteKeys,
  setMemoryNotePinned,
  setMemoryNoteStatus,
} from './memory.js'
import { isDeepSeekProModel, usesInlineImages } from './modelSpec.js'
import { capInlineDocText, extractAttachmentText, MAX_INLINE_DOC_CHARS } from '../inlineDoc.js'
import { translate } from '../../i18n/index.js'
import {
  applyEvent,
  canContinueReply,
  getContextRounds,
  isEmptyDoneReply,
  settleReply,
  filesForRequest,
  selectRequestImageIds,
  toGroupRequestMessages,
  toRequestMessages,
  type InlineAttachmentData,
} from './reply.js'
import { recordRequestImageStats } from './requestStats.js'
import {
  toSessionSummary,
  type AssistantMessage,
  type FileAttachment,
  type Message,
  type Session,
  type SessionMemory,
  type MemoryNote,
  type SessionSummary,
  type UserMessage,
} from './types.js'

/** 默认模型：flash 同时支持深度思考与图片输入 */
const DEFAULT_MODEL: ChatModel = 'deepseek-flash'
/**
 * 所有生成请求统一携带的助手身份说明 + 当前角色/人设/长期记忆。
 * 传 session 时优先使用会话绑定的人设，并注入该会话整理出的记忆笔记。
 */
/** 保留最近打开的详情；当前会话、生成中及尚未成功保存的会话不淘汰。 */
const SESSION_CACHE_LIMIT = 5
/** 服务端判定 file_id 失效后，重新补传并重发的最多次数（不含首次请求） */
const FILE_RETRY_LIMIT = 2
/** 退避基数，第 n 次重试等待 2^n 倍；连续失败达到上限就放弃，把原始报错展示出来 */
const FILE_RETRY_BASE_DELAY = 1000

/** 允许自动补标题的请求；手动重命名后取消本轮标题写入，包含主动清空标题的情况。 */
const titleRequests = new Set<AbortController>()

type ChatState = {
  ready: boolean
  initError: boolean
  /** 历史导入或全部删除期间锁定交互，提交成功前仍展示原有记录。 */
  importingHistory: boolean
  /** 仅列表元数据，按 updatedAt 降序；流式消息更新不会改变此数组。 */
  sessions: SessionSummary[]
  sessionCache: Record<string, Session>
  sessionLoadErrors: Record<string, boolean>
  sessionSaveErrors: Record<string, boolean>
  /** null 表示新对话（欢迎页） */
  activeId: string | null
  /** 正在生成回复的会话 */
  streaming: Record<string, AbortController>
  /** 正在整理记忆的会话 */
  memoryCompacting: Record<string, boolean>
  /** 整理失败时给用户看的一句话；成功或重试后清空 */
  memoryErrors: Record<string, string | null>
  /** 分段整理进度；没有在整理时为空 */
  memoryProgress: Record<string, { done: number; total: number } | undefined>
  /** 自动整理完成的提示：本次折叠了几轮 */
  memoryNotices: Record<string, { rounds: number; at: number } | undefined>
  /** 启动时从全量会话数据重建列表索引成功，提示一次恢复了几条 */
  restoredSessions: number
  /** 启动时从原生镜像自动恢复的会话数（0 表示没有） */
  nativeRecoveredSessions: number
}

export const useChatStore = create<ChatState>(() => ({
  ready: false,
  initError: false,
  importingHistory: false,
  sessions: [],
  sessionCache: {},
  sessionLoadErrors: {},
  sessionSaveErrors: {},
  activeId: null,
  streaming: {},
  memoryCompacting: {},
  memoryErrors: {},
  memoryProgress: {},
  memoryNotices: {},
  restoredSessions: 0,
  nativeRecoveredSessions: 0,
}))

const { getState: get, setState: set } = useChatStore

export const getSession = (id: string) => {
  const cache = get().sessionCache
  return Object.hasOwn(cache, id) ? cache[id] : undefined
}

const getStreamController = (id: string) => {
  const streams = get().streaming
  return Object.hasOwn(streams, id) ? streams[id] : undefined
}

const sessionAccess = new Map<string, number>()
const unsavedSessions = new Set<string>()
/** 保存失败时保留原件，重试成功后才释放。 */
const pendingFiles = new Map<string, db.StoredFile[]>()
const deletingSessions = new Set<string>()

/** 当前会话的卡级正则；群聊取所有成员卡的规则。 */
const cardRegexRulesForSession = (session: Session | undefined) => {
  const ids = session?.groupCardIds?.length
    ? session.groupCardIds
    : [session?.cardId ?? useSettings.getState().roleplay.activeCardId]
  return ids.flatMap((id) =>
    id ? (loadCards().find((card) => card.id === id)?.regexScripts ?? []) : []
  )
}
const deletionTasks = new Set<Promise<boolean>>()
const streamFlushes = new Map<string, () => void>()
let accessSequence = 0
let historyEpoch = 0
let initTask: Promise<void> | undefined
const sessionLoads = new Map<string, { promise: Promise<void> }>()

const touchSession = (id: string) => sessionAccess.set(id, ++accessSequence)

const trimSessionCache = () => {
  const state = get()
  const ids = Object.keys(state.sessionCache)
  if (ids.length <= SESSION_CACHE_LIMIT) {
    return
  }
  const removable = ids
    .filter(
      (id) =>
        id !== state.activeId &&
        !Object.hasOwn(state.streaming, id) &&
        !unsavedSessions.has(id) &&
        !deletingSessions.has(id)
    )
    .sort((a, b) => (sessionAccess.get(a) ?? 0) - (sessionAccess.get(b) ?? 0))
  const evicted = new Set(removable.slice(0, ids.length - SESSION_CACHE_LIMIT))
  for (const id of evicted) {
    sessionAccess.delete(id)
  }
  if (evicted.size > 0) {
    set({
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !evicted.has(id))
      ),
    })
  }
}

const updateSession = (id: string, update: (session: Session) => Session) =>
  set((state) => {
    const previous = Object.hasOwn(state.sessionCache, id) ? state.sessionCache[id] : undefined
    if (!previous) {
      return state
    }
    const session = update(previous)
    if (session === previous) {
      return state
    }
    return {
      sessionCache: { ...state.sessionCache, [id]: session },
      sessions: sameSummary(previous, session)
        ? state.sessions
        : sortSessions(
            state.sessions.map((summary) =>
              summary.id === id ? toSessionSummary(session) : summary
            )
          ),
    }
  })

const updateReply = (sessionId: string, reply: AssistantMessage) =>
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.id === reply.id
        ? { ...reply, parentId: message.parentId, selectedChildId: message.selectedChildId }
        : message
    ),
  }))

const persist = (sessionId: string) => {
  const session = getSession(sessionId)
  if (session) {
    unsavedSessions.add(sessionId)
    if (deletingSessions.has(sessionId)) {
      return
    }
    const epoch = historyEpoch
    const files = pendingFiles.get(sessionId)
    void db
      .saveSession(session, files)
      .then(() => {
        if (epoch !== historyEpoch || !getSession(sessionId)) {
          return
        }
        if (pendingFiles.get(sessionId) === files) {
          pendingFiles.delete(sessionId)
        }
        if (getSession(sessionId) === session) {
          unsavedSessions.delete(sessionId)
          set((state) => ({
            sessionSaveErrors: Object.fromEntries(
              Object.entries(state.sessionSaveErrors).filter(([id]) => id !== sessionId)
            ),
          }))
          trimSessionCache()
        }
      })
      .catch((error: unknown) => {
        db.reportStorageError('save session')(error)
        if (epoch === historyEpoch && getSession(sessionId)) {
          set((state) => ({
            sessionSaveErrors: { ...state.sessionSaveErrors, [sessionId]: true },
          }))
        }
      })
  }
}

const memoryRunner = createMemoryRunner({
  isBlocked: (sessionId) => get().importingHistory || deletingSessions.has(sessionId),
  getSession,
  isStreaming: (sessionId) => Boolean(getStreamController(sessionId)),
  isCompacting: (sessionId) => get().memoryCompacting[sessionId] === true,
  getSettings: () => useSettings.getState(),
  setCompacting: (sessionId, value) =>
    set((state) => ({
      memoryCompacting: { ...state.memoryCompacting, [sessionId]: value },
    })),
  setProgress: (sessionId, progress) =>
    set((state) => ({
      memoryProgress: { ...state.memoryProgress, [sessionId]: progress },
    })),
  setError: (sessionId, error) =>
    set((state) => ({
      memoryErrors: { ...state.memoryErrors, [sessionId]: error },
    })),
  setNotice: (sessionId, rounds) =>
    set((state) => ({
      memoryNotices: {
        ...state.memoryNotices,
        [sessionId]: { rounds, at: Date.now() },
      },
    })),
  writeMemory: (sessionId, memory) => {
    updateSession(sessionId, (current) => ({ ...current, memory }))
    persist(sessionId)
  },
  backupSession: async (sessionId) => {
    const session = getSession(sessionId)
    if (!session || session.messages.length === 0) {
      return
    }
    await db.createSessionBackup(session)
    // 后悔药要立刻出现在历史列表：sider 读的是内存里的 summaries，顺手刷新
    const summaries = await db.loadSessionSummaries()
    set({ sessions: sortSessions(summaries) })
  },
})

export const retrySaveSessions = () => {
  if (!get().importingHistory) {
    unsavedSessions.forEach(persist)
  }
}

/** 离开前先合并尚未绘制的增量；隐藏期间浏览器可能暂停动画帧。 */
export const bindChatPersistence = () => {
  const save = () => {
    if (get().importingHistory) {
      return
    }
    for (const [id, flush] of streamFlushes) {
      flush()
      persist(id)
    }
    for (const id of unsavedSessions) {
      if (!streamFlushes.has(id)) {
        persist(id)
      }
    }
  }
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      save()
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', save)
  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', save)
  }
}

/** 按当前开关创建回复：深度思考对应 thinking，智能搜索控制 deepseek_web_search。 */
const createReply = (cardId?: string): AssistantMessage => {
  const { thinking, search } = useSettings.getState()
  return {
    id: createId(),
    role: 'assistant',
    createdAt: Date.now(),
    ...(cardId ? { cardId } : {}),
    model: useSettings.getState().model || DEFAULT_MODEL,
    thinking,
    search,
    prefix: true,
    status: 'pending',
    blocks: [],
  }
}

/** 仍在生成中的回复（页面关闭或导出时未结束）按「已停止」处理 */
const settleInterrupted = (session: Session): Session => {
  if (
    !session.messages.some(
      (m) => m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
    )
  ) {
    return session
  }
  return {
    ...session,
    messages: session.messages.map((m) =>
      m.role === 'assistant' && (m.status === 'pending' || m.status === 'streaming')
        ? settleReply(m, 'stopped', session.updatedAt)
        : m
    ),
  }
}

/** 启动时把原生镜像里「本机 IDB 没有」的会话补回来；返回恢复条数 */
const restoreNativeMirror = async (): Promise<number> => {
  if (!nativeStoreAvailable()) {
    return 0
  }
  const entries = listNativeSessions()
  if (entries.length === 0) {
    return 0
  }
  const existing = new Set(get().sessions.map((session) => session.id))
  const missing = entries.filter((entry) => !existing.has(entry.id))
  if (missing.length === 0) {
    return 0
  }
  let restored = 0
  await mergeHistory(async () => {
    for (const entry of missing) {
      // 本机 IDB 里已有记录但已进回收站：不要自动复活
      const local = await db.loadSession(entry.id).catch(() => undefined)
      if (local?.deletedAt) {
        continue
      }
      const session = readNativeSession(entry.id)
      if (!session) {
        continue
      }
      await db.addStagingSession(session)
      restored += 1
    }
  })
  return restored
}

export const initChat = (): Promise<void> => {
  if (get().ready) {
    return Promise.resolve()
  }
  if (initTask) {
    return initTask
  }
  const epoch = historyEpoch
  set({ initError: false })
  initTask = (async () => {
    try {
      let summaries = await db.loadSessionSummaries()
      let restored = 0
      if (summaries.length === 0) {
        // 列表索引丢失/损坏，但 sessions store 里可能还有记录：重建后再判断
        restored = await db.rebuildSessionSummaries().catch(() => 0)
        if (restored > 0) {
          summaries = await db.loadSessionSummaries()
          db.markHasChatData()
        }
      }
      if (epoch === historyEpoch) {
        set({
          ready: true,
          sessions: sortSessions(summaries),
          ...(restored > 0 ? { restoredSessions: restored } : {}),
        })
        const nativeRestored = await restoreNativeMirror().catch(() => 0)
        if (nativeRestored > 0) {
          set({ nativeRecoveredSessions: nativeRestored })
        } else if (
          nativeStoreAvailable() &&
          listNativeSessions().length === 0 &&
          summaries.length > 0
        ) {
          // 首次升级：把现有会话补写进原生镜像
          void (async () => {
            const sessions = await db.loadAllSessions()
            syncNativeMirror(sessions)
          })().catch(() => {})
        }
      }
    } catch (error) {
      if (epoch === historyEpoch) {
        set({ initError: true })
        db.reportStorageError('read local sessions')(error)
      }
    } finally {
      if (epoch === historyEpoch) {
        initTask = undefined
      }
    }
  })()
  return initTask
}

/** 「数据管理 → 恢复本地对话」：用 sessions store 重建列表索引，返回恢复条数。 */
export const repairSessionList = async (): Promise<number> => {
  const restored = await db.rebuildSessionSummaries()
  const summaries = await db.loadSessionSummaries()
  if (restored > 0) {
    db.markHasChatData()
  }
  set({ ready: true, initError: false, sessions: sortSessions(summaries) })
  return restored
}

/** 同一会话合并并发读取；切换只改变 activeId，旧请求不会把界面切回去。 */
const ensureSessionLoaded = (id: string): Promise<void> => {
  if (getSession(id)) {
    return Promise.resolve()
  }
  const pending = sessionLoads.get(id)
  if (pending) {
    return pending.promise
  }
  const epoch = historyEpoch
  set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: false } }))
  const load = { promise: Promise.resolve() }
  sessionLoads.set(id, load)
  load.promise = (async () => {
    try {
      const stored = await db.loadSession(id)
      if (epoch !== historyEpoch || sessionLoads.get(id) !== load) {
        return
      }
      const summary = get().sessions.find((session) => session.id === id)
      if (!summary) {
        return
      }
      if (!stored) {
        throw new Error(`Session ${id} is missing from local storage`)
      }
      const settled = settleInterrupted(normalizeSession(stored))
      // 读取期间可能已在列表重命名，保留最新元数据，不能让旧读取覆盖它。
      const session = sameSummary(settled, summary) ? settled : { ...settled, ...summary }
      touchSession(id)
      // 导入时没带原件的附件不可能再上传：清掉可能残留的上传任务，避免旧的红点/上传失败。
      clearUploadTasks(
        session.messages.flatMap((message) =>
          message.role === 'user'
            ? message.files.filter((file) => file.localState).map((file) => file.id)
            : []
        )
      )
      set((state) => ({ sessionCache: { ...state.sessionCache, [id]: session } }))
      if (session !== stored) {
        persist(id)
      }
      trimSessionCache()
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        recordDiagnostic(
          'error',
          `session-load failed id=${id}: ${error instanceof Error ? `${error.name}: ${error.message}` : String(error)}`,
          error instanceof Error ? error.stack : undefined
        )
        db.reportStorageError('read session')(error)
      }
    } finally {
      if (sessionLoads.get(id) === load) {
        sessionLoads.delete(id)
      }
    }
  })()
  return load.promise
}

/** 等所有回复的收尾（落盘）完成 */
const waitForIdle = (sessionId?: string) =>
  new Promise<void>((resolve) => {
    const isIdle = (state: ChatState) =>
      sessionId === undefined
        ? Object.keys(state.streaming).length === 0
        : !Object.hasOwn(state.streaming, sessionId)
    if (isIdle(get())) {
      resolve()
      return
    }
    const unsubscribe = useChatStore.subscribe((state) => {
      if (isIdle(state)) {
        unsubscribe()
        resolve()
      }
    })
  })

/**
 * 替换历史对话：先写入暂存，成功后原子替换旧记录；写入为空即删除全部会话与附件。
 * 期间停止生成并禁止修改会话；失败时清除暂存，保留原有记录。
 */
export const replaceHistory = async (write: () => Promise<void>): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History replacement is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    // 已开始的单条删除先同步到内存，避免本次替换失败后列表残留已被删除的记录。
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    await db.clearStaging()
    let summaries: SessionSummary[]
    try {
      await write()
      summaries = await db.commitStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history replacement'))
      throw error
    }
    if (summaries.length > 0) {
      db.markHasChatData()
    } else {
      db.clearHasChatData()
      clearFingerprint()
    }
    if (summaries.length === 0) {
      clearNativeStore()
    } else {
      void (async () => {
        const sessions = await db.loadAllSessions()
        syncNativeMirror(sessions)
      })().catch(() => {})
    }
    sessionAccess.clear()
    unsavedSessions.clear()
    pendingFiles.clear()
    clearAllDrafts()
    set({
      ready: true,
      initError: false,
      sessions: sortSessions(summaries),
      sessionCache: {},
      sessionLoadErrors: {},
      sessionSaveErrors: {},
      activeId: null,
    })
    return summaries.length
  } finally {
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId, ready } = get()
    // 替换失败时恢复被取消的详情读取，原有记录继续可用。
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    } else if (!ready) {
      void initChat()
    }
  }
}

/**
 * 选择性导入：保留本机现有会话，把暂存里选中的会话追加进来；同 id 跳过。
 * 与 replaceHistory 一样先中止流、等待删除任务，失败时正式数据不变。
 */
export const mergeHistory = async (
  write: () => Promise<void>,
  options?: { replaceExisting?: boolean }
): Promise<number> => {
  if (get().importingHistory) {
    throw new Error('History import is already in progress')
  }
  set({ importingHistory: true })
  try {
    for (const controller of Object.values(get().streaming)) {
      controller.abort()
    }
    await Promise.all(deletionTasks)
    historyEpoch += 1
    initTask = undefined
    sessionLoads.clear()
    await waitForIdle()
    await db.clearStaging()
    let summaries: SessionSummary[]
    let replacedIds: string[]
    try {
      await write()
      ;({ summaries, replacedIds } = await db.mergeStaging(options))
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history merge'))
      throw error
    }
    db.markHasChatData()
    set((state) => {
      // 合并模式会让已有会话的摘要变化：按 id 覆盖，而不是把同一个会话追加两遍。
      const byId = new Map(state.sessions.map((summary) => [summary.id, summary]))
      for (const summary of summaries) {
        byId.set(summary.id, summary)
      }
      // 被合并替换的会话详情可能还留在缓存里，丢掉让界面重新读回合并后的内容。
      const replaced = new Set(replacedIds)
      const sessionCache = Object.fromEntries(
        Object.entries(state.sessionCache).filter(([id]) => !replaced.has(id))
      )
      return {
        ready: true,
        initError: false,
        sessions: sortSessions([...byId.values()]),
        sessionCache,
        sessionSaveErrors: {},
      }
    })
    if (summaries.length > 0) {
      void (async () => {
        const sessions = await db.loadAllSessions()
        syncNativeMirror(sessions)
      })().catch(() => {})
    }
    return summaries.length
  } finally {
    set({ importingHistory: false })
    retrySaveSessions()
    const { activeId } = get()
    if (activeId !== null) {
      void ensureSessionLoaded(activeId)
    }
  }
}

/** 调整群聊成员主动发言概率。 */
export const setGroupTalkativeness = (sessionId: string, cardId: string, value: number) => {
  if (get().importingHistory || getStreamController(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session?.groupCardIds?.includes(cardId)) {
    return
  }
  updateSession(sessionId, (current) => ({
    ...current,
    groupTalkativeness: {
      ...(current.groupTalkativeness ?? {}),
      [cardId]: Math.max(0, Math.min(100, Math.round(value))),
    },
  }))
  persist(sessionId)
}

/** 群聊静音开关；不能把所有成员都静音，否则没人能回复。 */
export const toggleGroupMute = (sessionId: string, cardId: string) => {
  if (get().importingHistory) {
    return
  }
  const session = getSession(sessionId)
  if (!session?.groupCardIds || getStreamController(sessionId)) {
    return
  }
  const muted = session.groupMuted ?? []
  const next = muted.includes(cardId) ? muted.filter((id) => id !== cardId) : [...muted, cardId]
  if (next.length >= session.groupCardIds.length) {
    return
  }
  updateSession(sessionId, (current) => ({ ...current, groupMuted: next }))
  persist(sessionId)
}

/** 保存当前会话的作者注；空字符串会清空。 */
export const setAuthorNotePlacement = (
  sessionId: string,
  position: 'system' | 'chat',
  depth: number
) => {
  const safeDepth = Number.isFinite(depth) ? Math.max(0, Math.min(20, Math.round(depth))) : 4
  updateSession(sessionId, (session) => ({
    ...session,
    authorNotePosition: position,
    authorNoteDepth: position === 'chat' ? safeDepth : session.authorNoteDepth,
  }))
  persist(sessionId)
}

export const setWorldbookPlacement = (
  sessionId: string,
  position: 'system' | 'chat',
  depth: number
) => {
  const safeDepth = Number.isFinite(depth) ? Math.max(0, Math.min(20, Math.round(depth))) : 4
  updateSession(sessionId, (session) => ({
    ...session,
    worldbookPosition: position,
    worldbookDepth: position === 'chat' ? safeDepth : session.worldbookDepth,
  }))
  persist(sessionId)
}

/** 设置本场对话的回复最少字数；undefined 表示跟随全局篇幅 */
/** 清洗本场对话里的出戏内容（本地规则，不调用模型）；返回清扫结果 */
export const cleanSessionOocNow = (
  sessionId: string,
  options?: OocCleanOptions
): { counts: OocCounts; cleaned: number } | null => {
  if (get().importingHistory || getStreamController(sessionId)) {
    return null
  }
  const session = getSession(sessionId)
  if (!session) {
    return null
  }
  const result = cleanOoc(session, options)
  if (result.cleaned > 0) {
    updateSession(sessionId, () => result.session)
    persist(sessionId)
  }
  return { counts: result.counts, cleaned: result.cleaned }
}

/** 本场对话选择站点 + 模型；同时切换全局当前卡/模型，兼容现有请求层 */
export const setSessionModelSelection = (sessionId: string, cardId: string, model: string) => {
  if (get().importingHistory) {
    return
  }
  updateSession(sessionId, (session) => ({ ...session, apiCardId: cardId, model }))
  persist(sessionId)
  setActiveApiCard(cardId)
  setModel(model)
}

export const setSessionReplyMinChars = (sessionId: string, value: number | undefined) => {
  if (get().importingHistory) {
    return
  }
  updateSession(sessionId, (session) => ({ ...session, replyMinChars: value }))
  persist(sessionId)
}

export const setAuthorNote = (sessionId: string, text: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => ({
    ...session,
    authorNote: text.trim() ? text : undefined,
  }))
  persist(sessionId)
}

export const setSessionWorldbookBooks = (sessionId: string, bookIds: string[]) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => ({
    ...session,
    worldbookBookIds: [...new Set(bookIds)],
  }))
  persist(sessionId)
}

/** 离开当前会话回到欢迎页/模式库（不删除会话） */
export const leaveSession = () => {
  set({ activeId: null })
  trimSessionCache()
}

/**
 * 立刻创建一个带模式的空会话并进入：漫游/执笔用。
 * 绑定世界存档/写作项目后，sendMessage 会由 modeChat 接管后端。
 */
/** 从已有文本创建一条普通对戏会话：模式转换、外部导入的通用入口。 */
export const createChatSessionFromSeed = ({
  title,
  messages,
}: {
  title: string
  messages: Array<{ role: 'user' | 'assistant'; content: string; createdAt?: number }>
}): string => {
  const now = Date.now()
  const session: Session = {
    id: createId(),
    mode: 'chat',
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
    rootMessageId: null,
  }
  let parentId: string | null = null
  for (const [index, seed] of messages.entries()) {
    const id = createId()
    const createdAt = seed.createdAt ?? now + index
    if (seed.role === 'user') {
      session.messages.push({
        id,
        role: 'user',
        content: seed.content,
        files: [],
        createdAt,
        ...(parentId ? { parentId } : { parentId: null }),
      })
    } else {
      session.messages.push({
        id,
        role: 'assistant',
        createdAt,
        model: DEFAULT_MODEL,
        prefix: true,
        status: 'done',
        stopReason: 'end_turn',
        blocks: [{ type: 'text', text: seed.content }],
        ...(parentId ? { parentId } : { parentId: null }),
      })
    }
    const previous = session.messages.at(-2)
    if (previous) {
      previous.selectedChildId = id
    }
    parentId = id
  }
  session.rootMessageId = session.messages[0]?.id ?? null
  touchSession(session.id)
  set((state) => ({
    sessions: sortSessions([toSessionSummary(session), ...state.sessions]),
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  persist(session.id)
  return session.id
}

export const startBoundSession = (
  mode: 'world' | 'write',
  binding: {
    worldSaveId?: string
    writeProjectId?: string
    title?: string
    /** IF 线来源会话：只做展示/追溯，不影响运行 */
    forkedFrom?: string
    forkedFromTitle?: string
    /** 分叉点：漫游 `turn:3`、执笔 `chapter:2`，给 IF 树显示 */
    forkPoint?: string
  } = {}
): string => {
  const now = Date.now()
  const session: Session = {
    id: createId(),
    mode,
    title: binding.title ?? '',
    createdAt: now,
    updatedAt: now,
    messages: [],
    rootMessageId: null,
    ...(binding.worldSaveId ? { worldSaveId: binding.worldSaveId } : {}),
    ...(binding.writeProjectId ? { writeProjectId: binding.writeProjectId } : {}),
    ...(binding.forkedFrom ? { forkedFrom: binding.forkedFrom } : {}),
    ...(binding.forkedFromTitle ? { forkedFromTitle: binding.forkedFromTitle } : {}),
    ...(binding.forkPoint ? { forkPoint: binding.forkPoint } : {}),
  }
  touchSession(session.id)
  set((state) => ({
    sessions: [toSessionSummary(session), ...state.sessions],
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  return session.id
}

export const newChat = () => {
  logAction('chat-new')
  if (!get().importingHistory) {
    set({ activeId: null })
    trimSessionCache()
  }
}

/** 从角色卡创建群聊会话；2–3 张卡共享同一段历史 */
export const newGroupChat = (cardIds: string[], reactions = true) => {
  if (get().importingHistory) {
    return
  }
  const cards = loadCards().filter((card) => cardIds.includes(card.id))
  if (cards.length < 2) {
    return
  }
  logAction(
    'chat-new-group',
    `cards=${cards.length} members=${cards.map((card) => `${card.id}:${card.name}`).join(',')}`
  )
  const now = Date.now()
  const session: Session = {
    id: createId(),
    mode: 'chat',
    title: `群聊 · ${cards.map((card) => card.name).join('、')}`,
    createdAt: now,
    updatedAt: now,
    messages: [],
    rootMessageId: null,
    groupCardIds: cards.slice(0, 3).map((card) => card.id),
    groupReactions: reactions,
    groupMuted: [],
    groupTalkativeness: Object.fromEntries(cards.slice(0, 3).map((card) => [card.id, 100])),
  }
  set((state) => ({
    sessions: [toSessionSummary(session), ...state.sessions],
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  persist(session.id)
}

export const selectSession = (id: string) => {
  if (!get().importingHistory && get().sessions.some((session) => session.id === id)) {
    touchSession(id)
    set({ activeId: id })
    void ensureSessionLoaded(id).then(() => {
      const session = getSession(id)
      if (session?.apiCardId) {
        setActiveApiCard(session.apiCardId)
      }
      if (session?.model) {
        const settings = useSettings.getState()
        const card = settings.apiCards.find(
          (item) => item.id === (session.apiCardId ?? settings.activeCardId)
        )
        // 卡片里已取消勾选的旧模型，切回会话时回退到该卡第一个可用模型
        setModel(
          card && card.models.length > 0 && !card.models.includes(session.model)
            ? card.models[0]
            : session.model
        )
      }
    })
    trimSessionCache()
  }
}

/** 从当前分支的某条消息复制出一个独立 IF 会话；原会话不变。 */
export const forkSession = async (
  sessionId: string,
  messageId?: string
): Promise<string | null> => {
  if (get().importingHistory || getStreamController(sessionId)) {
    return null
  }
  const source = getSession(sessionId) ?? (await db.loadSession(sessionId))
  if (!source) {
    return null
  }
  const path = getVisibleMessages(source)
  const index = messageId ? path.findIndex((message) => message.id === messageId) : path.length - 1
  if (index < 0) {
    return null
  }
  const chosen = path.slice(0, index + 1)
  const ids = new Map(chosen.map((message) => [message.id, createId()]))
  const now = Date.now()
  const messages = chosen.map((message, i): Message => {
    const id = ids.get(message.id) ?? createId()
    const parentId = i > 0 ? (ids.get(chosen[i - 1].id) ?? null) : null
    const nextId = i + 1 < chosen.length ? ids.get(chosen[i + 1].id) : undefined
    return {
      ...message,
      id,
      parentId,
      selectedChildId: nextId,
    }
  })
  // IF 与源会话共享附件原件：删除会话有 fileIds 引用计数，最后一份删除时才清理；
  // 不再复制图片，避免 1GB 会话 fork 时双倍占存储。
  const memory = source.memory
    ? (() => {
        const foldedIds = source.memory.foldedIds.flatMap((id) => {
          const next = ids.get(id)
          return next ? [next] : []
        })
        // 有来源轮次的自动笔记：只保留来源全部在分叉点之前的，避免把“未来”带进 IF。
        const notes = source.memory.notes.flatMap((note) => {
          if (note.source === 'manual' || note.pinned || !note.roundIds?.length) {
            return [note]
          }
          const mapped = note.roundIds.flatMap((id) => {
            const next = ids.get(id)
            return next ? [next] : []
          })
          return mapped.length === note.roundIds.length ? [{ ...note, roundIds: mapped }] : []
        })
        let checkpoint = source.memory.checkpoint
        // 检查点覆盖到了分叉点之后：说明摘要里有“未来”剧情，直接丢掉检查点和折叠，
        // 让原文重新进入上下文；否则只重映射 throughMessageId。
        const checkpointInsideChosen =
          checkpoint !== undefined &&
          chosen.some((message) => message.id === checkpoint?.throughMessageId) &&
          source.memory.foldedIds.every((id) => ids.has(id))
        if (checkpoint && !checkpointInsideChosen) {
          checkpoint = undefined
          return {
            ...source.memory,
            notes,
            checkpoint: undefined,
            foldedIds: [],
            foldedRounds: 0,
            updatedAt: now,
          }
        }
        if (checkpoint) {
          checkpoint = {
            ...checkpoint,
            throughMessageId: ids.get(checkpoint.throughMessageId) ?? checkpoint.throughMessageId,
          }
        }
        return {
          ...source.memory,
          notes,
          checkpoint,
          foldedIds,
          foldedRounds: foldedIds.length,
          updatedAt: now,
        }
      })()
    : undefined
  // 标题编号取已有 (N)/(N) 的最大值 +1：删过 IF 线后重新 fork 不会撞号。
  const forkTitle = (() => {
    const base = `IF · ${source.title || '未命名对话'}`
    const siblings = get().sessions.filter((item) => item.forkedFrom === source.id)
    let max = 0
    for (const sibling of siblings) {
      const match = /[（(](\d+)[）)]\s*$/.exec(sibling.title)
      const number = match ? Number(match[1]) : 1
      if (Number.isFinite(number)) {
        max = Math.max(max, number)
      }
    }
    return max === 0 ? base : `${base} (${max + 1})`
  })()
  const session: Session = {
    ...source,
    id: createId(),
    title: forkTitle,
    createdAt: now,
    updatedAt: now,
    messages,
    rootMessageId: messages[0]?.id ?? null,
    memory,
    pinned: false,
    pinnedAt: undefined,
    forkedFrom: source.id,
    forkedFromTitle: source.title,
    forkPoint: ids.get(chosen[index]?.id ?? ''),
  }
  await db.saveSession(session)
  set((state) => ({
    sessions: sortSessions([toSessionSummary(session), ...state.sessions]),
    sessionCache: { ...state.sessionCache, [session.id]: session },
    activeId: session.id,
  }))
  touchSession(session.id)
  return session.id
}

/** 撤销刚创建的 IF：删除新会话并回到源会话；只用于创建后的短暂撤销入口。 */
export const undoForkSession = async (newId: string, sourceId: string): Promise<boolean> => {
  const removed = await removeSession(newId)
  if (removed) {
    selectSession(sourceId)
  }
  return removed
}

export const renameSession = (id: string, title: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const controller = getStreamController(id)
  if (controller) {
    titleRequests.delete(controller)
  }
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, title }))
    persist(id)
  } else {
    set((state) => ({
      sessions: state.sessions.map((session) =>
        session.id === id ? { ...session, title } : session
      ),
    }))
    void db.renameSession(id, title).catch(db.reportStorageError('rename session'))
  }
}

/** 置顶/取消置顶会话；未加载的会话直接更新摘要和 IndexedDB。 */
export const togglePinSession = (id: string) => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return
  }
  const summary = get().sessions.find((session) => session.id === id)
  if (!summary) {
    return
  }
  const pinned = !summary.pinned
  const pinnedAt = pinned ? Date.now() : undefined
  if (getSession(id)) {
    updateSession(id, (session) => ({ ...session, pinned, pinnedAt }))
    persist(id)
  } else {
    set((state) => ({
      sessions: sortSessions(
        state.sessions.map((session) =>
          session.id === id ? { ...session, pinned, pinnedAt } : session
        )
      ),
    }))
    void db.setSessionPinned(id, pinned, pinnedAt).catch(db.reportStorageError('pin session'))
  }
}

/** 回收站列表（按删除时间倒序） */
export const loadTrash = () => db.loadTrashedSessions()

/** 从回收站恢复，并刷新会话列表 */
export const restoreSessionFromTrash = async (id: string): Promise<boolean> => {
  try {
    await db.restoreTrashedSession(id)
    const summaries = await db.loadSessionSummaries()
    set({ sessions: sortSessions(summaries), ready: true, initError: false })
    return true
  } catch (error) {
    db.reportStorageError('restore trashed session')(error)
    return false
  }
}

/** 彻底删除回收站里的会话（附件按引用清理） */
export const purgeSessionFromTrash = async (id: string): Promise<boolean> => {
  try {
    await db.deleteSession(id)
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    return true
  } catch (error) {
    db.reportStorageError('purge trashed session')(error)
    return false
  }
}

/** 删除全部历史：改为把会话移进回收站，保留可恢复性 */
export const trashAllSessions = async (): Promise<number> => {
  if (get().importingHistory) {
    return 0
  }
  for (const controller of Object.values(get().streaming)) {
    controller.abort()
  }
  await waitForIdle()
  const sessions = await db.loadAllSessions()
  for (const session of sessions) {
    await db.trashSession(session.id)
  }
  set({
    sessions: [],
    sessionCache: {},
    activeId: null,
    sessionLoadErrors: {},
    sessionSaveErrors: {},
  })
  db.clearHasChatData()
  clearFingerprint()
  return sessions.length
}

/**
 * 删除会话；本地原件仅在没有其他会话引用时清理。远端文件不删：导入、编辑、重新生成都会复用同一个附件，
 * 同一服务端文件可能被多个会话引用，不维护引用计数。
 */
export const removeSession = (id: string): Promise<boolean> => {
  const task = removeSessionData(id).finally(() => deletionTasks.delete(task))
  deletionTasks.add(task)
  return task
}

const removeSessionData = async (id: string): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(id)) {
    return false
  }
  const epoch = historyEpoch
  deletingSessions.add(id)
  try {
    getStreamController(id)?.abort()
    // 等本会话的流收尾，避免删除之后又被收尾保存写回来。
    await waitForIdle(id)
    if (epoch !== historyEpoch) {
      return false
    }
    await db.trashSession(id)
    if (epoch !== historyEpoch) {
      return true
    }
    sessionLoads.delete(id)
    sessionAccess.delete(id)
    unsavedSessions.delete(id)
    pendingFiles.delete(id)
    clearDraft(id)
    set((state) => ({
      sessions: state.sessions.filter((session) => session.id !== id),
      sessionCache: Object.fromEntries(
        Object.entries(state.sessionCache).filter(([key]) => key !== id)
      ),
      sessionLoadErrors: Object.fromEntries(
        Object.entries(state.sessionLoadErrors).filter(([key]) => key !== id)
      ),
      sessionSaveErrors: Object.fromEntries(
        Object.entries(state.sessionSaveErrors).filter(([key]) => key !== id)
      ),
      activeId: state.activeId === id ? null : state.activeId,
    }))
    if (get().sessions.length === 0) {
      db.clearHasChatData()
      clearFingerprint()
    }
    return true
  } catch (error) {
    db.reportStorageError('delete session')(error)
    return false
  } finally {
    deletingSessions.delete(id)
    // 删除失败时保留会话，并保存停止生成后的最新状态。
    if (getSession(id)) {
      if (get().importingHistory) {
        unsavedSessions.add(id)
      } else {
        persist(id)
      }
    }
  }
}

export const stopReply = (sessionId: string) => getStreamController(sessionId)?.abort()

/**
 * 提交指定会话的最新草稿；null 表示新建会话。
 * 同步接收成功才清空草稿，附件原件由会话接管；保存失败仍通过保存入口重试。
 */
/** 群聊：按成员顺序逐个生成，后一个能看到前一个的回复 */
const runGroupReplies = async (
  sessionId: string,
  question: UserMessage,
  cards: Array<{ id: string }>,
  named: boolean
) => {
  for (const card of cards) {
    const session = getSession(sessionId)
    if (!session) {
      return
    }
    const path = getVisibleMessages(session)
    const reply = createReply((card as { id: string }).id)
    updateSession(sessionId, (current) => ({
      ...appendBranch(current, path.at(-1)?.id ?? null, [reply]),
      updatedAt: Date.now(),
    }))
    persist(sessionId)
    await streamReply(sessionId, reply, { history: path, question, group: true })
  }
  const session = getSession(sessionId)
  if (!named || !session?.groupReactions) {
    return
  }
  const targetIds = new Set(cards.map((card) => card.id))
  for (const cardId of session.groupCardIds ?? []) {
    if (targetIds.has(cardId) || session.groupMuted?.includes(cardId)) {
      continue
    }
    const card = loadCards().find((item) => item.id === cardId)
    const current = getSession(sessionId)
    if (!card || !current) {
      continue
    }
    const path = getVisibleMessages(current)
    const reply = createReply(card.id)
    updateSession(sessionId, (state) => ({
      ...appendBranch(state, path.at(-1)?.id ?? null, [reply]),
      updatedAt: Date.now(),
    }))
    persist(sessionId)
    await streamReply(sessionId, reply, { history: path, question, group: true, reaction: true })
  }
}

export const sendMessage = (targetSessionId: string | null) => {
  logAction(
    'chat-send',
    `session=${targetSessionId ?? 'none'} group=${
      (targetSessionId ? (getSession(targetSessionId)?.groupCardIds?.length ?? 0) : 0) > 1
    } persona=${useSettings.getState().roleplay.activePersonaId ?? 'none'}`
  )
  if (get().importingHistory || !get().ready) {
    return false
  }
  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const { text, files } = prepared
  const targetSession = targetSessionId ? getSession(targetSessionId) : undefined
  const outgoingText = applyUserMacros(targetSession, text, cardRegexRulesForSession(targetSession))
  const now = Date.now()
  let sessionId = targetSessionId
  if (
    sessionId !== null &&
    (deletingSessions.has(sessionId) || getStreamController(sessionId) || !getSession(sessionId))
  ) {
    return false
  }
  if (sessionId === null) {
    const activeCard = loadCards().find(
      (card) => card.id === useSettings.getState().roleplay.activeCardId
    )
    const session: Session = {
      id: createId(),
      mode: useSettings.getState().devModes ? useSettings.getState().defaultMode : 'chat',
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: [],
      rootMessageId: null,
      // 沿用「新对话」里在外面选好的世界书；没选过就默认全部生效（undefined）。
      // 之前这里写的是 `?? []`，等于新会话一本都不绑：导入的整本世界书永远不注入。
      // `[]` 只保留给用户显式「不使用世界书」。
      worldbookBookIds: useSettings.getState().newChatWorldbookBookIds ?? undefined,
      // 全局默认选了「不用角色卡」时显式记成 null：这个会话按全局的 noCardMode 走，而不是回头找全局卡
      ...(useSettings.getState().roleplay.activeCardId === null
        ? { cardId: null, noCardMode: useSettings.getState().roleplay.noCardMode }
        : {}),
      // 新会话继承这张卡确认过的插件；之后仍可在笺外单独覆盖
      pluginBindings: activeCard?.pluginBindings,
    }
    sessionId = session.id
    touchSession(session.id)
    set((state) => ({
      sessions: [toSessionSummary(session), ...state.sessions],
      sessionCache: { ...state.sessionCache, [session.id]: session },
      activeId: session.id,
    }))
  }
  const current = getSession(sessionId)
  if (!current) {
    return false
  }
  // 按本场记住的站点/模型发送；未设置则沿用当前全局选择
  if (current.apiCardId) {
    setActiveApiCard(current.apiCardId)
  }
  {
    const settings = useSettings.getState()
    const card = settings.apiCards.find(
      (item) => item.id === (current.apiCardId ?? settings.activeCardId)
    )
    const remembered = current.model
    const sendModel =
      card && card.models.length > 0 && (!remembered || !card.models.includes(remembered))
        ? card.models[0]
        : remembered
    if (sendModel) {
      setModel(sendModel)
      if (sendModel !== remembered) {
        updateSession(sessionId, (session) => ({ ...session, model: sendModel }))
        persist(sessionId)
      }
    }
  }
  const history = getVisibleMessages(current)
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: outgoingText,
    files: files.map(({ id, serverId, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      name,
      size,
      isImage,
      mimeType,
    })),
    createdAt: now,
  }
  const groupMode = (current.groupCardIds?.length ?? 0) > 1
  const groupCards = (current.groupCardIds ?? [])
    .filter((id) => !current.groupMuted?.includes(id))
    .map((id) => loadCards().find((card) => card.id === id))
    .filter((card): card is NonNullable<typeof card> => Boolean(card))
  if (groupMode) {
    const named = groupCards.filter(
      (card) => outgoingText.includes(card.name) || outgoingText.includes(`@${card.name}`)
    )
    let targets = named
    if (targets.length === 0) {
      const talk = current.groupTalkativeness ?? {}
      const speaking = groupCards.filter((card) => Math.random() * 100 < (talk[card.id] ?? 100))
      targets =
        speaking.length > 0
          ? speaking
          : [
              groupCards.reduce((best, card) =>
                (talk[card.id] ?? 100) > (talk[best.id] ?? 100) ? card : best
              ),
            ]
    }
    if (targets.length === 0) {
      return false
    }
    updateSession(sessionId, (session) => ({
      ...appendBranch(session, history.at(-1)?.id ?? null, [question]),
      updatedAt: now,
    }))
    if (files.length > 0) {
      pendingFiles.set(sessionId, [
        ...(pendingFiles.get(sessionId) ?? []),
        ...files.map(({ id, blob }) => ({ id, blob })),
      ])
    }
    persist(sessionId)
    clearSentDraft(targetSessionId)
    void runGroupReplies(sessionId, question, targets, named.length > 0)
    return true
  }
  const reply = createReply()
  updateSession(sessionId, (session) => ({
    ...appendBranch(session, history.at(-1)?.id ?? null, [question, reply]),
    updatedAt: now,
  }))
  if (files.length > 0) {
    pendingFiles.set(sessionId, [
      ...(pendingFiles.get(sessionId) ?? []),
      ...files.map(({ id, blob }) => ({ id, blob })),
    ])
  }
  persist(sessionId)
  const address = extractAddressPreference(outgoingText)
  if (address) {
    addMemoryNote(sessionId, `用户希望被称呼为「${address}」`)
  }
  // 新一轮开始后，上一轮的自动整理提示不再占据横幅。
  set((state) => ({
    memoryNotices: { ...state.memoryNotices, [sessionId]: undefined },
  }))
  clearSentDraft(targetSessionId)
  void streamReply(sessionId, reply, { history, question })
  return true
}

/** 重新生成当前路径上的回答：在原问题下新增版本，不覆盖旧回答和后续对话。 */
export const regenerateReply = (sessionId: string, messageId?: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index =
    messageId === undefined ? path.length - 1 : path.findIndex((m) => m.id === messageId)
  const question = path[index - 1]
  if (question?.role !== 'user' || path[index]?.role !== 'assistant') {
    return
  }
  const group = isGroupSession(session)
  const history = group ? path.slice(0, index) : path.slice(0, index - 1)
  const reply = createReply(path[index]?.role === 'assistant' ? path[index].cardId : undefined)
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history, question, group })
}

/** 编辑提问后新增同父版本，保留原文件；旧问题的所有回答与后续对话仍可切回。 */
export const editMessage = (sessionId: string, messageId: string, content: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return false
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const previous = path[index]
  const text = content.trim()
  if (previous?.role !== 'user' || (!text && previous.files.length === 0)) {
    return false
  }
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: previous.files,
    createdAt: Date.now(),
  }
  const reply = createReply()
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, path[index - 1]?.id ?? null, [question, reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  const group = isGroupSession(session)
  void streamReply(sessionId, reply, {
    history: group ? [...path.slice(0, index), question] : path.slice(0, index),
    question,
    group,
  })
  return true
}

/** 从已发送的用户消息里移除图片附件，保留文字与文档；不重新生成，下一条请求不再带这些图。 */
export const removeMessageImages = (sessionId: string, messageId: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  const message = session?.messages.find((item) => item.id === messageId)
  if (!message || message.role !== 'user') {
    return false
  }
  const files = message.files.filter((file) => !file.isImage)
  if (files.length === message.files.length) {
    return false
  }
  updateSession(sessionId, (current) => ({
    ...current,
    messages: current.messages.map((item) =>
      item.id === messageId && item.role === 'user' ? { ...item, files } : item
    ),
  }))
  persist(sessionId)
  return true
}

/** 从已发送的用户消息里移除某个附件（导入时没带原件的附件只能移除，无法补传）。 */
export const removeMessageFile = (
  sessionId: string,
  messageId: string,
  fileId: string
): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  const message = session?.messages.find((item) => item.id === messageId)
  if (!message || message.role !== 'user' || !message.files.some((file) => file.id === fileId)) {
    return false
  }
  updateSession(sessionId, (current) => ({
    ...current,
    messages: current.messages.map((item) =>
      item.id === messageId && item.role === 'user'
        ? { ...item, files: item.files.filter((file) => file.id !== fileId) }
        : item
    ),
  }))
  persist(sessionId)
  return true
}

/** 原地编辑 AI 回复：只改文本块，不重新请求；思考/搜索块保留。 */
export const editReplyText = (sessionId: string, messageId: string, text: string): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId) || getStreamController(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  const message = session?.messages.find((item) => item.id === messageId)
  if (!message || message.role !== 'assistant') {
    return false
  }
  const content = text.trim()
  if (!content) {
    return false
  }
  let placed = false
  const blocks: AssistantMessage['blocks'] = []
  for (const block of message.blocks) {
    if (block.type !== 'text') {
      blocks.push(block)
      continue
    }
    if (!placed) {
      placed = true
      blocks.push({ ...block, text: content, citations: block.citations })
    }
  }
  if (!placed) {
    blocks.push({ type: 'text', text: content, citations: [] })
  }
  updateSession(sessionId, (current) => ({
    ...current,
    messages: current.messages.map((item) =>
      item.id === messageId ? { ...item, blocks, editedAt: Date.now() } : item
    ),
  }))
  persist(sessionId)
  return true
}

/** 删除消息：subtree=这条及之后全部；only=只删这条；round=删这一问一答（保留后续） */
export type DeleteMessageMode = 'subtree' | 'only' | 'round'

export const deleteMessage = (
  sessionId: string,
  messageId: string,
  mode: DeleteMessageMode = 'subtree'
): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId) || getStreamController(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  const target = session?.messages.find((item) => item.id === messageId)
  if (!session || !target) {
    return false
  }
  const parentId = target.parentId ?? null
  const parent = parentId ? session.messages.find((item) => item.id === parentId) : undefined
  const children = session.messages.filter((item) => item.parentId === target.id)
  const selected = target.selectedChildId
    ? children.find((child) => child.id === target.selectedChildId)
    : children[children.length - 1]
  const removed = new Set<string>([target.id])
  const reparent: Array<{ from: string; to: string | null }> = []
  let merged: AssistantMessage | null = null

  const collectSubtree = (id: string) => {
    for (const message of session.messages) {
      if (message.parentId === id && !removed.has(message.id)) {
        removed.add(message.id)
        collectSubtree(message.id)
      }
    }
  }

  if (mode === 'subtree') {
    collectSubtree(target.id)
  } else if (mode === 'only') {
    if (
      target.role === 'user' &&
      selected &&
      selected.role === 'assistant' &&
      parent?.role === 'assistant'
    ) {
      // 保留回复：合并进上一条 assistant，继续参与上下文
      removed.add(selected.id)
      merged = {
        ...parent,
        blocks: [...parent.blocks, ...selected.blocks],
        editedAt: Date.now(),
      }
      reparent.push({ from: selected.id, to: parent.id })
    } else {
      reparent.push({ from: target.id, to: parentId })
    }
  } else if (mode === 'round') {
    if (target.role === 'user') {
      if (selected) {
        removed.add(selected.id)
        reparent.push({ from: selected.id, to: parentId })
      }
      for (const child of children) {
        if (selected && child.id === selected.id) {
          continue
        }
        removed.add(child.id)
        collectSubtree(child.id)
      }
    } else {
      reparent.push({ from: target.id, to: parentId })
    }
  }

  let messages: Message[] = session.messages.filter((message) => !removed.has(message.id))
  if (merged) {
    const value = merged
    messages = messages.map((message) => (message.id === value.id ? value : message))
  }
  for (const { from, to } of reparent) {
    messages = messages.map((message) =>
      message.parentId === from ? { ...message, parentId: to } : message
    )
  }
  const ids = new Set(messages.map((message) => message.id))
  const byParent = new Map<string | null, Message[]>()
  for (const message of messages) {
    const pid = message.parentId && ids.has(message.parentId) ? message.parentId : null
    const list = byParent.get(pid) ?? []
    list.push(message)
    byParent.set(pid, list)
  }
  messages = messages.map((message) => {
    const pid = message.parentId && ids.has(message.parentId) ? message.parentId : null
    const siblings = byParent.get(message.id) ?? []
    const selectedChild =
      message.selectedChildId && siblings.some((item) => item.id === message.selectedChildId)
        ? message.selectedChildId
        : siblings[siblings.length - 1]?.id
    return {
      ...message,
      parentId: pid,
      ...(selectedChild ? { selectedChildId: selectedChild } : { selectedChildId: undefined }),
    }
  })
  const rootMessageId = messages.find((message) => !message.parentId)?.id ?? null
  const memory = session.memory
    ? (() => {
        const foldedIds = session.memory.foldedIds.filter((id) => !removed.has(id))
        const checkpoint =
          session.memory.checkpoint &&
          (removed.has(session.memory.checkpoint.throughMessageId) ||
            session.memory.foldedIds.some((id) => removed.has(id)))
            ? undefined
            : session.memory.checkpoint
        return {
          ...session.memory,
          notes: session.memory.notes.filter(
            (note) => !note.roundIds?.some((id) => removed.has(id))
          ),
          checkpoint,
          foldedIds: checkpoint ? foldedIds : [],
          foldedRounds: checkpoint ? foldedIds.length : 0,
          updatedAt: Date.now(),
        }
      })()
    : undefined
  messageDeleteUndo.set(sessionId, session)
  updateSession(sessionId, (current) => ({
    ...current,
    messages,
    rootMessageId,
    memory,
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  return true
}

/** 只改用户消息原文、不重新生成；用于修正错字/标点。 */
export const editUserTextInPlace = (
  sessionId: string,
  messageId: string,
  content: string
): boolean => {
  if (get().importingHistory || deletingSessions.has(sessionId) || getStreamController(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  const message = session?.messages.find((item) => item.id === messageId)
  if (!message || message.role !== 'user') {
    return false
  }
  const text = content.trim()
  if (!text && message.files.length === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({
    ...current,
    messages: current.messages.map((item) =>
      item.id === messageId ? { ...item, content: text } : item
    ),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  return true
}

/** 批量删除消息（只删选中的，保留其后的对话） */
export const deleteMessages = (sessionId: string, ids: string[]) => {
  if (get().importingHistory || deletingSessions.has(sessionId) || getStreamController(sessionId)) {
    return false
  }
  if (ids.length === 0) {
    return false
  }
  logAction('chat-batch-delete', `count=${ids.length}`)
  updateSession(sessionId, (session) => removeMessages(session, new Set(ids)))
  persist(sessionId)
  return true
}

export const selectMessageVersion = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  if (getStreamController(sessionId)) {
    return
  }
  updateSession(sessionId, (session) => selectVersion(session, messageId))
  persist(sessionId)
}

/** 继续最后一条未完成的回答：保留原消息与开关，仅将新流的内容追加到原块之后。 */
export const continueReply = (sessionId: string, messageId: string, force = false) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const question = path.at(-2)
  const previous = path.at(-1)
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.id !== messageId ||
    (!force && !canContinueReply(previous))
  ) {
    return
  }
  const { thinking, search } = useSettings.getState()
  const reply: AssistantMessage = {
    ...previous,
    // 未记录请求配置的回复，续写时使用默认模型和当前开关。
    model: previous.model ?? DEFAULT_MODEL,
    thinking: previous.thinking ?? thinking,
    search: previous.search ?? search,
    status: 'pending',
    stopReason: undefined,
    stopDetails: undefined,
    error: undefined,
  }
  updateReply(sessionId, reply)
  updateSession(sessionId, (s) => ({ ...s, updatedAt: Date.now() }))
  persist(sessionId)
  const group = isGroupSession(session)
  void streamReply(sessionId, reply, {
    history: group ? path.slice(0, -1) : path.slice(0, -2),
    question,
    prefix: previous,
    group,
  })
}

/** 附件补传失败后重试：保留原回答位置，重新补传并请求 */
export const retryUpload = (sessionId: string, messageId: string) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return
  }
  const session = getSession(sessionId)
  if (!session || getStreamController(sessionId)) {
    return
  }
  const path = getVisibleMessages(session)
  const index = path.findIndex((message) => message.id === messageId)
  const question = path[index - 1]
  const previous = path[index]
  if (
    question?.role !== 'user' ||
    previous?.role !== 'assistant' ||
    previous.error?.kind !== 'upload'
  ) {
    return
  }
  const reply: AssistantMessage = { ...previous, status: 'pending', error: undefined }
  updateReply(sessionId, reply)
  persist(sessionId)
  const group = isGroupSession(session)
  void streamReply(sessionId, reply, {
    history: group ? path.slice(0, index) : path.slice(0, index - 1),
    question,
    group,
  })
}

/** 群聊：历史里已经包含当前用户发言，和单聊的“history 不含本轮提问”不同 */
const isGroupSession = (session: Session | undefined): boolean =>
  (session?.groupCardIds?.length ?? 0) > 1

type Request = {
  history: Message[]
  question: UserMessage
  prefix?: AssistantMessage
  group?: boolean
  reaction?: boolean
}

/** 把补传得到的 serverId 写回会话里所有引用同一附件的消息（编辑、重新生成会共用附件） */
const saveServerIds = (sessionId: string, serverIds: Map<string, string>) => {
  if (serverIds.size === 0) {
    return
  }
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.role === 'user' && message.files.some((file) => serverIds.has(file.id))
        ? {
            ...message,
            files: message.files.map((file) =>
              serverIds.has(file.id) ? { ...file, serverId: serverIds.get(file.id) ?? null } : file
            ),
          }
        : message
    ),
  }))
  persist(sessionId)
}

/**
 * 附件的服务端 id：已有直接用；正在上传的等待同一任务；否则读取本地原件补传。
 * 本地也没有原件（导入的文档附件只有元数据）时返回 null，该附件只展示、不进入请求。
 */
const ensureServerId = async (apiKey: string, file: FileAttachment): Promise<string | null> => {
  if (file.serverId) {
    if (!file.isImage) {
      return file.serverId
    }
    // 历史图片可能来自旧版本/其他客户端，服务端只认 JPEG/PNG/GIF/WebP。
    // 有本地原件时嗅探真实格式，不支持就转码重传并替换旧 file_id。
    const blob = await db.loadFile(file.id)
    if (!blob || (await isSupportedImageBlob(blob))) {
      return file.serverId
    }
    return uploadAttachment(apiKey, file.id, blob, file.name, true)
  }
  const task = useUploads.getState().tasks[file.id]
  if (task?.status === 'done') {
    return task.serverId
  }
  const blob = await db.loadFile(file.id)
  if (!blob) {
    return null
  }
  return uploadAttachment(apiKey, file.id, blob, file.name, file.isImage)
}

/** 用会话里的最新消息替换请求快照：重传前会重置附件的 serverId，快照必须跟着更新 */
const refreshRequest = (sessionId: string, request: Request): Request => {
  const session = getSession(sessionId)
  if (!session) {
    return request
  }
  const byId = new Map(session.messages.map((message) => [message.id, message]))
  const pick = <T extends Message>(message: T): T =>
    (byId.get(message.id) as T | undefined) ?? message
  return {
    history: request.history.map(pick),
    question: pick(request.question),
    prefix: request.prefix,
  }
}

/**
 * 发送前补齐附件的 serverId。
 * - 本轮提问的附件并行补齐，任一失败则整体失败，已成功的照常写回，重试时复用成功结果；
 * - 历史轮次（仅进入上下文的）中没有 serverId 的附件，多为导入的图片：从最新的消息往前逐张补传，
 *   失败静默跳过，该附件不进入本次请求，下次发送时再试。
 */
const prepareFiles = async (
  sessionId: string,
  request: Request,
  signal: AbortSignal,
  imageIds: ReadonlySet<string>
) => {
  const epoch = historyEpoch
  // 服务端判定 file_id 失效时会清掉会话里的 serverId，先用最新消息替换请求快照，
  // 否则快照里仍是旧 id，补传会直接复用它。
  request = refreshRequest(sessionId, request)
  const apiKey = useSettings.getState().apiKey ?? ''
  // 第三方/OpenAI 兼容站点：图片走内联 base64，不经过 Files API，这里全部跳过
  const inlineImages = inlineImagesForSession(sessionId)
  const serverIds = new Map<string, string>()
  // 停止生成立即生效；上传本身不取消（输入框与其他消息可能共用同一任务），完成后照常写回 serverId
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  const uploads = Promise.allSettled(
    filesForRequest(request.question.files, imageIds).map(async (file) => {
      if (inlineImages && file.isImage) {
        return
      }
      const serverId = await ensureServerId(apiKey, file)
      if (serverId) {
        serverIds.set(file.id, serverId)
      }
    })
  )
  void uploads.then(() => {
    if (epoch === historyEpoch) {
      saveServerIds(sessionId, serverIds)
    }
  })
  const results = await Promise.race([uploads, aborted])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }

  const pending = new Map<string, FileAttachment>()
  for (const [user] of getContextRounds(request.history).toReversed()) {
    for (const file of filesForRequest(user.files, imageIds)) {
      if (inlineImages && file.isImage) {
        continue
      }
      if (!file.serverId && !serverIds.has(file.id) && !pending.has(file.id)) {
        pending.set(file.id, file)
      }
    }
  }
  for (const file of pending.values()) {
    // 注意：不能用 signal.throwIfAborted()——Chrome 100 以下没有这个方法，
    // 抛出的 TypeError 会被当成「上传失败」，导入过附件的对话就再也发不出消息。
    throwIfAborted(signal)
    try {
      const serverId = await Promise.race([ensureServerId(apiKey, file), aborted])
      if (serverId) {
        serverIds.set(file.id, serverId)
        saveServerIds(sessionId, new Map([[file.id, serverId]]))
      }
    } catch {
      throwIfAborted(signal)
    }
  }

  // 用补齐后的会话重新取历史与提问，保证请求里都是 serverId
  const session = getSession(sessionId)
  const resolve = <T extends Message>(message: T): T =>
    (session?.messages.find((m) => m.id === message.id) as T | undefined) ?? message
  return {
    history: request.history.map(resolve),
    question: resolve(request.question),
    prefix: request.prefix,
  }
}

/** 会话实际使用的 API 站点卡（跟随会话绑定，否则全局） */
const cardOfSession = (sessionId: string) => {
  const settings = useSettings.getState()
  const session = getSession(sessionId)
  const cardId = session?.apiCardId ?? settings.activeCardId
  return settings.apiCards.find((card) => card.id === cardId)
}

/** 该会话的图片是否走内联 base64（第三方/OpenAI 兼容站点，没有 Files API） */
const inlineImagesForSession = (sessionId: string): boolean => {
  const card = cardOfSession(sessionId)
  return usesInlineImages(
    card?.protocol ?? 'anthropic',
    card?.provider ?? 'deepseek',
    Boolean(card?.origin)
  )
}

/**
 * 内联附件数据：本轮请求范围内的附件（草稿原件 / IndexedDB 原件）——
 * 图片读成 base64，文档（TXT/MD/CSV/JSON/Word 等）解析成文字；PDF 解析不了则跳过。
 * 读不到原件（导入时未随包）的跳过，沿用旧行为（file_id 或省略）。
 */
/** 内联图片缓存：按附件 id 记住缩过的版本，避免每轮发送都重新解码大图 */
const inlineShrunkCache = new Map<string, Blob>()

const inlineImageBlob = async (id: string, blob: Blob, name: string): Promise<Blob> => {
  const cached = inlineShrunkCache.get(id)
  if (cached) {
    return cached
  }
  const shrunk = await shrinkOversizeImage(blob, name)
  if (inlineShrunkCache.size >= 24) {
    inlineShrunkCache.delete(inlineShrunkCache.keys().next().value as string)
  }
  inlineShrunkCache.set(id, shrunk)
  return shrunk
}

const buildInlineAttachmentData = async (
  sessionId: string,
  history: Message[],
  question: UserMessage,
  imageIds: ReadonlySet<string>
): Promise<InlineAttachmentData> => {
  const wanted = new Map<string, { isImage: boolean; name: string }>()
  const collect = (files: FileAttachment[]) => {
    for (const file of filesForRequest(files, imageIds)) {
      if (!wanted.has(file.id)) {
        wanted.set(file.id, { isImage: file.isImage, name: file.name })
      }
    }
  }
  for (const message of history) {
    if (message.role === 'user') {
      collect(message.files)
    }
  }
  collect(question.files)
  if (wanted.size === 0) {
    return new Map()
  }
  const draftBlobs = new Map(
    getDraft(sessionId).attachments.map((attachment) => [attachment.id, attachment.file])
  )
  const data = new Map<
    string,
    | { kind: 'image'; mediaType: string; data: string }
    | { kind: 'text'; name: string; text: string }
  >()
  for (const [id, meta] of wanted) {
    try {
      const blob = draftBlobs.get(id) ?? (await db.loadFile(id))
      if (!blob) {
        continue
      }
      if (meta.isImage) {
        // 第三方网关同样按 8192px 卡尺寸：内联前先缩一次（超限才动），结果缓存
        const dataUrl = await blobToDataUrl(await inlineImageBlob(id, blob, meta.name))
        const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl)
        if (match?.[2]) {
          data.set(id, { kind: 'image', mediaType: match[1], data: match[2] })
        }
      } else {
        const text = await extractAttachmentText(blob, meta.name)
        if (text) {
          data.set(id, {
            kind: 'text',
            name: meta.name,
            text: capInlineDocText(
              text,
              translate('inlineDocTruncated', { chars: String(MAX_INLINE_DOC_CHARS) })
            ),
          })
        }
      }
    } catch {
      // 单个附件读不到就沿用 file_id / 省略，不让它卡死整轮发送
    }
  }
  return data
}

/** 本次请求实际会用到的服务端 file_id */
const collectServerFileIds = (request: Request): Set<string> => {
  const ids = new Set<string>()
  const add = (files: FileAttachment[]) => {
    for (const file of files) {
      if (file.serverId) {
        ids.add(file.serverId)
      }
    }
  }
  add(request.question.files)
  for (const [user] of getContextRounds(request.history)) {
    add(user.files)
  }
  return ids
}

/**
 * 服务端判定 file_id 失效时，清掉对应附件的 serverId 并丢弃旧的上传任务，
 * 下一次补齐会重新读取本地原件上传。报错里点名了 file_id 就只重置这些，
 * 没点名（如 invalid file_id）则重置本次请求用到的全部附件。
 */
const reuploadInvalidatedFiles = (sessionId: string, request: Request, error: unknown): boolean => {
  if (!(error instanceof ApiError) || !getFileErrorCode(error)) {
    return false
  }
  const mentioned = extractFileIds(error.message)
  // 重试时原始快照里还是上一轮已被清掉的 serverId，先换成会话里的最新消息
  const targets =
    mentioned.length > 0
      ? new Set(mentioned)
      : collectServerFileIds(refreshRequest(sessionId, request))
  const session = getSession(sessionId)
  if (targets.size === 0 || !session) {
    return false
  }
  const localIds: string[] = []
  const messages = session.messages.map((message) => {
    if (message.role !== 'user') {
      return message
    }
    let changed = false
    const files = message.files.map((file) => {
      if (!file.serverId || !targets.has(file.serverId)) {
        return file
      }
      localIds.push(file.id)
      changed = true
      return { ...file, serverId: null }
    })
    return changed ? { ...message, files } : message
  })
  if (localIds.length === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({ ...current, messages }))
  // 上传任务里可能还留着同一个失效的 serverId，清掉后 ensureServerId 才会重新上传
  localIds.forEach(cancelUpload)
  persist(sessionId)
  return true
}

/**
 * 服务端说 unsupported image：历史图片可能实际损坏/格式与嗅探不符。
 * 本地有原件的图片清掉 serverId 并强制转 PNG 重传；没有原件的图片保持原样。
 */
/**
 * 服务端报「图片尺寸超限」（宽/高 > 8192px）：把会话里还没缩过的大图等比缩小、写回本地原件，
 * 再把 serverId 置空以便重传缩图版本，然后重试这一轮。
 * 只处理真正超限的图（未超限 shrinkOversizeImage 会原样返回），所以正常图片不受影响。
 */
const reuploadOversizeImages = async (sessionId: string, error: unknown): Promise<boolean> => {
  if (!(error instanceof ApiError) || !isOversizeImageMessage(error.message)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session) {
    return false
  }
  const localIds = new Set<string>()
  const messages: Message[] = []
  for (const message of session.messages) {
    if (message.role !== 'user') {
      messages.push(message)
      continue
    }
    let changed = false
    const files = []
    for (const file of message.files) {
      if (!file.isImage || !file.serverId || localIds.has(file.id)) {
        files.push(file)
        continue
      }
      const blob = await db.loadFile(file.id)
      if (!blob) {
        files.push(file)
        continue
      }
      let shrunk: Blob
      try {
        shrunk = await shrinkOversizeImage(blob, file.name)
      } catch {
        files.push(file)
        continue
      }
      if (shrunk === blob) {
        files.push(file)
        continue
      }
      localIds.add(file.id)
      await db.saveFiles([{ id: file.id, blob: shrunk }])
      files.push({ ...file, serverId: null, size: shrunk.size, mimeType: shrunk.type })
      changed = true
    }
    messages.push(changed ? { ...message, files } : message)
  }
  if (localIds.size === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({ ...current, messages }))
  localIds.forEach(cancelUpload)
  persist(sessionId)
  recordDiagnostic('info', `chat-send shrink-images session=${sessionId} files=${localIds.size}`)
  return true
}

const reuploadUnsupportedImages = async (sessionId: string, error: unknown): Promise<boolean> => {
  if (!(error instanceof ApiError) || !/unsupported image/i.test(error.message)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session) {
    return false
  }
  const localIds = new Set<string>()
  const messages: Message[] = []
  for (const message of session.messages) {
    if (message.role !== 'user') {
      messages.push(message)
      continue
    }
    let changed = false
    const files = []
    for (const file of message.files) {
      if (file.isImage && file.serverId && !localIds.has(file.id)) {
        const blob = await db.loadFile(file.id)
        if (blob) {
          localIds.add(file.id)
          forceReencodeImage(file.id)
          files.push({ ...file, serverId: null })
          changed = true
          continue
        }
      }
      files.push(file)
    }
    messages.push(changed ? { ...message, files } : message)
  }
  if (localIds.size === 0) {
    return false
  }
  updateSession(sessionId, (current) => ({ ...current, messages }))
  localIds.forEach(cancelUpload)
  persist(sessionId)
  return true
}

/** 重传前的退避等待；停止生成时立即返回，由调用方按已停止收尾 */
const waitForRetry = (attempt: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve()
      },
      FILE_RETRY_BASE_DELAY * 2 ** attempt
    )
    signal.addEventListener('abort', onAbort, { once: true })
  })

/**
 * 请求并消费流：先补齐附件的 serverId，再发请求；流式增量按动画帧刷新内存，完成、失败或停止后落盘。
 * 补传失败时回复记为 upload 错误，可重试。
 * 服务端判定 file_id 失效时重新补传后重发，退避重试且次数有上限，超过则按原始报错收尾。
 */
const messageDeleteUndo = new Map<string, Session>()

/** 撤销上一次消息删除（内存快照，重启后失效） */
export const undoLastMessageDelete = (sessionId: string): boolean => {
  const snapshot = messageDeleteUndo.get(sessionId)
  if (!snapshot) {
    return false
  }
  messageDeleteUndo.delete(sessionId)
  updateSession(sessionId, () => snapshot)
  persist(sessionId)
  return true
}

/**
 * 用删除前保存的会话快照整段恢复（多选批量删除的撤销入口）。
 * 快照来自 `getSession(sessionId)`；会话可能已被缓存淘汰，先按需读回再写，
 * 写回后立即 persist，保证刷新/重进后仍是恢复后的内容。
 */
export const restoreSession = async (sessionId: string, snapshot: Session): Promise<boolean> => {
  if (get().importingHistory || deletingSessions.has(sessionId) || getStreamController(sessionId)) {
    return false
  }
  if (!getSession(sessionId)) {
    await ensureSessionLoaded(sessionId)
  }
  if (!getSession(sessionId)) {
    return false
  }
  updateSession(sessionId, () => snapshot)
  persist(sessionId)
  return true
}

const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {
  const controller = new AbortController()
  /** 本次请求允许带的图片；超限自动降级时会被清空 */
  let requestImageIds: Set<string> | null = null
  const proModel = isDeepSeekProModel(initial.model ?? DEFAULT_MODEL)
  // V4 Pro 不支持服务端标题生成；标题用首条用户消息本地兜底
  if (!getSession(sessionId)?.title && !proModel) {
    titleRequests.add(controller)
  }
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  let reply = initial
  /**
   * 设置了具体字数且没写够时自动续写；最多 MAX_AUTO_CONTINUE 次。
   * 1 次往往不够：实测模型自然收尾在 100–130 字，续 1 次也只到 200 上下，
   * 所以给两次机会，每次只补当前缺的部分。
   */
  const MAX_AUTO_CONTINUE = 2
  let continueRounds = 0
  // 两步联网只在本轮第一次请求时跑；自动续写/重试不重复检索，避免多花一次请求。
  let twoStepTried = false
  // 检索摘要跨自动续写保留：后续请求仍走标准模式，不再声明工具。
  let appliedSearchSummary = ''
  let frame = 0
  let flushTimer = 0
  const flush = () => {
    if (frame) {
      if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = 0
    }
      frame = 0
    }
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = 0
    }
    updateReply(sessionId, reply)
  }
  /**
   * 渲染流式增量：正常用动画帧合并更新；有些国产浏览器/后台标签会暂停 rAF，
   * 只等动画帧会导致「生成时一个字都不出，点暂停才一次性显示」。
   * 这里加一条 250ms 定时兜底，哪条先到就用哪条。
   */
  const scheduleFlush = () => {
    if (document.visibilityState === 'hidden') {
      flush()
      return
    }
    frame ||= requestAnimationFrame(flush)
    if (!flushTimer) {
      flushTimer = window.setTimeout(flush, 250)
    }
  }
  streamFlushes.set(sessionId, flush)

  try {
    for (let attempt = 0; ; attempt += 1) {
      /** 附件补齐前出错属于上传失败，请求还没有发出 */
      let preparing = true
      let receivedContent = false
      try {
        if (!requestImageIds) {
          const folded = new Set(getSession(sessionId)?.memory?.foldedIds ?? [])
          requestImageIds = selectRequestImageIds(
            request.history,
            request.question,
            useSettings.getState().historyImageMode,
            folded
          )
          const historyImages = request.history
            .flatMap((message) => (message.role === 'user' ? message.files : []))
            .filter((file) => file.isImage)
          const questionImages = request.question.files.filter((file) => file.isImage)
          const imageFiles = [...historyImages, ...questionImages].filter((file) =>
            requestImageIds?.has(file.id)
          )
          const includedHistory = imageFiles.filter((file) => historyImages.includes(file)).length
          recordRequestImageStats({
            mode: useSettings.getState().historyImageMode,
            imagesIncluded: imageFiles.length,
            imagesSkipped: Math.max(0, historyImages.length - includedHistory),
          })
          if (imageFiles.length > 0) {
            recordDiagnostic(
              'info',
              `chat-send images=${imageFiles.length} bytes=${imageFiles.reduce(
                (sum, file) => sum + (file.size || 0),
                0
              )}`
            )
          }
        }
        const prepared = await prepareFiles(sessionId, request, controller.signal, requestImageIds)
        preparing = false
        // 附件就绪后获取本轮信息；续写沿用原回答快照，重新生成的快照独立保存。
        const latestReminder = prepared.prefix
          ? prepared.prefix.latestReminder
          : createLatestReminder(
              useSettings.getState(),
              undefined,
              // 角色扮演/叙述者：只留日期·星期·语言，去掉地区与 Web
              (getSession(sessionId)?.mode ?? 'chat') === 'chat'
            )
        reply = { ...reply, latestReminder }
        updateReply(sessionId, reply)
        persist(sessionId)
        // 不替用户强制整理：超过窗口就交给服务端报错，输入框上方有小提醒让用户自己整理。
        const currentSession = getSession(sessionId)
        const settings = useSettings.getState()
        // 只有明确指定字数时才设置输出预算和自动补写目标。
        const replyTarget = effectiveReplyTarget(currentSession)
        const folded = new Set(currentSession?.memory?.foldedIds ?? [])
        // 第三方/OpenAI 兼容站点：附件内联（图片 base64、文档转文字），不进 Files API
        const inlineData = inlineImagesForSession(sessionId)
          ? await buildInlineAttachmentData(sessionId, prepared.history, prepared.question, requestImageIds)
          : undefined
        const baseMessages = request.group
          ? toGroupRequestMessages(
              prepared.history,
              latestReminder,
              folded,
              requestImageIds,
              request.prefix,
              initial.thinking ?? false,
              inlineData
            )
          : toRequestMessages(
              prepared.history,
              prepared.question,
              prepared.prefix,
              initial.thinking ?? false,
              latestReminder,
              folded,
              requestImageIds,
              inlineData
            )
        const worldbookSelection = currentSession
          ? buildSessionWorldbook(
              currentSession,
              prepared.history,
              prepared.question,
              initial.cardId
            )
          : { prompt: '', matches: [], usedChars: 0, skipped: 0, skippedDetails: [] }
        // 结构化记忆：按本轮输入检索已确认的事实/事件/锚点（角色扮演以前完全没接这一层）
        const memoryFacts = currentSession
          ? await retrieveKnowledge(
              knowledgeScopeOfSession(sessionId),
              prepared.question.content ?? '',
              { limit: 8, maxChars: 900 }
            ).catch(() => '')
          : ''
        const worldbook = worldbookSelection.prompt
        const worldbookRoster = currentSession
          ? buildSessionWorldbookRoster(
              currentSession,
              worldbookSelection,
              initial.cardId
            )
          : ''
        const depthNotes = [
          ...(currentSession?.authorNote?.trim() &&
          (currentSession.authorNotePosition ?? 'chat') === 'chat'
            ? [
                {
                  text: `【作者注】这是本场对话的临时导演提示，只影响接下来的回复，不要复述它：\n${currentSession.authorNote.trim()}`,
                  depth: currentSession.authorNoteDepth ?? 4,
                },
              ]
            : []),
          ...(worldbook && currentSession?.worldbookPosition === 'chat'
            ? [{ text: worldbook, depth: currentSession.worldbookDepth ?? 4 }]
            : []),
        ]
        const messages = injectDepthNotes(baseMessages, depthNotes)
        // 结构化记忆事实 / 篇幅提醒放「最后一条 user 消息」而不是 system：它们每轮可能变，
        // 放进 system 前缀会打散服务端缓存（命中率从 ~100% 掉到个位数，2026-11-22 定位）。
        const tailNote = buildTailNote({
          memoryFacts,
          replyTarget,
          clockTime: useSettings.getState().sendClockTime ? formatClockTime() : null,
        })
        const requestMessages = tailNote
          ? messages.map((message, index) =>
              index === messages.length - 1 && message.role === 'user'
                ? {
                    ...message,
                    content:
                      typeof message.content === 'string'
                        ? `${message.content}\n\n${tailNote}`
                        : [...message.content, { type: 'text' as const, text: tailNote }],
                  }
                : message
            )
          : messages
        const baseSegments = buildSystemPromptSegments(
          currentSession,
          initial.cardId,
          currentSession?.worldbookPosition === 'chat' ? '' : worldbook,
          worldbookRoster
        )
        // 续写请求单独加一条提示：模型在续写时仍倾向「收尾」，不加就只补一两句
        if (continueRounds > 0) {
          baseSegments.push({
            id: 'continue-nudge',
            order: 86,
            text: '【续写】上一段还没写够篇幅就停了：直接接着它最后一个字继续写，不要重新开头、不要总结、不要换场景、不要收尾；把这一拍写到篇幅要求为止。',
          })
        }
        const reactionText =
          '【反应】你是群聊里的旁观者，本轮没有被点名。只用一句很短的话表达反应（可以吃醋、吐槽、关心或沉默），不要替别人说话，不要长篇。'
        const segments = request.reaction
          ? [...baseSegments, { id: 'reaction', order: 95, text: reactionText }]
          : baseSegments
        const system = assemblePrompt(segments)
        recordPromptFingerprint(segments, requestMessages)
        usePromptDebug.getState().save({
          sessionId,
          system,
          segments: segments.map((segment) => ({
            ...segment,
            tokens: estimateTokens(segment.text),
          })),
          messages,
          latestReminder,
          worldbook:
            worldbook && worldbookRoster ? `${worldbook}\n\n${worldbookRoster}` : worldbook || worldbookRoster,
          worldbookMatches: worldbookSelection.matches,
          worldbookUsedChars: worldbookSelection.usedChars,
          worldbookSkipped: worldbookSelection.skipped,
          worldbookSkippedDetails: worldbookSelection.skippedDetails,
          foldedRounds: folded.size,
          activeRounds: currentSession ? getContextUsage(currentSession).rounds : 0,
          at: Date.now(),
        })
        const outputBudget = outputTokenBudget(
          replyTarget,
          replyContentChars(reply),
          initial.thinking ?? false,
          settings.thinkingEffort
        )
        // 发送前硬护栏：输入 + max_tokens 必须小于模型窗口，否则服务端只会回 400。
        // 估算故意偏保守；超限就当面拦住，不让用户看英文报错。
        const contextUsage = currentSession ? getContextUsage(currentSession) : null
        const questionTokens =
          estimateTokens(prepared.question.content ?? '') +
          prepared.question.files.reduce((sum, file) => sum + (file.isImage ? 1024 : 2048), 0)
        const inputEstimate = (contextUsage?.usedTokens ?? 0) + questionTokens + estimateTokens(tailNote)
        const contextLimit = contextWindowTokens()
        if (inputEstimate + (outputBudget ?? 0) > contextLimit - 2000) {
          recordDiagnostic(
            'warn',
            `chat-send blocked context too large session=${sessionId} input=${inputEstimate} output=${outputBudget} limit=${contextLimit}`
          )
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: 'context-too-large',
            localMessage: { key: 'contextTooLarge' },
          })
          break
        }
        // 长上下文 + 联网：可选的两步法。先小范围检索，再把资料交给完整上下文回答。
        // 默认关闭；失败就回退到原来的单步请求，不阻断正常聊天。
        let searchSummary = ''
        if (
          !twoStepTried &&
          settings.twoStepSearch &&
          !settings.apiOrigin &&
          !proModel &&
          (initial.search ?? false) &&
          inputEstimate > 30_000
        ) {
          twoStepTried = true
          try {
            const result = await runTwoStepSearch({
              apiKey: settings.apiKey ?? '',
              model: initial.model ?? DEFAULT_MODEL,
              history: prepared.history,
              question: prepared.question,
              latestReminder: latestReminder ?? '',
              signal: controller.signal,
            })
            if (result) {
              searchSummary = result.summary
              appliedSearchSummary = result.summary
              if (result.toolBlocks.length > 0) {
                reply = { ...reply, blocks: [...reply.blocks, ...result.toolBlocks] }
                flush()
              }
              recordDiagnostic(
                'info',
                `two-step-search ok session=${sessionId} tools=${result.toolBlocks.length} summary=${result.summary.length}`
              )
            } else {
              recordDiagnostic('warn', `two-step-search no-tools session=${sessionId}`)
            }
          } catch (error) {
            if (controller.signal.aborted) {
              reply = settleReply(reply, 'stopped', Date.now())
              break
            }
            recordDiagnostic(
              'warn',
              `two-step-search failed session=${sessionId}: ${
                error instanceof Error ? `${error.name}: ${error.message}` : String(error)
              }`
            )
          }
        }
        const effectiveSummary = searchSummary || appliedSearchSummary
        const mainSystem = effectiveSummary
          ? `${system}

【本轮联网检索参考资料】
${effectiveSummary}
请结合以上最新检索资料、完整历史上下文与附件内容回答用户问题。`
          : system
        const events = streamMessage(
          settings.apiKey ?? '',
          buildChatRequest({
            // 只有官方地址才发 DeepSeek 扩展字段；第三方网关会直接判"参数无效"
            official: !settings.apiOrigin,
            model: initial.model ?? DEFAULT_MODEL,
            system: mainSystem,
            messages: requestMessages,
            thinking: initial.thinking ?? false,
            effort: settings.thinkingEffort,
            safety: effectiveSummary ? 'low' : settings.safety,
            search: effectiveSummary ? false : (initial.search ?? false),
            wantsTitle: effectiveSummary ? false : titleRequests.has(controller),
            questionText: prepared.question.content ?? '',
            // 有目标字数时显式给输出预算，避免服务端默认上限把长回复截断；
            // 续写按“已写多少”扣掉，只给剩余部分留预算
            maxTokens: outputBudget,
          }),
          controller.signal
        )
        const blockIndexes = new Map<number, number>()
        for await (const event of events) {
          receivedContent ||= event.type === 'content_block_start'
          if (
            event.type === 'message_delta' &&
            (event.delta.stop_reason === 'end_turn' || event.delta.stop_reason === 'max_tokens') &&
            event.delta.title?.trim() &&
            titleRequests.has(controller) &&
            !controller.signal.aborted &&
            !get().importingHistory
          ) {
            const title = event.delta.title.trim()
            updateSession(sessionId, (session) => (session.title ? session : { ...session, title }))
            titleRequests.delete(controller)
          }
          reply = applyEvent(reply, event, Date.now(), blockIndexes)
          scheduleFlush()
        }
        reply = settleReply(reply, 'done', Date.now())
        // 默认篇幅只影响首次提示。只有用户明确选择字数，才允许为补足篇幅追加请求。
        const replyChars = replyContentChars(reply)
        const goalMin = replyTarget > 0 ? replyTargetRange(replyTarget).min : 0
        if (
          shouldAutoContinue({
            replyChars,
            stopReason: reply.stopReason,
            goalMin,
            continueRounds,
            maxRounds: MAX_AUTO_CONTINUE,
            prefixBlocked: reply.prefix === false,
          })
        ) {
          continueRounds += 1
          recordDiagnostic(
            'info',
            `chat-send auto-continue session=${sessionId} round=${continueRounds}/${MAX_AUTO_CONTINUE} chars=${replyChars} target=${replyTarget}`
          )
          reply = {
            ...reply,
            status: 'pending',
            stopReason: undefined,
            stopDetails: undefined,
            error: undefined,
          }
          request = { ...request, prefix: reply }
          continue
        }
        break
      } catch (error) {
        if (controller.signal.aborted) {
          reply = settleReply(reply, 'stopped', Date.now())
          break
        }
        if (preparing) {
          // 只有真正的上传/图片处理失败才显示「上传失败」；读本地原件等错误不能伪装成上传问题。
          if (isUploadFailure(error)) {
            reply = settleReply(reply, 'error', Date.now(), {
              kind: 'upload',
              message: '',
              localMessage: describeUploadError(error),
              retryable: isRetryableApiError(error),
            })
          } else {
            recordDiagnostic(
              'error',
              `chat-send prepare failed session=${sessionId}: ${
                error instanceof Error ? `${error.name}: ${error.message}` : String(error)
              }`,
              error instanceof Error ? error.stack : undefined
            )
            reply = settleReply(reply, 'error', Date.now(), {
              kind: 'protocol',
              message: error instanceof Error ? error.message : String(error),
            })
          }
          break
        }
        // 服务端图片总量超限：先把这次请求的图片全部去掉重发一次，保证还能聊天
        const imageSizeError =
          error instanceof ApiError && /Total image size exceeds the limit/i.test(error.message)
        if (imageSizeError && attempt === 0 && !receivedContent) {
          requestImageIds = new Set()
          recordDiagnostic(
            'info',
            `chat-send images-dropped session=${sessionId} reason=api-image-limit`
          )
          continue
        }
        // 附件失效：重新补传后重发。收到过内容块（含丢弃的客户端工具）后不自动重发。
        if (
          attempt < FILE_RETRY_LIMIT &&
          !receivedContent &&
          ((await reuploadOversizeImages(sessionId, error)) ||
            (await reuploadUnsupportedImages(sessionId, error)) ||
            reuploadInvalidatedFiles(sessionId, request, error))
        ) {
          await waitForRetry(attempt, controller.signal)
          if (controller.signal.aborted) {
            reply = settleReply(reply, 'stopped', Date.now())
            break
          }
          continue
        }
        if (error instanceof ApiError && error.kind === 'interrupted' && reply.stopReason) {
          // 已收到 message_delta 的结束原因，只是缺了结尾的 message_stop
          reply = settleReply(reply, 'done', Date.now())
        } else if (error instanceof ApiError) {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: error.kind,
            message: error.message,
            status: error.status,
            localMessage:
              describeUpstreamRejection(error.message) ??
              (error instanceof ApiError && /Total image size exceeds the limit/i.test(error.message)
                ? { key: 'replyImageTooLarge' }
                : error instanceof ApiError && isOversizeImageMessage(error.message)
                  ? { key: 'replyImageOversize' }
                  : error.localMessage),
          })
        } else {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'protocol',
            message: error instanceof Error ? error.message : String(error),
          })
        }
        break
      }
    }
  } finally {
    titleRequests.delete(controller)
    streamFlushes.delete(sessionId)
    cancelAnimationFrame(frame)
    // Pro 不能请求服务端标题：用本轮用户消息生成一个本地标题
    if (proModel) {
      const current = getSession(sessionId)
      if (current && !current.title && request.question.role === 'user') {
        const text = request.question.content.replace(/\s+/g, ' ').trim().slice(0, 30)
        const title = text || '新对话'
        updateSession(sessionId, (session) => (session.title ? session : { ...session, title }))
        persist(sessionId)
      }
    }
    {
      const cleaned = cleanReplyWithPlugins(
        getSession(sessionId),
        reply,
        cardRegexRulesForSession(getSession(sessionId)),
        request.prefix
      )
      if (Object.keys(cleaned.updates).length > 0) {
        updateSession(sessionId, (session) => ({
          ...session,
          variables: { ...session.variables, ...cleaned.updates },
        }))
      }
      reply = cleaned.reply
    }
    // 空回复兜底：done + 没有任何可展示内容（且不是拒答）→ 标成错误，避免空白气泡
    if (isEmptyDoneReply(reply)) {
      reply = {
        ...reply,
        status: 'error',
        error: {
          kind: 'protocol',
          message: '',
          localMessage: { key: 'replyEmpty' },
        },
      }
      logAction(
        'empty-reply',
        `session=${sessionId} card=${reply.cardId ?? 'none'} model=${reply.model ?? 'unknown'} origin=${useSettings.getState().apiOrigin || 'official'} stop=${reply.stopReason ?? 'none'} output=${reply.usage?.output_tokens ?? 0} chars=${replyContentChars(reply)} images=${requestImageIds?.size ?? 0}`
      )
    }
    updateReply(sessionId, reply)
    set((state) => ({
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    persist(sessionId)
    // 记一条费用明细：聊天回复（含标题生成）按官方价估算
    if (reply.usage) {
      recordUsage({
        kind: 'chat',
        usage: reply.usage,
        model: reply.model,
        sessionId,
        sessionTitle: getSession(sessionId)?.title,
      })
    }
    // 自动整理开关打开时，到 58% 后台整理一次；发送前不再强制整理。
    void memoryRunner.auto(sessionId)
  }
}

/** 面板/横幅的「立即整理」入口。 */
export const compactSessionMemoryNow = (
  sessionId: string,
  mode: 'manual' | 'auto' = 'manual',
  options?: { maxSegments?: number }
) => memoryRunner.consolidate(sessionId, mode, options)

/** 取消正在进行的记忆整理；当前版本取消会整体回滚。 */
export const cancelMemoryCompactionNow = (sessionId: string) => {
  memoryRunner.cancel(sessionId)
}

/** 所有记忆写操作都走这里：先规范化为完整结构，再原子写回会话。 */
/** 模式会话（执笔/漫游）向会话里追加消息；不动普通聊天流程 */
export const appendModeMessages = (sessionId: string, messages: Message[]) => {
  if (messages.length === 0) {
    return
  }
  updateSession(sessionId, (session) => {
    // 模式会话是线性的：第一条消息就是 root，必须补 parent/root，否则 getVisibleMessages 过滤成空。
    // 同时要把「上一条消息」的 selectedChildId 接到新消息上，否则从 root 沿着 selectedChildId
    // 找不到第二轮及以后的消息——消息明明存进去了，界面上却只剩第一轮（用户反馈「第二段对话消失」）。
    const previous = session.messages.at(-1)
    const parentId = previous?.id ?? null
    const firstId = messages[0].id
    const linked = previous
      ? session.messages.map((message) =>
          message.id === previous.id ? { ...message, selectedChildId: firstId } : message
        )
      : session.messages
    return {
      ...session,
      rootMessageId: session.rootMessageId ?? firstId,
      messages: [
        ...linked,
        ...messages.map((message, index) => ({
          ...message,
          parentId: messages[index - 1]?.id ?? parentId,
          selectedChildId: messages[index + 1]?.id,
        })),
      ],
    }
  })
  persist(sessionId)
}

/** 模式会话里就地更新一条助手消息（流式写入/收尾） */
export const patchModeMessage = (
  sessionId: string,
  messageId: string,
  patch: Partial<AssistantMessage>
) => {
  updateSession(sessionId, (session) => ({
    ...session,
    messages: session.messages.map((message) =>
      message.role === 'assistant' && message.id === messageId ? { ...message, ...patch } : message
    ),
  }))
  persist(sessionId)
}

/** 绑定模式会话与世界存档/写作项目，并顺手补标题 */
export const bindModeSession = (
  sessionId: string,
  patch: Pick<Partial<Session>, 'writeProjectId' | 'worldSaveId' | 'title'>
) => {
  updateSession(sessionId, (session) => ({ ...session, ...patch }))
  persist(sessionId)
}

export const updateSessionMemory = (
  sessionId: string,
  update: (memory: SessionMemory) => SessionMemory
) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  const session = getSession(sessionId)
  if (!session) {
    return false
  }
  const next = update(normalizeMemory(session.memory))
  updateSession(sessionId, (current) => ({ ...current, memory: next }))
  persist(sessionId)
  return true
}

/** 绑定/解绑本会话的人设：undefined 跟随默认，null 明确不使用。 */
export const setSessionPluginBinding = (sessionId: string, pluginId: string, enabled: boolean) => {
  updateSession(sessionId, (session) => ({
    ...session,
    pluginBindings: { ...session.pluginBindings, [pluginId]: enabled },
  }))
  persist(sessionId)
}

/** 不用角色卡时的行为：记忆续演 / 纯聊天 */
export const setSessionNoCardMode = (
  sessionId: string,
  noCardMode: 'memory' | 'plain'
) => {
  if (get().importingHistory || deletingSessions.has(sessionId) || !getSession(sessionId)) {
    return false
  }
  updateSession(sessionId, (session) => ({ ...session, noCardMode }))
  persist(sessionId)
  return true
}

export const setSessionCard = (sessionId: string, cardId: string | null | undefined) => {
  if (get().importingHistory || deletingSessions.has(sessionId) || !getSession(sessionId)) {
    return false
  }
  updateSession(sessionId, (session) => ({ ...session, cardId }))
  persist(sessionId)
  return true
}

/** 迁移导入后：给一个未打开的会话绑定角色卡。 */
export const bindImportedSessionCard = async (
  sessionId: string,
  cardId: string | null | undefined
) => {
  if (get().importingHistory || deletingSessions.has(sessionId)) {
    return false
  }
  if (getSession(sessionId)) {
    updateSession(sessionId, (session) => ({ ...session, cardId }))
    persist(sessionId)
    return true
  }
  const stored = await db.loadSession(sessionId)
  if (!stored) {
    return false
  }
  await db.saveSession({ ...stored, cardId })
  return true
}

/** 迁移导入后：分析这段对话的前情，写入会话。 */
export const seedImportedSessionContinuity = async (sessionId: string): Promise<boolean> => {
  const { apiKey } = useSettings.getState()
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const cached = getSession(sessionId)
  const session = cached ?? (await db.loadSession(sessionId))
  if (!session) {
    return false
  }
  const continuity = await analyzeSessionContinuity(session, apiKey)
  if (!continuity) {
    return false
  }
  if (cached) {
    updateSession(sessionId, (current) => ({ ...current, continuity }))
    persist(sessionId)
  } else {
    await db.saveSession({ ...session, continuity })
  }
  return true
}

/**
 * 从历史对话生成一张角色卡：写进角色卡库，并绑定到当前会话。
 * 生成的卡和手动/导入的卡一样，可以在别的会话里复用。
 */
export const createCardFromSession = async (sessionId: string): Promise<string | null> => {
  const { apiKey } = useSettings.getState()
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const cached = getSession(sessionId)
  const session = cached ?? (await db.loadSession(sessionId))
  if (!session) {
    return null
  }
  const generated = await generateCardFromSession(session, apiKey)
  if (!generated) {
    return null
  }
  const cards = loadCards()
  const baseName = generated.name.trim() || '角色'
  let name = baseName
  let index = 2
  while (cards.some((card) => card.name === name)) {
    name = `${baseName} ${index}`
    index += 1
  }
  const card: CharacterCard = {
    id: createId(),
    name,
    description: generated.description,
    personality: generated.personality,
    style: generated.style,
    rules: generated.rules,
    behavior: generated.behavior,
    scenario: generated.scenario,
    firstMessage: generated.firstMessage,
    exampleDialogue: generated.exampleDialogue,
    systemPrompt: '',
    postHistory: '',
    avatar: null,
    characterBook: [],
    createdAt: Date.now(),
  }
  saveCards([...cards, card])
  if (cached) {
    updateSession(sessionId, (current) => ({ ...current, cardId: card.id }))
    persist(sessionId)
  } else {
    await db.saveSession({ ...session, cardId: card.id })
  }
  return card.id
}

/** 迁移导入后：从旧对话生成第一版长期记忆，不折叠原文。 */
export const seedImportedSessionMemory = async (sessionId: string): Promise<{ chunks: number }> => {
  const { apiKey, locale } = useSettings.getState()
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const cached = getSession(sessionId)
  const session = cached ?? (await db.loadSession(sessionId))
  if (!session) {
    throw new MemoryCompactError('no-session')
  }
  const result = await bootstrapSessionMemory({ session, apiKey, locale })
  const existing = normalizeMemory(session.memory)
  const manual = existing.notes.filter((note) => note.source === 'manual')
  const memory = {
    ...existing,
    notes: [...result.notes, ...manual].slice(0, 60),
    updatedAt: Date.now(),
  }
  if (cached) {
    updateSession(sessionId, (current) => ({ ...current, memory }))
    persist(sessionId)
  } else {
    await db.saveSession({ ...session, memory })
  }
  return { chunks: result.chunks }
}

export const addMemoryNote = (sessionId: string, text: string, keys?: string[]) =>
  updateSessionMemory(sessionId, (memory) => addManualNote(memory, text, keys))

/** 会话级整理要求：拼进检查点整理提示；空字符串表示清除。 */
export const setMemoryInstruction = (sessionId: string, instruction: string) =>
  updateSessionMemory(sessionId, (memory) => {
    const text = instruction.trim().slice(0, MAX_MEMORY_INSTRUCTION_CHARS)
    if (text) {
      return { ...memory, instruction: text }
    }
    const next = { ...memory }
    delete next.instruction
    return next
  })

export const setMemoryNoteKeysNow = (sessionId: string, id: string, keys: string[]) =>
  updateSessionMemory(sessionId, (memory) => setMemoryNoteKeys(memory, id, keys))

export const saveMemoryNote = (sessionId: string, id: string, text: string) =>
  updateSessionMemory(sessionId, (memory) => editMemoryNote(memory, id, text))

export const removeMemoryNote = (sessionId: string, id: string) =>
  updateSessionMemory(sessionId, (memory) => deleteMemoryNote(memory, id))

export const pinMemoryNote = (sessionId: string, id: string, pinned: boolean) =>
  updateSessionMemory(sessionId, (memory) => setMemoryNotePinned(memory, id, pinned))

export const markMemoryNotePending = (sessionId: string, id: string, pending: boolean) =>
  updateSessionMemory(sessionId, (memory) =>
    setMemoryNoteStatus(memory, id, pending ? 'pending' : 'active')
  )

export const archiveMemoryNote = (sessionId: string, id: string, archived: boolean) =>
  updateSessionMemory(sessionId, (memory) =>
    setMemoryNoteStatus(memory, id, archived ? 'archived' : 'active')
  )

export const resetSessionMemory = (sessionId: string) =>
  updateSessionMemory(sessionId, () => clearSessionMemory())

/** 撤销清空/删除检查点：把调用方捕获的旧 memory 原样写回。 */
export const restoreSessionMemory = (sessionId: string, memory: SessionMemory | undefined) =>
  updateSessionMemory(sessionId, () => memory ?? clearSessionMemory())

/** 撤销删除单条笔记：把原笔记追加回去（保留来源/锁定/关键词）。 */
export const restoreMemoryNote = (sessionId: string, note: MemoryNote) =>
  updateSessionMemory(sessionId, (memory) => ({
    ...memory,
    notes: [...memory.notes.filter((item) => item.id !== note.id), note],
    updatedAt: Date.now(),
  }))

/** 删除检查点必须同时清空 foldedIds，否则被折叠的原文永远不会再进入请求。 */
export const removeSessionCheckpoint = (sessionId: string) =>
  updateSessionMemory(sessionId, (memory) => ({
    ...memory,
    checkpoint: undefined,
    foldedIds: [],
    foldedRounds: 0,
    updatedAt: Date.now(),
  }))

export const clearMemoryError = (sessionId: string) =>
  set((current) => ({
    memoryErrors: { ...current.memoryErrors, [sessionId]: null },
    memoryNotices: { ...current.memoryNotices, [sessionId]: undefined },
  }))
