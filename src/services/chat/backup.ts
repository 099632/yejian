import { formatDate } from '../../utils/format.js'
import { createId } from '../../utils/id.js'
import * as db from './db.js'
import { logAction, recordDiagnostic } from '../diagnostics.js'
import {
  mergeSessionMessages,
  titleKeys,
  uniqueSessionTitle,
  type HistoryImportMode,
} from './history/importMerge.js'
import { pushSessionSnapshotTrash } from '../trash.js'
import { mergeHistory, trashAllSessions, useChatStore } from './store.js'
import type { Session } from './types.js'

export { BackupError } from './history/errors.js'
export type { HistoryImportMode }

// 导入、导出与全部删除串行处理，避免读取归档时数据被清空或两个替换事务交错。
let backupQueue: Promise<unknown> = Promise.resolve()

const enqueueBackup = <T>(run: () => Promise<T>): Promise<T> => {
  const task = backupQueue.then(run)
  backupQueue = task.catch(() => {})
  return task
}

const backupFileName = (date: Date) => `deepseek_data-${formatDate(date)}.zip`

/** 导出为历史会话导出格式的 ZIP，可再次导入。 */
export const exportHistory = (): Promise<{ name: string; blob: Blob }> =>
  enqueueBackup(async () => {
    // 列表和已加载内容保留导出开始时的快照；未打开的会话逐条读取，不填满详情缓存。
    const { sessions, sessionCache } = useChatStore.getState()
    async function* readSessions(): AsyncGenerator<Session> {
      for (const summary of sessions) {
        const session = Object.hasOwn(sessionCache, summary.id)
          ? sessionCache[summary.id]
          : await db.loadSession(summary.id)
        if (!session) {
          throw new Error(`History session disappeared during export: ${summary.id}`)
        }
        // 详情读取期间可能重命名，归档标题与开始时的列表保持一致。
        yield { ...session, ...summary }
      }
    }
    const { exportArchive } = await import('./history/exportArchive.js')
    const { buildSettingsSnapshot } = await import('../settingsTransfer.js')
    const now = new Date()
    // 完整备份：聊天 + 附件 + 设置/角色卡/世界书/人设，全部放进同一个 ZIP
    const { collectKnowledgeBundle } = await import('../knowledge/transfer.js')
    const extras = [
      {
        name: 'yejian/settings.json',
        blob: new Blob([JSON.stringify(buildSettingsSnapshot(), null, 2)], {
          type: 'application/json',
        }),
      },
      {
        name: 'yejian/knowledge.json',
        blob: new Blob([JSON.stringify(await collectKnowledgeBundle(), null, 2)], {
          type: 'application/json',
        }),
      },
    ]
    const blob = await exportArchive(readSessions(), extras)
    return { name: backupFileName(now), blob }
  })

/** 本次导入新增的独立对话（new 模式或 merge 模式下本机没有的会话）。 */
export type ImportedConversation = {
  id: string
  title: string
  messageCount: number
}

/** 合并进本机已有对话的结果。 */
export type MergedConversation = {
  id: string
  title: string
  /** 并入的新消息条数 */
  added: number
  /** 因父消息缺失/另一条主线跳过的消息条数 */
  skipped: number
  /** 合并前快照的回收站 id；null 表示会话过大或存储不足，未保存快照 */
  snapshotId: string | null
}

export type HistoryImportResult = {
  mode: HistoryImportMode
  created: ImportedConversation[]
  merged: MergedConversation[]
}

export type HistoryImportOptions = {
  selectedIds?: string[]
  includeImages?: boolean
  /** new：每条会话生成新 id 作为独立新对话（界面默认）；merge：同 id 的会话并入本机 */
  mode?: HistoryImportMode
  /** 导入过程中按会话覆盖模式：同名冲突时用户可以逐条选择合并/新开 */
  modeBySession?: Record<string, HistoryImportMode>
  /** 合并前是否把目标会话快照写进回收站；本机备份恢复不写，避免批量占满回收站 */
  snapshot?: boolean
  onProgress?: (progress: { done: number; total?: number; files: number }) => void
}

const KNOWLEDGE_PATH = 'yejian/knowledge.json'

