import * as db from '../db.js'
import { logAction, recordDiagnostic } from '../../diagnostics.js'
import { BackupError, fail } from './errors.js'
import type { SessionIndexEntry } from './format.js'
import {
  INDEX_PATH,
  INTEGRITY_PATH,
  MANIFEST_PATH,
  USER_PATH,
  YJ_META_PATH,
  parseSessionFilesPath,
  parseSessionPath,
} from './paths.js'
import { checkManifest, readSessionFile, readSessionIndex } from './schema.js'
import { sha256Hex } from '../../../utils/sha256.js'
import { toLocalSession } from './toLocal.js'
import type { Session } from '../types.js'
import {
  ArchiveError,
  isZipFile,
  readArchive,
  readEntry,
  skipEntry,
  type ArchiveEntry,
} from './zipReader.js'

/** 从原件字节补充图片 MIME；无法识别时为空字符串，图片身份仍由归档的 is_image 决定。 */
const imageType = (bytes: Uint8Array): string => {
  const startsWith = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte)
  const header = new TextDecoder('ascii').decode(bytes.subarray(0, 12))
  if (startsWith(0xff, 0xd8, 0xff)) {
    return 'image/jpeg'
  }
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
    return 'image/png'
  }
  if (header.startsWith('GIF87a') || header.startsWith('GIF89a')) {
    return 'image/gif'
  }
  if (header.startsWith('RIFF') && header.slice(8, 12) === 'WEBP') {
    return 'image/webp'
  }
  if (startsWith(0x42, 0x4d)) {
    return 'image/bmp'
  }
  if (startsWith(0x49, 0x49, 0x2a, 0) || startsWith(0x4d, 0x4d, 0, 0x2a)) {
    return 'image/tiff'
  }
  if (header.slice(4, 8) === 'ftyp' && ['avif', 'avis'].includes(header.slice(8, 12))) {
    return 'image/avif'
  }
  return ''
}

/** 诊断日志只记错误类型与原文，不记聊天内容；会话标题也只记长度。 */
const describe = (error: unknown) =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error)

const stackOf = (error: unknown) => (error instanceof Error ? error.stack : undefined)

type IntegrityMap = Record<string, string>

/** 读 ZIP 里的完整性清单；老备份没有就返回 null，保持向后兼容。 */
const readIntegrity = async (file: File): Promise<IntegrityMap | null> => {
  for await (const entry of readArchive(file, { onlyPaths: new Set([INTEGRITY_PATH]) })) {
    try {
      const raw: unknown = JSON.parse(await (await readEntry(entry)).text())
      if (raw && typeof raw === 'object') {
        const data = raw as Record<string, unknown>
        if (data.algorithm === 'sha256' && data.entries && typeof data.entries === 'object') {
          const entries: IntegrityMap = {}
          for (const [path, value] of Object.entries(data.entries as Record<string, unknown>)) {
            if (typeof value === 'string') {
              entries[path] = value
            }
          }
          return entries
        }
      }
    } catch {
      // 清单坏了按没有处理
    }
  }
  return null
}

const readJson = async (entry: ArchiveEntry, integrity?: IntegrityMap | null): Promise<unknown> => {
  const text = await (await readEntry(entry)).text()
  const expected = integrity?.[entry.path]
  if (expected) {
    const actual = await sha256Hex(text)
    if (actual !== expected) {
      fail('backupCorrupt')
    }
  }
  try {
    return JSON.parse(text)
  } catch {
    return fail('backupInvalidJson')
  }
}

/**
 * 检查 ZIP 格式、manifest 条目及格式版本。
 * manifest 按路径查找（不要求是首个条目）：扫描用的清单快路径本来就不看条目顺序，
 * 导入如果比扫描更严格，就会出现「扫描通过、确认导入却失败」。
 * 校验失败时保留正在生成的回答和现有暂存数据。
 */
