import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { toSessionSummary, type Session, type SessionSummary } from './types.js'
import { deleteNativeSession, mirrorSessionSoon } from './nativeStore.js'
import { importedAttachmentState } from './history/attachmentState.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 11

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除会话时通过索引判断原件是否仍被引用。 */
type StoredSessionSummary = SessionSummary & { fileIds: string[] }

interface ChatDB extends DBSchema {
  /** 当前使用的会话，界面读写都在这里 */
  sessions: { key: string; value: Session }
  sessionSummaries: {
    key: string
    value: StoredSessionSummary
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中会话与原件只写入这两个存储，`sessions` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  sessionsStaging: { key: string; value: Session }
  filesStaging: { key: string; value: StoredFile }
}

let dbPromise: Promise<IDBPDatabase<ChatDB>> | null = null

const storedSummary = (session: Session): StoredSessionSummary => ({
  ...toSessionSummary(session),
  fileIds: [
    ...new Set(
      session.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

/**
 * 本地有没有过对话的标记（localStorage）。用来区分「新用户」和
 * 「列表突然变空」：后者提示恢复，而不是静默显示欢迎页。
 */
const HAS_DATA_KEY = 'yejian:has-chat-data'

export const markHasChatData = () => {
  try {
    localStorage.setItem(HAS_DATA_KEY, '1')
  } catch {
    // 存储不可用时忽略
  }
}

export const clearHasChatData = () => {
  try {
    localStorage.removeItem(HAS_DATA_KEY)
  } catch {
    // 存储不可用时忽略
  }
}

export const hasChatDataMarker = (): boolean => {
  try {
    return localStorage.getItem(HAS_DATA_KEY) === '1'
  } catch {
    return false
  }
}

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
const resetDb = () => {
  dbPromise = null
}

const openDatabase = () =>
  openDB<ChatDB>(typeof location !== 'undefined' && location.protocol === 'file:' ? 'yejian-file-new' : 'yejian', DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of ['sessions', 'files', 'sessionsStaging', 'filesStaging'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('sessionSummaries')
        ? tx.objectStore('sessionSummaries')
        : db.createObjectStore('sessionSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
    },
  })
    .then((db) => {
      /*
       * 连接可能被浏览器/WebView 关掉：系统清理网页存储、WebView 重启、其它上下文升级数据库时都会发生。
       * 以前这里不处理，连接一关就永远复用一个已关闭的 IDBDatabase，之后所有读写都报
       * InvalidStateError: The database connection is closing，直到整页刷新为止。
       */
      db.addEventListener('close', resetDb)
      db.addEventListener('versionchange', () => {
        resetDb()
        try {
          db.close()
        } catch {
          // 已经关闭
        }
      })
      return db
    })
    .catch((error: unknown) => {
      // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
      resetDb()
      throw error
    })

const getDB = () => (dbPromise ??= openDatabase())

/** 连接已被关闭/中止的典型错误；这种可以重开一次再试，不用整页刷新。 */
const isConnectionClosed = (error: unknown): boolean =>
  error instanceof DOMException
    ? error.name === 'InvalidStateError' || error.name === 'AbortError'
    : false

/** 事务因连接关闭而失败时，丢弃旧连接、重开一次再执行；只重试一次避免掩盖真实存储错误。 */
const withConnectionRetry = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (error) {
    if (!isConnectionClosed(error)) {
      throw error
    }
    resetDb()
    return run()
  }
}

export const loadSessionSummaries = (): Promise<SessionSummary[]> =>
  withConnectionRetry(async () =>
    (await (await getDB()).getAll('sessionSummaries'))
      .map(toSessionSummary)
      .filter((summary) => !summary.deletedAt)
  )

export const loadSession = (id: string): Promise<Session | undefined> =>
  withConnectionRetry(async () => (await getDB()).get('sessions', id))

/** 读取全部会话（本机自动备份用；数据量大，调用方自己控制频率） */
export const loadAllSessions = (): Promise<Session[]> =>
  withConnectionRetry(async () =>
    (await getDB()).getAll('sessions').then((sessions) =>
      sessions.filter((session) => !session.deletedAt)
    )
  )

export const saveSession = (session: Session, files: StoredFile[] = []): Promise<void> =>
  withConnectionRetry(() => saveSessionOnce(session, files)).then(() => {
    mirrorSessionSoon(session)
  })

const saveSessionOnce = async (session: Session, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(session)
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('sessions').put(session)
        await tx.objectStore('sessionSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
  markHasChatData()
}

/** 未打开的会话也可重命名，只读取该会话，原子更新详情和列表。 */
export const renameSession = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.title = title
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的会话也可置顶，只读取该会话，原子更新详情和列表。 */
export const setSessionPinned = async (
  id: string,
  pinned: boolean,
  pinnedAt: number | undefined
): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const sessions = tx.objectStore('sessions')
        const session = await sessions.get(id)
        if (session) {
          session.pinned = pinned
          session.pinnedAt = pinnedAt
          await sessions.put(session)
          await tx.objectStore('sessionSummaries').put(storedSummary(session))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 用 sessions store 重建列表索引（summaries 丢失/为空时的自愈）。返回重建条数。 */
export const rebuildSessionSummaries = (): Promise<number> =>
  withConnectionRetry(async () => {
    const db = await getDB()
    const tx = db.transaction(['sessions', 'sessionSummaries'], 'readwrite')
    const sessions = await tx.objectStore('sessions').getAll()
    const summaries = tx.objectStore('sessionSummaries')
    let active = 0
    for (const session of sessions) {
      if (session.deletedAt) {
        continue
      }
      active += 1
      await summaries.put(storedSummary(session))
    }
    await tx.done
    return active
  })

/** 诊断用：正式会话条数 vs 列表索引条数 */
export const countLocalSessions = (): Promise<{ sessions: number; summaries: number }> =>
  withConnectionRetry(async () => {
    const db = await getDB()
    const [sessions, summaries] = await Promise.all([
      db.count('sessions'),
      db.count('sessionSummaries'),
    ])
    return { sessions, summaries }
  })

/** 软删除：标记进入回收站，保留会话与附件，可恢复 */
export const trashSession = async (sessionId: string): Promise<void> => {
  const db = await getDB()
  const tx = db.transaction(['sessions', 'sessionSummaries'], 'readwrite')
  const session = await tx.objectStore('sessions').get(sessionId)
  if (!session) {
    await tx.done
    return
  }
  const at = Date.now()
  await tx.objectStore('sessions').put({ ...session, deletedAt: at })
  const summary = await tx.objectStore('sessionSummaries').get(sessionId)
  if (summary) {
    await tx.objectStore('sessionSummaries').put({ ...summary, deletedAt: at })
  }
  await tx.done
}

/** 回收站保留天数（与角色卡等统一） */
export const TRASH_RETENTION_DAYS = 7
const TRASH_MAX_AGE_MS = TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000

/** 彻底删除超过保留期的会话 */
export const purgeExpiredTrashedSessions = async (): Promise<number> => {
  const sessions = await (await getDB()).getAll('sessions')
  const expired = sessions.filter(
    (session) => session.deletedAt && Date.now() - session.deletedAt > TRASH_MAX_AGE_MS
  )
  for (const session of expired) {
    await deleteSession(session.id)
  }
  return expired.length
}

/** 读取回收站里的会话（只返回列表需要的信息） */
export const loadTrashedSessions = async (): Promise<
  { id: string; title: string; deletedAt: number; createdAt: number; messageCount: number }[]
> => {
  const sessions = await (await getDB()).getAll('sessions')
  return sessions
    .filter((session) => session.deletedAt && Date.now() - session.deletedAt <= TRASH_MAX_AGE_MS)
    .sort((left, right) => (right.deletedAt ?? 0) - (left.deletedAt ?? 0))
    .map((session) => ({
      id: session.id,
      title: session.title,
      deletedAt: session.deletedAt ?? 0,
      createdAt: session.createdAt,
      messageCount: session.messages.length,
    }))
}

/** 从回收站恢复 */
export const restoreTrashedSession = async (sessionId: string): Promise<void> => {
  const db = await getDB()
  const tx = db.transaction(['sessions', 'sessionSummaries'], 'readwrite')
  const session = await tx.objectStore('sessions').get(sessionId)
  if (session) {
    const rest = { ...session }
    Reflect.deleteProperty(rest, 'deletedAt')
    await tx.objectStore('sessions').put(rest)
  }
  const summary = await tx.objectStore('sessionSummaries').get(sessionId)
  if (summary) {
    const rest = { ...summary }
    Reflect.deleteProperty(rest, 'deletedAt')
    await tx.objectStore('sessionSummaries').put(rest)
  }
  await tx.done
}

/** 记忆整理「后悔药」的标题前缀：历史列表里一眼认出，也能被搜索命中 */
export const SESSION_BACKUP_TITLE_PREFIX = '【备份】'

/**
 * 记忆整理前给源会话留一份完整快照（DS-Lite v0.9.57 的「后悔药」做法）：
 * 新会话是源会话的深拷贝，只保留最近一份；整理失败时用户可打开备份继续。
 * 失败（存储满等）由调用方兜底，不阻断整理本身。
 */
export const createSessionBackup = async (source: Session): Promise<void> => {
  const now = Date.now()
  const backup: Session = JSON.parse(JSON.stringify(source))
  backup.id = `backup-${source.id.slice(0, 12)}-${now.toString(36)}`
  backup.title = `${SESSION_BACKUP_TITLE_PREFIX}${source.title}`
  backup.createdAt = now
  backup.updatedAt = now
  backup.backupOf = source.id
  backup.backupAt = now
  backup.deletedAt = undefined
  backup.pinned = false
  backup.pinnedAt = undefined
  // 分支来源只对原会话有意义；备份自身就是一条完整副本线
  backup.forkedFrom = undefined
  backup.forkedFromTitle = undefined
  backup.forkPoint = undefined
  await saveSession(backup)
  // 只保留最近一份：删掉该源会话更早的备份（deleteSession 只清无引用的附件，不影响源会话原件）
  const previous = (await loadAllSessions()).filter(
    (session) => session.backupOf === source.id && session.id !== backup.id
  )
  for (const old of previous) {
    await deleteSession(old.id)
  }
}

/** 删除会话，仅清理已无会话引用的本地原件；远端文件不删。 */
export const deleteSession = async (sessionId: string): Promise<void> => {
  const tx = (await getDB()).transaction(['sessions', 'sessionSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('sessionSummaries')
        const summary = await summaries.get(sessionId)
        await tx.objectStore('sessions').delete(sessionId)
        await summaries.delete(sessionId)
        for (const id of summary?.fileIds ?? []) {
          if ((await summaries.index('fileIds').count(id)) === 0) {
            await tx.objectStore('files').delete(id)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
  deleteNativeSession(sessionId)
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 统计附件原件的数量与总大小（只读游标，不把 Blob 读进内存） */
export const measureFiles = async (): Promise<{ count: number; bytes: number }> => {
  const tx = (await getDB()).transaction('files')
  let count = 0
  let bytes = 0
  for await (const cursor of tx.store) {
    count += 1
    bytes += cursor.value.blob?.size ?? 0
  }
  await tx.done
  return { count, bytes }
}

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['sessionsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('sessionsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingSession = async (session: Session): Promise<void> => {
  await (await getDB()).add('sessionsStaging', session)
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/**
 * 图片位于会话 JSON 之后；全部读完后回填具体 MIME，并给没有原件的附件标注原因，
 * 让界面显示「未随本次导入」而不是「上传失败」。保留归档给出的 isImage 标识。
 */
export const updateStagingAttachments = async (
  types: ReadonlyMap<string, string>,
  includeImages: boolean
): Promise<{ skipped: number; missing: number }> => {
  const summary = { skipped: 0, missing: 0 }
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      for (let cursor = await tx.store.openCursor(); cursor; cursor = await cursor.continue()) {
        const session = cursor.value
        let changed = false
        for (const message of session.messages) {
          if (message.role !== 'user') {
            continue
          }
          for (const file of message.files) {
            const type = types.get(file.id) ?? ''
            if (file.mimeType !== type) {
              file.mimeType = type
              changed = true
            }
            const state = importedAttachmentState(file.isImage, types.has(file.id), includeImages)
            if (file.localState !== state) {
              if (state === undefined) {
                // 本次真正写入了原件：清掉旧标记（重复导入同一附件时可能还留着）。
                delete file.localState
              } else {
                file.localState = state
                summary[state] += 1
              }
              changed = true
            }
          }
        }
        if (changed) {
          await cursor.update(session)
        }
      }
    })(),
    tx.done,
  ])
  return summary
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换会话、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (): Promise<SessionSummary[]> => {
  const summaries: SessionSummary[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging'],
    'readwrite'
  )
  const move = async (from: 'sessionsStaging' | 'filesStaging', to: 'sessions' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'sessions') {
        await tx.objectStore('sessionSummaries').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'sessions') {
          const summary = storedSummary(cursor.value as Session)
          await tx.objectStore('sessionSummaries').put(summary)
          summaries.push(toSessionSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('sessionsStaging', 'sessions'), move('filesStaging', 'files'), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

export type MergeStagingResult = {
  summaries: SessionSummary[]
  /** 被暂存整体替换的本机会话 id（界面要丢掉对应的详情缓存） */
  replacedIds: string[]
}

/**
 * 导入完成后把暂存合并进正式数据：不清理现有会话/文件，同 id 跳过。
 * 用于「选择性导入/追加合并」，失败时事务整体回滚。
 */
export const mergeStaging = async (
  options?: { replaceExisting?: boolean }
): Promise<MergeStagingResult> => {
  const summaries: SessionSummary[] = []
  const replacedIds: string[] = []
  const tx = (await getDB()).transaction(
    ['sessions', 'sessionSummaries', 'files', 'sessionsStaging', 'filesStaging'],
    'readwrite'
  )
  try {
    const sessions = tx.objectStore('sessions')
    const summariesStore = tx.objectStore('sessionSummaries')
    for (let cursor = await tx.objectStore('sessionsStaging').openCursor(); cursor; cursor = await cursor.continue()) {
      const session = cursor.value as Session
      const existing = await sessions.get(session.id)
      // 普通追加导入（自动备份/热备份）保留本机同 id 记录；「合并到同名对话」已经把
      // 合并结果写进暂存，需要整体替换本机记录。
      if (existing && !options?.replaceExisting) {
        continue
      }
      if (existing) {
        replacedIds.push(session.id)
      }
      await sessions.put(session)
      const summary = storedSummary(session)
      await summariesStore.put(summary)
      summaries.push(toSessionSummary(summary))
    }
    const files = tx.objectStore('files')
    for (let cursor = await tx.objectStore('filesStaging').openCursor(); cursor; cursor = await cursor.continue()) {
      const file = cursor.value
      if (!(await files.get(file.id))) {
        await files.put(file)
      }
    }
    await tx.objectStore('sessionsStaging').clear()
    await tx.objectStore('filesStaging').clear()
    await tx.done
  } catch (error) {
    abortTransaction(tx)
    throw error
  }
  return { summaries, replacedIds }
}

/** 读取本次导入暂存里的全部会话（导入完成后、合并进正式数据前改写用）。 */
export const loadStagingSessions = (): Promise<Session[]> =>
  withConnectionRetry(async () => (await getDB()).getAll('sessionsStaging'))

/** 整体替换暂存会话：作为新对话导入时换 id/标题，用一份新列表覆盖旧暂存。 */
export const replaceStagingSessions = async (sessions: Session[]): Promise<void> => {
  const tx = (await getDB()).transaction('sessionsStaging', 'readwrite')
  try {
    await tx.store.clear()
    for (const session of sessions) {
      await tx.store.put(session)
    }
    await tx.done
  } catch (error) {
    abortTransaction(tx)
    throw error
  }
}

/** 本地存储失败不打断对话，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}