/** 完整 ZIP 里的知识库单独一包；读不到就跳过，不影响会话导入 */
const importKnowledgeFromArchive = async (file: File): Promise<number> => {
  try {
    const { readArchive, readEntry } = await import('./history/zipReader.js')
    const { importKnowledgeBundleData } = await import('../knowledge/transfer.js')
    for await (const entry of readArchive(file, { onlyPaths: new Set([KNOWLEDGE_PATH]) })) {
      const raw: unknown = JSON.parse(await (await readEntry(entry)).text())
      return await importKnowledgeBundleData(raw)
    }
  } catch (error) {
    recordDiagnostic(
      'error',
      `knowledge-import failed: ${error instanceof Error ? error.message : String(error)}`
    )
  }
  return 0
}

/**
 * 确认覆盖后调用：先检查 ZIP 格式与版本，校验失败时保留正在生成的回答；
 * 通过后从 ZIP 流式写入暂存，成功才替换原有会话与图片原件。
 *
 * - new：暂存里的每条会话换新 id、标题重名加后缀，再追加进本机（本机同 id 不受影响）；
 * - merge：本机已有同 id 的会话按消息 id 求并集并入，合并前先把原会话快照写进回收站。
 *
 * 返回本次导入/合并的明细，供界面明确告诉用户「导入到了哪个对话」。
 */
