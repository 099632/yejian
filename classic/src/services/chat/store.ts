import { create } from 'zustand'
import { createId } from '../../utils/id.js'
import { clearFingerprint } from './dataFingerprint.js'
import {
  clearNativeStore,
  listNativeSessions,
  nativeStoreAvailable,
  readNativeSession,
  syncNativeMirror,
} from './nativeStore.js'
import { cleanOoc, type OocCleanOptions, type OocCounts } from './oocClean.js'
import { ApiError, assertApiConnection, streamMessage } from '../api/client.js'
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
  describeUploadError,
  forceReencodeImage,
  isSupportedImageBlob,
  shrinkOversizeImage,
  uploadAttachment,
  useUploads,
} from '../attachments.js'
import { translate } from '../../i18n/index.js'
import { useSettings } from '../settings.js'
import { recordSessionLoad } from '../perfMonitor.js'
import { loadCards, saveCards, type CharacterCard } from '../cards.js'
import { appendBranch, getVisibleMessages, normalizeSession, selectVersion } from './branches.js'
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
import { selectRequestImages } from './imageBudget.js'
import {
  getActualInputTokens,
  recordActualInputTokens,
  recordRequestImageStats,
} from './actualTokens.js'
import { buildWorldbookSelection, type WorldbookEntry } from '../worldbook.js'
import { buildSystemPromptSegments } from './systemPrompt.js'
import { formatPresetInstruction, getFormatPresetForSession } from '../formatPresets.js'
import { assemblePrompt } from './prompt.js'
import { recordPromptFingerprint } from './promptFingerprint.js'
import { createMemoryRunner } from './memoryRunner.js'
import { usePromptDebug } from './promptDebug.js'
import { injectDepthNotes } from './promptInjection.js'
import { analyzeSessionContinuity } from './continuity.js'
import { generateCardFromSession } from './cardFromHistory.js'
import {
  AUTO_MEMORY_HARD_TOKENS,
  estimateTokens,
  getContextUsage,
} from './context.js'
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
import {
  applyEvent,
  canContinueReply,
  getContextRounds,
  settleReply,
  toGroupRequestMessages,
  toRequestMessages,
} from './reply.js'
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