export const checkArchiveFormat = async (file: File): Promise<void> => {
  if (!(await isZipFile(file))) {
    fail('backupUnrecognized')
  }
  try {
    for await (const entry of readArchive(file, {
      onlyPaths: new Set([MANIFEST_PATH]),
    })) {
      checkManifest(await readJson(entry))
      return
    }
  } catch (error) {
    throw error instanceof ArchiveError ? new BackupError('backupIncomplete') : error
  }
  fail('backupUnrecognized')
}

export type ArchiveSessionInfo = {
  id: string
  title: string
  updatedAt: number
  messageCount: number
}

/**
 * 只扫描会话清单，不写库、不解压图片；用于导入前勾选。
 * 读取 manifest 和每个 chat_sessions/*.json，坏会话会像正式导入一样报错。
 */
export type ScanProgress = {
  onPlan?: (plan: { entries: number; bytesTotal: number }) => void
  onBytes?: (compressedBytes: number) => void
}

export const scanArchive = async (
  file: File,
  progress?: ScanProgress
): Promise<ArchiveSessionInfo[]> => {
  recordDiagnostic('info', `import-scan start size=${file.size}`)
  if (!(await isZipFile(file))) {
    fail('backupUnrecognized')
  }
  // 优先只读 manifest + chat_session_index.json；大 ZIP 不再为了勾选列表把每个会话
  // JSON 都解压/解析一遍。没有 index 的旧归档再走完整扫描。
  try {
    let manifest = false
    let index: SessionIndexEntry[] | undefined
    for await (const entry of readArchive(file, {
      onlyPaths: new Set([MANIFEST_PATH, INDEX_PATH]),
      onPlan: (plan) => {
        recordDiagnostic('info', `import-scan plan entries=${plan.entries} bytes=${plan.bytesTotal}`)
        progress?.onPlan?.(plan)
      },
      onBytes: progress?.onBytes,
    })) {
      if (entry.path === MANIFEST_PATH) {
        checkManifest(await readJson(entry))
        manifest = true
      } else if (entry.path === INDEX_PATH) {
        index = readSessionIndex(await readJson(entry))
      }
    }
    if (manifest && index && index.length > 0) {
      recordDiagnostic('info', `import-scan fast path sessions=${index.length}`)
      return index
        .map((row) => ({
          id: row.id,
          title: row.title || '未命名对话',
          updatedAt: Date.parse(row.updated_at) || 0,
          messageCount: row.message_count,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    }
  } catch (error) {
    // 没有 index 或 index 损坏时回退到逐会话扫描。
    recordDiagnostic('warn', `import-scan fast-path failed: ${describe(error)}`)
  }
  recordDiagnostic('info', 'import-scan fallback full scan')
  const rows: ArchiveSessionInfo[] = []
  let manifest = false
  try {
    for await (const entry of readArchive(file, {
      onPlan: progress?.onPlan,
      onBytes: progress?.onBytes,
    })) {
      const { path } = entry
      if (!manifest) {
        if (path !== MANIFEST_PATH) {
          fail('backupUnrecognized')
        }
        checkManifest(await readJson(entry))
        manifest = true
        continue
      }
      const sessionId = parseSessionPath(path)
      if (sessionId === null) {
        await skipEntry(entry)
        continue
      }
      const local = toLocalSession(readSessionFile(await readJson(entry)))
      if (local.session.id !== sessionId) {
        fail('backupIncomplete')
      }
      rows.push({
        id: local.session.id,
        title: local.session.title || '未命名对话',
        updatedAt: local.session.updatedAt,
        messageCount: local.session.messages.length,
      })
    }
  } catch (error) {
    throw error instanceof ArchiveError ? new BackupError('backupIncomplete') : error
  }
  if (!manifest || rows.length === 0) {
    fail('backupUnrecognized')
  }
  return rows.sort((a, b) => b.updatedAt - a.updatedAt)
}

/** 夜笺附加元数据（角色绑定、记忆、作者注等）回填到导入会话。 */
const withMeta = (session: Session, meta: Record<string, unknown>): Session => ({
  ...session,
  cardId:
    meta.cardId === null || typeof meta.cardId === 'string'
      ? (meta.cardId as string | null)
      : session.cardId,
  authorNote: typeof meta.authorNote === 'string' ? meta.authorNote : session.authorNote,
  authorNotePosition:
    meta.authorNotePosition === 'system' || meta.authorNotePosition === 'chat'
      ? meta.authorNotePosition
      : session.authorNotePosition,
  authorNoteDepth:
    typeof meta.authorNoteDepth === 'number' ? meta.authorNoteDepth : session.authorNoteDepth,
  continuity:
    meta.continuity && typeof meta.continuity === 'object'
      ? (meta.continuity as Session['continuity'])
      : session.continuity,
  memory:
    meta.memory && typeof meta.memory === 'object'
      ? (meta.memory as Session['memory'])
      : session.memory,
  pinned: meta.pinned === true,
  pinnedAt: typeof meta.pinnedAt === 'number' ? meta.pinnedAt : undefined,
  groupCardIds: Array.isArray(meta.groupCardIds)
    ? meta.groupCardIds.filter((id): id is string => typeof id === 'string')
    : session.groupCardIds,
  groupReactions: typeof meta.groupReactions === 'boolean' ? meta.groupReactions : undefined,
  groupMuted: Array.isArray(meta.groupMuted)
    ? meta.groupMuted.filter((id): id is string => typeof id === 'string')
    : undefined,
  groupTalkativeness:
    meta.groupTalkativeness && typeof meta.groupTalkativeness === 'object'
      ? (meta.groupTalkativeness as Record<string, number>)
      : undefined,
  forkedFrom: typeof meta.forkedFrom === 'string' ? meta.forkedFrom : undefined,
  forkedFromTitle: typeof meta.forkedFromTitle === 'string' ? meta.forkedFromTitle : undefined,
  forkPoint: typeof meta.forkPoint === 'string' ? meta.forkPoint : undefined,
})

const attachmentCount = (session: Session) =>
  session.messages.reduce(
    (total, message) => total + (message.role === 'user' ? message.files.length : 0),
    0
  )

/**
 * 流式导入：manifest → 会话 JSON → index → 图片（也支持任意条目顺序：先 index、
 * 图片与会话交错都能处理）。只读取勾选的会话和要导入的图片，其余条目在读取层直接跳过
 * （不读字节、不校验 CRC）。会话读完立即暂存，只保留图片路径映射；图片全部读完后逐会话
 * 回填 MIME，不改变图片身份。
 *
 * 容错策略：单个会话解析失败或单个条目损坏只跳过并写诊断日志，不影响其余会话；
 * 一个都没导入成功时才把第一个错误抛给界面，让用户看到具体原因。
 * 写入导入暂存存储；调用方负责先清空暂存，成功后替换正式数据，失败时清理暂存。
 */
export type ImportArchiveProgress = {
  done: number
  total?: number
  files: number
  bytesDone?: number
  bytesTotal?: number
}

export const importArchive = async (
  file: File,
  selectedIds?: ReadonlySet<string>,
  includeImages = true,
  onProgress?: (progress: ImportArchiveProgress) => void
): Promise<void> => {
  if (!(await isZipFile(file))) {
    fail('backupUnrecognized')
  }
  const startedAt = Date.now()
  logAction(
    'import-apply begin',
    `size=${file.size} selected=${selectedIds?.size ?? 'all'} images=${includeImages ? 'yes' : 'no'}`
  )
  const imported = new Set<string>()
  const failedIds = new Set<string>()
  let firstError: unknown
  const images = new Map<string, string>()
  /** 已保存的原件：文件 ID → MIME。同一图片出现在多个会话目录时只保存一次。 */
  const stored = new Map<string, string>()
  let index: SessionIndexEntry[] | undefined
  const metaSessions = new Map<string, Record<string, unknown>>()
  let bytesDone = 0
  let bytesTotal = file.size
  let imageErrors = 0
  const unknownPaths = new Set<string>()
  const report = () =>
    onProgress?.({
      done: imported.size,
      total: selectedIds?.size,
      files: stored.size,
      bytesDone,
      bytesTotal,
    })

  /**
   * 决定哪些条目真正读取：未勾选的会话、关闭图片后的附件直接跳过，
   * 不读本地头、不解压、不校验 CRC（与竞品一致，代价是跳过区域损坏不会被发现）。
   * 与本机无关的条目（未知路径）也只记一次日志后跳过，不再让整次导入失败。
   */
  const wanted = (path: string): boolean => {
    if (
      path === MANIFEST_PATH ||
      path === USER_PATH ||
      path === INDEX_PATH ||
      path === YJ_META_PATH
    ) {
      return true
    }
    const sessionId = parseSessionPath(path)
    if (sessionId !== null) {
      return selectedIds === undefined || selectedIds.has(sessionId)
    }
    const filesSessionId = parseSessionFilesPath(path)
    if (filesSessionId !== null) {
      return includeImages && (selectedIds === undefined || selectedIds.has(filesSessionId))
    }
    if (!unknownPaths.has(path) && unknownPaths.size < 5) {
      unknownPaths.add(path)
      recordDiagnostic('warn', `import-apply skip unknown entry ${path.slice(0, 120)}`)
    }
    return false
  }

  const saveImage = async (entry: ArchiveEntry, id: string, integrity?: IntegrityMap | null) => {
    if (!includeImages) {
      // 正常不会走到：关闭图片时 wanted() 已经把附件过滤掉了，这里只兜底。
      await skipEntry(entry)
      return
    }
    if (stored.has(id)) {
      await skipEntry(entry)
      return
    }
    const data = await readEntry(entry)
    const expected = integrity?.[entry.path]
    if (expected) {
      const actual = await sha256Hex(data)
      if (actual !== expected) {
        fail('backupCorrupt')
      }
    }
    const type = imageType(new Uint8Array(await data.slice(0, 16).arrayBuffer()))
    await db.saveStagingFiles([{ id, blob: new Blob([data], { type }) }])
    stored.set(id, type)
    report()
  }

  try {
    // 清单先校验格式版本；manifest 不要求是首个条目（扫描快路径同样不要求）。
    await checkArchiveFormat(file)
    const integrity = await readIntegrity(file)
    for await (const entry of readArchive(file, {
      consume: wanted,
      tolerant: true,
      onEntryError: (path, error) => {
        recordDiagnostic(
          'warn',
          `import-apply skip corrupt entry ${path.slice(0, 120)}: ${describe(error)}`
        )
      },
      onPlan: (plan) => {
        bytesTotal = plan.bytesTotal
        report()
      },
      onBytes: (bytes) => {
        bytesDone += bytes
        report()
      },
    })) {
      const { path } = entry
      if (path === MANIFEST_PATH) {
        await skipEntry(entry)
        continue
      }
      if (path === USER_PATH) {
        // 账号信息（已脱敏）不导入；文件可能缺失。
        await skipEntry(entry)
        continue
      }
      if (path === INDEX_PATH) {
        if (!index) {
          // 索引只用于展示与跳过统计，格式不认识时不阻断导入（会话 JSON 才是数据来源）。
          try {
            index = readSessionIndex(await readJson(entry, integrity))
          } catch (error) {
            recordDiagnostic('warn', `import-apply index ignored: ${describe(error)}`)
          }
        } else {
          await skipEntry(entry)
        }
        continue
      }
      if (path === YJ_META_PATH) {
        const raw = await readJson(entry, integrity)
        const meta = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
        if ((meta?.version === 1 || meta?.version === 2) && Array.isArray(meta.sessions)) {
          for (const item of meta.sessions) {
            if (
              item &&
              typeof item === 'object' &&
              typeof (item as Record<string, unknown>).id === 'string'
            ) {
              metaSessions.set(
                (item as Record<string, unknown>).id as string,
                item as Record<string, unknown>
              )
            }
          }
        }
        continue
      }
      const sessionId = parseSessionPath(path)
      if (sessionId !== null) {
        // wanted() 已经过滤掉未勾选的会话；这里再判一次用于记录。
        if (selectedIds && !selectedIds.has(sessionId)) {
          await skipEntry(entry)
          continue
        }
        logAction('import-apply session start', `id=${sessionId}`)
        try {
          const parsed = readSessionFile(await readJson(entry, integrity))
          const local = toLocalSession(parsed)
          if (local.session.id !== sessionId || imported.has(sessionId)) {
            fail('backupIncomplete')
          }
          const meta = metaSessions.get(sessionId)
          if (meta) {
            local.session = withMeta(local.session, meta)
          }
          await db.addStagingSession(local.session)
          imported.add(sessionId)
          for (const [imagePath, id] of local.images) {
            images.set(imagePath, id)
          }
          for (const warning of local.warnings) {
            recordDiagnostic('warn', `import-apply session warn id=${sessionId}: ${warning}`)
          }
          logAction(
            'import-apply session ok',
            `id=${sessionId} title=${local.session.title.length} messages=${local.session.messages.length} files=${attachmentCount(local.session)}`
          )
        } catch (error) {
          failedIds.add(sessionId)
          if (firstError === undefined) {
            firstError = error
          }
          recordDiagnostic(
            'error',
            `import-apply session failed id=${sessionId}: ${describe(error)}`,
            stackOf(error)
          )
        }
        report()
        continue
      }
      const filesSessionId = parseSessionFilesPath(path)
      if (filesSessionId !== null) {
        // 没被引用的图片直接跳过；引用了但缺失的图片只展示文件名。
        const id = images.get(path)
        if (id === undefined) {
          await skipEntry(entry)
        } else {
          try {
            await saveImage(entry, id, integrity)
          } catch (error) {
            imageErrors += 1
            recordDiagnostic(
              'error',
              `import-apply image failed id=${id}: ${describe(error)}`,
              stackOf(error)
            )
          }
        }
        report()
        continue
      }
      // wanted() 返回 false 的条目不会走到这里；兜底消费，保持读取流同步。
      await skipEntry(entry)
    }
  } catch (error) {
    const wrapped = error instanceof ArchiveError ? new BackupError('backupIncomplete') : error
    recordDiagnostic('error', `import-apply read failed: ${describe(wrapped)}`, stackOf(wrapped))
    throw wrapped
  }
  // index 只列出成功写出的会话；不要求与会话文件顺序一致，也不要求包含所有导入会话
  // （旧归档可能没有 index，或 index 里还有失败跳过的会话）。
  const listed = new Set(
    (index ?? []).filter((row) => !selectedIds || selectedIds.has(row.id)).map((row) => row.id)
  )
  if (index && [...imported].some((id) => !listed.has(id))) {
    recordDiagnostic(
      'warn',
      `import-apply index mismatch: ${[...imported].filter((id) => !listed.has(id)).length} imported sessions not listed`
    )
  }
  const skipped = [...listed].filter((id) => !imported.has(id) && !failedIds.has(id)).length
  if (imported.size === 0) {
    // 具体原因已按会话记录；这里直接把错误抛给调用方，由 backup.ts 统一记一次
    // import-apply failed（含界面层错误），避免同一条失败写三遍。
    if (firstError !== undefined) {
      throw firstError
    }
    fail('backupIncomplete')
  }
  await db.updateStagingAttachments(stored, includeImages).then((attachments) => {
    // 未随包导入的附件单独记一条，方便诊断「图片没带进来」而不是「上传失败」。
    recordDiagnostic(
      'info',
      `import-apply attachments skipped=${attachments.skipped} missing=${attachments.missing}`
    )
  })
  report()
  logAction(
    'import-apply done',
    `ok=${imported.size} failed=${failedIds.size} skipped=${skipped} images=${stored.size} imageErrors=${imageErrors} failedIds=${[...failedIds].join(',') || 'none'} ms=${Date.now() - startedAt}`
  )
}