export const importHistory = (
  file: File,
  options: HistoryImportOptions = {}
): Promise<HistoryImportResult> => {
  const {
    selectedIds,
    includeImages = true,
    mode = 'merge',
    modeBySession,
    snapshot = true,
    onProgress,
  } = options
  return enqueueBackup(async () => {
    const { checkArchiveFormat, importArchive } = await import('./history/importArchive.js')
    logAction(
      'import-apply start',
      `size=${file.size} mode=${mode} selected=${selectedIds?.length ?? 'all'} images=${includeImages ? 'yes' : 'no'}`
    )
    const created: ImportedConversation[] = []
    const merged: MergedConversation[] = []
    try {
      await checkArchiveFormat(file)
      await mergeHistory(
        async () => {
          await importArchive(
            file,
            selectedIds ? new Set(selectedIds) : undefined,
            includeImages,
            onProgress
          )
          const staged = await db.loadStagingSessions()
          if (staged.length === 0) {
            return
          }
          const existingSummaries = await db.loadSessionSummaries()
          const taken = titleKeys(existingSummaries.map((summary) => summary.title))
          // 新 id 预先分配好，跨会话的 IF 来源（forkedFrom）才能一起改写。
          const idMap = new Map<string, string>()
          const effectiveMode = (session: Session) => modeBySession?.[session.id] ?? mode
          for (const session of staged) {
            if (effectiveMode(session) === 'new') {
              idMap.set(session.id, createId())
              continue
            }
            // 合并模式下，本机同 id 但已在回收站的会话也要换新 id，否则合并结果会被跳过。
            const existing = await db.loadSession(session.id)
            if (existing?.deletedAt) {
              idMap.set(session.id, createId())
            }
          }
          const remap = (id: string | undefined) =>
            id === undefined ? undefined : (idMap.get(id) ?? id)
          const ordered = [...staged].sort(
            (left, right) => left.updatedAt - right.updatedAt || left.id.localeCompare(right.id)
          )
          const next: Session[] = []
          for (const session of ordered) {
            if (effectiveMode(session) === 'merge') {
              const existing = await db.loadSession(session.id)
              if (existing && !existing.deletedAt) {
                const stats = mergeSessionMessages(existing, session)
                const title = stats.session.title || session.title || '未命名对话'
                const snapshotId = snapshot
                  ? pushSessionSnapshotTrash(title, existing, `合并导入 ${title}`)
                  : null
                next.push(stats.session)
                merged.push({
                  id: existing.id,
                  title,
                  added: stats.added,
                  skipped: stats.skipped,
                  snapshotId,
                })
                logAction(
                  'import-merge',
                  `target=${existing.id} added=${stats.added} skipped=${stats.skipped} snapshot=${snapshotId ?? 'none'} titleLen=${title.length}`
                )
                continue
              }
            }
            const id = idMap.get(session.id) ?? session.id
            const title = uniqueSessionTitle(session.title, taken)
            if (title.trim()) {
              taken.add(title.trim())
            }
            next.push({ ...session, id, title, forkedFrom: remap(session.forkedFrom) })
            created.push({ id, title, messageCount: session.messages.length })
            logAction(
              'import-new',
              `archive=${session.id} id=${id} titleLen=${title.length} messages=${session.messages.length} forkedFrom=${remap(session.forkedFrom) ?? 'none'}`
            )
          }
          await db.replaceStagingSessions(next)
        },
        { replaceExisting: mode === 'merge' }
      )
      const knowledgeScopes = await importKnowledgeFromArchive(file)
      logAction(
        'import-apply done',
        `mode=${mode} created=${created.length} merged=${merged.length} addedMessages=${merged.reduce((total, row) => total + row.added, 0)} snapshots=${merged.filter((row) => Boolean(row.snapshotId)).length} knowledge=${knowledgeScopes}`
      )
      return { mode, created, merged }
    } catch (error) {
      // 导入失败的最终原因（含 UI 层没有捕获到的错误）必须进诊断日志，方便下次定位。
      recordDiagnostic(
        'error',
        `import-apply failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined
      )
      throw error
    }
  })
}

/**
 * 预加载导入/导出用的异步 chunk：页面打开后先拉一次，
 * 避免用户停留期间站点更新、旧 chunk 被清理后再点导入时出现 Loading chunk failed。
 */
export const preloadHistoryModules = () => {
  window.setTimeout(() => {
    void import('./history/importArchive.js').catch(() => {})
    void import('./history/exportArchive.js').catch(() => {})
  }, 4000)
}

/** 按选择导出部分会话；仍是同一套官方 ZIP 结构，可再次导入。 */
export const exportSelectedHistory = (
  sessionIds: string[]
): Promise<{ name: string; blob: Blob }> =>
  enqueueBackup(async () => {
    const wanted = new Set(sessionIds)
    const { sessions, sessionCache } = useChatStore.getState()
    const selected = sessions.filter((summary) => wanted.has(summary.id))
    async function* readSessions(): AsyncGenerator<Session> {
      for (const summary of selected) {
        const session = Object.hasOwn(sessionCache, summary.id)
          ? sessionCache[summary.id]
          : await db.loadSession(summary.id)
        if (!session) {
          throw new Error(`History session disappeared during export: ${summary.id}`)
        }
        yield { ...session, ...summary }
      }
    }
    const { exportArchive } = await import('./history/exportArchive.js')
    const now = new Date()
    const blob = await exportArchive(readSessions())
    return { name: backupFileName(now), blob }
  })

/** 只导出当前这一段对话，仍使用可再次导入的官方 ZIP 结构。 */
export const exportSingleSession = (sessionId: string): Promise<{ name: string; blob: Blob }> =>
  enqueueBackup(async () => {
    const { sessionCache } = useChatStore.getState()
    const session = Object.hasOwn(sessionCache, sessionId)
      ? sessionCache[sessionId]
      : await db.loadSession(sessionId)
    if (!session) {
      throw new Error(`Session ${sessionId} is missing`)
    }
    const { exportArchive } = await import('./history/exportArchive.js')
    const blob = await exportArchive([session])
    const safe = (session.title || '对话').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 40)
    return { name: `yejian-chat-${safe}-${formatDate(new Date())}.zip`, blob }
  })

/** 只扫描 ZIP 里的会话清单，不写库；供导入前勾选 */
export const scanHistory = async (
  file: File,
  progress?: Parameters<(typeof import('./history/importArchive.js'))['scanArchive']>[1]
) => {
  logAction('import-scan', `size=${file.size}`)
  const { scanArchive } = await import('./history/importArchive.js')
  const rows = await scanArchive(file, progress)
  logAction('import-scan', `sessions=${rows.length}`)
  return rows
}

/** 确认删除后调用：把全部会话移进回收站（可恢复），保留 API Key 和其他设置。 */
export const clearHistory = (): Promise<void> =>
  enqueueBackup(async () => {
    await trashAllSessions()
  })