const getSession = (id: string) => {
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
        } else if (nativeStoreAvailable() && listNativeSessions().length === 0 && summaries.length > 0) {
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
  const loadStartedAt = performance.now()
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
      set((state) => ({ sessionCache: { ...state.sessionCache, [id]: session } }))
      if (session !== stored) {
        persist(id)
      }
      trimSessionCache()
    } catch (error) {
      if (epoch === historyEpoch && sessionLoads.get(id) === load) {
        set((state) => ({ sessionLoadErrors: { ...state.sessionLoadErrors, [id]: true } }))
        db.reportStorageError('read session')(error)
      }
    } finally {
      recordSessionLoad(performance.now() - loadStartedAt)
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
export const mergeHistory = async (write: () => Promise<void>): Promise<number> => {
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
    try {
      await write()
      summaries = await db.mergeStaging()
    } catch (error) {
      await db.clearStaging().catch(db.reportStorageError('clear unfinished history merge'))
      throw error
    }
    db.markHasChatData()
    set((state) => ({
      ready: true,
      initError: false,
      sessions: sortSessions([...state.sessions, ...summaries]),
      sessionSaveErrors: {},
    }))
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
  const next = muted.includes(cardId)
    ? muted.filter((id) => id !== cardId)
    : [...muted, cardId]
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
  updateSession(sessionId, (session) => ({ ...session, authorNote: text.trim() ? text : undefined }))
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

export const newChat = () => {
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
  const now = Date.now()
  const session: Session = {
    id: createId(),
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
    void ensureSessionLoaded(id)
    trimSessionCache()
  }
}

/** 从当前分支的某条消息复制出一个独立 IF 会话；原会话不变。 */
export const forkSession = async (sessionId: string, messageId?: string): Promise<string | null> => {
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
    const parentId = i > 0 ? ids.get(chosen[i - 1].id) ?? null : null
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
    await db.deleteSession(id)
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
  if (get().importingHistory || !get().ready) {
    return false
  }
  const prepared = prepareDraftMessage(getDraft(targetSessionId), useUploads.getState().tasks)
  if (!prepared) {
    return false
  }
  const { text, files } = prepared
  const now = Date.now()
  let sessionId = targetSessionId
  if (
    sessionId !== null &&
    (deletingSessions.has(sessionId) || getStreamController(sessionId) || !getSession(sessionId))
  ) {
    return false
  }
  if (sessionId === null) {
    const session: Session = {
      id: createId(),
      title: '',
      createdAt: now,
      updatedAt: now,
      messages: [],
      rootMessageId: null,
      worldbookBookIds: [],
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
  const history = getVisibleMessages(current)
  const question: UserMessage = {
    id: createId(),
    role: 'user',
    content: text,
    files: files.map(({ id, serverId, serverScope, name, size, isImage, mimeType }) => ({
      id,
      serverId,
      serverScope,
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
      (card) => text.includes(card.name) || text.includes(`@${card.name}`)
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
  const address = extractAddressPreference(text)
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
  const history = path.slice(0, index - 1)
  const reply = createReply(path[index]?.role === 'assistant' ? path[index].cardId : undefined)
  updateSession(sessionId, (s) => ({
    ...appendBranch(s, question.id, [reply]),
    updatedAt: Date.now(),
  }))
  persist(sessionId)
  void streamReply(sessionId, reply, { history, question })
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
  void streamReply(sessionId, reply, { history: path.slice(0, index), question })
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
export const continueReply = (sessionId: string, messageId: string) => {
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
    !canContinueReply(previous)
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
  void streamReply(sessionId, reply, { history: path.slice(0, -2), question, prefix: previous })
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
  void streamReply(sessionId, reply, { history: path.slice(0, index - 1), question })
}

type Request = {
  history: Message[]
  question: UserMessage
  prefix?: AssistantMessage
  group?: boolean
  reaction?: boolean
}

/** 把补传得到的 serverId 写回会话里所有引用同一附件的消息（编辑、重新生成会共用附件） */
const saveServerIds = (sessionId: string, serverIds: Map<string, string>, serverScope: string) => {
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
              serverIds.has(file.id)
                ? { ...file, serverId: serverIds.get(file.id) ?? null, serverScope }
                : file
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
const usableServerId = (file: FileAttachment, scope: string) =>
  (file.serverScope ?? 'legacy') === scope ? file.serverId : null

const ensureServerId = async (
  apiKey: string,
  file: FileAttachment,
  scope: string,
  revision: number
): Promise<string | null> => {
  const serverId = usableServerId(file, scope)
  if (serverId) {
    if (!file.isImage) {
      return serverId
    }
    // 旧图片仍沿用原有格式检查。有原件且格式不支持时重传。
    const blob = await db.loadFile(file.id)
    if (!blob || (await isSupportedImageBlob(blob))) {
      return serverId
    }
    assertApiConnection(revision, apiKey)
    return uploadAttachment(apiKey, file.id, blob, file.name, true)
  }
  const task = useUploads.getState().tasks[file.id]
  if (task?.status === 'done' && task.serverScope === scope) {
    return task.serverId
  }
  const blob = await db.loadFile(file.id)
  if (!blob) {
    return null
  }
  assertApiConnection(revision, apiKey)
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
  revision: number
) => {
  const epoch = historyEpoch
  // 服务端判定 file_id 失效时会清掉会话里的 serverId，先用最新消息替换请求快照，
  // 否则快照里仍是旧 id，补传会直接复用它。
  request = refreshRequest(sessionId, request)
  const { apiKey: key, apiFileScope: scope } = useSettings.getState()
  const apiKey = key ?? ''
  assertApiConnection(revision, apiKey)
  const serverIds = new Map<string, string>()
  // 停止生成立即生效；上传本身不取消（输入框与其他消息可能共用同一任务），完成后照常写回 serverId
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  const uploads = Promise.allSettled(
    request.question.files.map(async (file) => {
      const serverId = await ensureServerId(apiKey, file, scope, revision)
      if (serverId) {
        serverIds.set(file.id, serverId)
      }
    })
  )
  void uploads.then(() => {
    if (epoch === historyEpoch && useSettings.getState().apiConnectionRevision === revision) {
      saveServerIds(sessionId, serverIds, scope)
    }
  })
  const results = await Promise.race([uploads, aborted])
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) {
    throw failed.reason
  }

  const pending = new Map<string, FileAttachment>()
  for (const [user] of getContextRounds(request.history).toReversed()) {
    for (const file of user.files) {
      if (!usableServerId(file, scope) && !serverIds.has(file.id) && !pending.has(file.id)) {
        pending.set(file.id, file)
      }
    }
  }
  for (const file of pending.values()) {
    signal.throwIfAborted()
    try {
      const serverId = await Promise.race([ensureServerId(apiKey, file, scope, revision), aborted])
      if (serverId && useSettings.getState().apiConnectionRevision === revision) {
        serverIds.set(file.id, serverId)
        saveServerIds(sessionId, new Map([[file.id, serverId]]), scope)
      }
    } catch {
      signal.throwIfAborted()
    }
  }

  // 请求只携带当前供应商可识别的 file_id，历史记录仍保留原值和原件。
  const session = getSession(sessionId)
  const resolve = <T extends Message>(message: T): T => {
    const saved = (session?.messages.find((item) => item.id === message.id) as T | undefined) ?? message
    return saved.role === 'user'
      ? { ...saved, files: saved.files.map((file) => ({ ...file, serverId: usableServerId(file, scope) })) }
      : saved
  }
  return {
    history: request.history.map(resolve),
    question: resolve(request.question),
    prefix: request.prefix,
  }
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
 * 只处理真正超限的图（未超限 shrinkOversizeImage 会原样返回），正常图片不受影响。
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
  return true
}

const reuploadUnsupportedImages = async (
  sessionId: string,
  error: unknown
): Promise<boolean> => {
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
const streamReply = async (sessionId: string, initial: AssistantMessage, request: Request) => {
  const revision = useSettings.getState().apiConnectionRevision
  const controller = new AbortController()
  if (!getSession(sessionId)?.title) {
    titleRequests.add(controller)
  }
  set((state) => ({ streaming: { ...state.streaming, [sessionId]: controller } }))
  let reply = initial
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
  /** 动画帧被浏览器节流/暂停时，用 250ms 定时兜底，避免生成期间完全不出字 */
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
        const prepared = await prepareFiles(sessionId, request, controller.signal, revision)
        preparing = false
        assertApiConnection(revision)
        // 附件就绪后获取本轮信息；续写沿用原回答快照，重新生成的快照独立保存。
        const latestReminder = prepared.prefix
          ? prepared.prefix.latestReminder
          : createLatestReminder(useSettings.getState())
        reply = { ...reply, latestReminder }
        updateReply(sessionId, reply)
        persist(sessionId)
        // 上下文接近上限时先整理，避免这一条被服务端直接拒绝；失败就照常发送。
        const overHardLimit = () => {
          const current = getSession(sessionId)
          return Boolean(
            current &&
              Math.max(getContextUsage(current).usedTokens, getActualInputTokens(sessionId) ?? 0) +
                estimateTokens(prepared.question.content) >
                AUTO_MEMORY_HARD_TOKENS
          )
        }
        // 不强制替用户整理：超过安全线时只拦下这一条，提示去记忆面板手动整理。
        if (overHardLimit()) {
          throw new ApiError('protocol', { key: 'contextNeedManualCompact' })
        }
        const currentSession = getSession(sessionId)
        const folded = new Set(currentSession?.memory?.foldedIds ?? [])
        const requestImages = selectRequestImages(
          getContextRounds(prepared.history),
          prepared.question,
          useSettings.getState().historyImageMode,
          folded
        )
        {
          // 记录「本次请求实际带上/被跳过」的历史图片数，历史图片补传失败时会静默跳过，诊断需要这个数字
          let included = 0
          const files = [
            ...prepared.question.files,
            ...prepared.history.flatMap((message) => (message.role === 'user' ? message.files : [])),
          ]
          for (const id of requestImages) {
            const file = files.find((item) => item.id === id)
            if (file?.serverId) {
              included += 1
            }
          }
          const skippedImages = requestImages.size - included
          recordRequestImageStats({ imagesIncluded: included, imagesSkipped: skippedImages })
          if (skippedImages > 0) {
            void import('../diagnostics.js').then(({ recordDiagnostic }) =>
              recordDiagnostic('warn', `history-images-skipped=${skippedImages}`)
            )
            // 以前这里静默丢图：模型看不到图、用户只看到「不认图」。至少要让用户知道。
            void import('../attachments.js').then(({ emitUploadNotice }) =>
              emitUploadNotice({
                type: 'error',
                key: 'historyImagesSkipped',
                params: { count: String(skippedImages) },
              })
            )
          }
        }
        const baseMessages = request.group
          ? toGroupRequestMessages(prepared.history, latestReminder, folded, requestImages)
          : toRequestMessages(
              prepared.history,
              prepared.question,
              prepared.prefix,
              initial.thinking ?? false,
              latestReminder,
              folded,
              requestImages
            )
        const cardIdForBook =
          initial.cardId ??
          (currentSession?.groupCardIds?.length
            ? undefined
            : (currentSession?.cardId === undefined
                ? useSettings.getState().roleplay.activeCardId
                : currentSession.cardId))
        const bookCards = currentSession?.groupCardIds?.length
          ? currentSession.groupCardIds
              .map((id) => loadCards().find((card) => card.id === id))
              .filter((card): card is NonNullable<typeof card> => Boolean(card))
          : cardIdForBook
            ? [loadCards().find((card) => card.id === cardIdForBook)].filter(
                (card): card is NonNullable<typeof card> => Boolean(card)
              )
            : []
        const cardBookEntries: WorldbookEntry[] = bookCards.flatMap((card) =>
          card.characterBook.map((entry, index) => ({
            id: `card:${card.id}:${index}`,
            name: entry.name,
            keys: entry.keys,
            secondaryKeys: entry.secondaryKeys,
            content: entry.content,
            enabled: entry.enabled,
            constant: entry.constant,
            order: entry.order,
            priority: entry.priority,
            wholeWord: false,
            caseSensitive: false,
            source: `card:${card.id}` as const,
            createdAt: card.createdAt,
          }))
        )
        const worldbookSelection = useSettings.getState().worldbookEnabled
          ? buildWorldbookSelection(
              prepared.history,
              prepared.question,
              cardBookEntries,
              6000,
              2,
              currentSession?.worldbookBookIds
            )
          : { prompt: '', matches: [], usedChars: 0, skipped: 0 }
        const worldbook = worldbookSelection.prompt
        const depthNotes = [
          ...(currentSession?.authorNote?.trim() && currentSession.authorNotePosition === 'chat'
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
        // 本轮带图时明确告诉模型「先读图再继续」：长对话/角色卡场景下模型容易忽略图片内容
        const questionImageCount = prepared.question.files.filter((file) => file.isImage).length
        const tailNotes: string[] = []
        if ((currentSession?.replyMinChars ?? 0) > 0) {
          tailNotes.push(
            `（本场要求：回复不少于 ${currentSession?.replyMinChars} 个汉字，直接写角色/剧情内容，不要声明长度，也不需要回应本条括号内容。）`
          )
        }
        if (questionImageCount > 0) {
          tailNotes.push(translate('imagePromptHint', { count: questionImageCount }))
        }
        const tailNote = tailNotes.join('\n\n')
        const requestMessages =
          tailNote !== ''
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
          currentSession?.worldbookPosition === 'chat' ? '' : worldbook
        )
        const reactionText =
          '【反应】你是群聊里的旁观者，本轮没有被点名。只用一句很短的话表达反应（可以吃醋、吐槽、关心或沉默），不要替别人说话，不要长篇。'
        const formatInstruction = formatPresetInstruction(getFormatPresetForSession(sessionId))
        const segments =
          request.reaction
            ? [...baseSegments, { id: 'reaction', order: 95, text: reactionText }]
            : baseSegments
        const finalSegments = formatInstruction
          ? [...segments, { id: 'format-preset', order: 88, text: formatInstruction }]
          : segments
        const system = assemblePrompt(finalSegments)
        recordPromptFingerprint(finalSegments, requestMessages)
        usePromptDebug.getState().save({
          sessionId,
          system,
          segments: segments.map((segment) => ({
            ...segment,
            tokens: estimateTokens(segment.text),
          })),
          messages,
          latestReminder,
          worldbook,
          worldbookMatches: worldbookSelection.matches,
          worldbookUsedChars: worldbookSelection.usedChars,
          worldbookSkipped: worldbookSelection.skipped,
          foldedRounds: folded.size,
          activeRounds: currentSession ? getContextUsage(currentSession).rounds : 0,
          at: Date.now(),
        })
        const settings = useSettings.getState()
        const events = streamMessage(
          settings.apiKey ?? '',
          buildChatRequest({
            // 只有官方地址才发 DeepSeek 扩展字段；第三方网关会直接判"参数无效"
            official: !settings.apiOrigin,
            model: initial.model ?? DEFAULT_MODEL,
            system,
            messages: requestMessages,
            thinking: initial.thinking ?? false,
            effort: settings.thinkingEffort,
            safety: settings.safety,
            search: initial.search ?? false,
            wantsTitle: titleRequests.has(controller),
          }),
          controller.signal,
          revision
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
        break
      } catch (error) {
        if (controller.signal.aborted) {
          reply = settleReply(reply, 'stopped', Date.now())
          break
        }
        if (preparing) {
          reply = settleReply(reply, 'error', Date.now(), {
            kind: 'upload',
            message: '',
            localMessage: describeUploadError(error),
            retryable: isRetryableApiError(error),
          })
          break
        }
        // 附件失效：重新补传后重发。收到过内容块（含丢弃的客户端工具）后不自动重发。
        if (
          attempt < FILE_RETRY_LIMIT &&
          !receivedContent &&
          (await reuploadOversizeImages(sessionId, error) ||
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
              (isOversizeImageMessage(error.message)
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
    updateReply(sessionId, reply)
    set((state) => ({
      streaming: Object.fromEntries(
        Object.entries(state.streaming).filter(([id]) => id !== sessionId)
      ),
    }))
    persist(sessionId)
    // 记一条费用明细：聊天回复（含标题生成）按官方价估算
    if (reply.usage) {
      recordActualInputTokens(
        sessionId,
        (reply.usage.input_tokens ?? 0) +
          (reply.usage.cache_creation_input_tokens ?? 0) +
          (reply.usage.cache_read_input_tokens ?? 0)
      )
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
export const setSessionCard = (
  sessionId: string,
  cardId: string | null | undefined
) => {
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
  const { apiKey, apiConnectionRevision: revision } = useSettings.getState()
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const cached = getSession(sessionId)
  const session = cached ?? (await db.loadSession(sessionId))
  if (!session) {
    return false
  }
  assertApiConnection(revision, apiKey)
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
  const { apiKey, apiConnectionRevision: revision } = useSettings.getState()
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const cached = getSession(sessionId)
  const session = cached ?? (await db.loadSession(sessionId))
  if (!session) {
    return null
  }
  assertApiConnection(revision, apiKey)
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
export const seedImportedSessionMemory = async (
  sessionId: string
): Promise<{ chunks: number }> => {
  const { apiKey, locale, apiConnectionRevision: revision } = useSettings.getState()
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const cached = getSession(sessionId)
  const session = cached ?? (await db.loadSession(sessionId))
  if (!session) {
    throw new MemoryCompactError('no-session')
  }
  assertApiConnection(revision, apiKey)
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
