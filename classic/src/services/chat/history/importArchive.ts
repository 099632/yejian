import * as db from '../db.js'
import { BackupError, fail } from './errors.js'
import type { SessionIndexEntry } from './format.js'
import {
  INDEX_PATH,
  MANIFEST_PATH,
  USER_PATH,
  YJ_META_PATH,
  parseSessionFilesPath,
  parseSessionPath,
} from './paths.js'
import { checkManifest, readSessionFile, readSessionIndex } from './schema.js'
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

const readJson = async (entry: ArchiveEntry): Promise<unknown> => {
  const text = await (await readEntry(entry)).text()
  try {
    return JSON.parse(text)
  } catch {
    return fail('backupInvalidJson')
  }
}

/**
 * 检查 ZIP 格式、首个 manifest 条目及格式版本。
 * 校验失败时保留正在生成的回答和现有暂存数据。
 */
export const checkArchiveFormat = async (file: File): Promise<void> => {
  if (!(await isZipFile(file))) {
    fail('backupUnrecognized')
  }
  try {
    for await (const entry of readArchive(file)) {
      if (entry.path !== MANIFEST_PATH) {
        fail('backupUnrecognized')
      }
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
export const scanArchive = async (file: File): Promise<ArchiveSessionInfo[]> => {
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
    })) {
      if (entry.path === MANIFEST_PATH) {
        checkManifest(await readJson(entry))
        manifest = true
      } else if (entry.path === INDEX_PATH) {
        index = readSessionIndex(await readJson(entry))
      }
    }
    if (manifest && index && index.length > 0) {
      return index
        .map((row) => ({
          id: row.id,
          title: row.title || '未命名对话',
          updatedAt: Date.parse(row.updated_at) || 0,
          messageCount: row.message_count,
        }))
        .sort((a, b) => b.updatedAt - a.updatedAt)
    }
  } catch {
    // 没有 index 或 index 损坏时回退到逐会话扫描。
  }
  const rows: ArchiveSessionInfo[] = []
  let manifest = false
  try {
    for await (const entry of readArchive(file)) {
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

/**
 * 流式导入：manifest → user（不导入）→ 全部会话 JSON → index → 全部图片。
 * 也支持会话与图片交错排列、index 位于末尾的条目顺序。
 * 只读取勾选的会话和要导入的图片，其余条目在读取层直接跳过（不读字节、不校验 CRC）。
 * 会话读完立即暂存，只保留图片路径映射；图片全部读完后逐会话回填 MIME，不改变图片身份。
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
  const imported = new Set<string>()
  const images = new Map<string, string>()
  /** 已保存的原件：文件 ID → MIME。同一图片出现在多个会话目录时只保存一次。 */
  const stored = new Map<string, string>()
  let manifest = false
  let index: SessionIndexEntry[] | undefined
  const metaSessions = new Map<string, Record<string, unknown>>()
  let bytesDone = 0
  let bytesTotal = file.size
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
   * 未知条目仍读完整条以校验 CRC，内容不进入导入数据。
   */
  const wanted = (path: string): boolean => {
    const sessionId = parseSessionPath(path)
    if (sessionId !== null) {
      return selectedIds === undefined || selectedIds.has(sessionId)
    }
    const filesSessionId = parseSessionFilesPath(path)
    if (filesSessionId !== null) {
      return includeImages && (selectedIds === undefined || selectedIds.has(filesSessionId))
    }
    return true
  }

  const saveImage = async (entry: ArchiveEntry, id: string) => {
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
    const type = imageType(new Uint8Array(await data.slice(0, 16).arrayBuffer()))
    await db.saveStagingFiles([{ id, blob: new Blob([data], { type }) }])
    stored.set(id, type)
    report()
  }

  try {
    for await (const entry of readArchive(file, {
      consume: wanted,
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
      const sessionId = parseSessionPath(path)
      if (!manifest) {
        if (path !== MANIFEST_PATH) {
          fail('backupUnrecognized')
        }
        checkManifest(await readJson(entry))
        manifest = true
      } else if (path === YJ_META_PATH) {
        const raw = await readJson(entry)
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
      } else if (path === USER_PATH && !index && imported.size === 0) {
        // 账号信息（已脱敏）不导入；文件可能缺失。
        await skipEntry(entry)
      } else if (sessionId !== null && !index) {
        if (selectedIds && !selectedIds.has(sessionId)) {
          await skipEntry(entry)
          continue
        }
        const local = toLocalSession(readSessionFile(await readJson(entry)))
        if (local.session.id !== sessionId || imported.has(sessionId)) {
          fail('backupIncomplete')
        }
        const meta = metaSessions.get(sessionId)
        if (meta) {
          local.session = {
            ...local.session,
            cardId:
              meta.cardId === null || typeof meta.cardId === 'string'
                ? (meta.cardId as string | null)
                : local.session.cardId,
            authorNote:
              typeof meta.authorNote === 'string' ? meta.authorNote : local.session.authorNote,
            authorNotePosition:
              meta.authorNotePosition === 'system' || meta.authorNotePosition === 'chat'
                ? meta.authorNotePosition
                : local.session.authorNotePosition,
            authorNoteDepth:
              typeof meta.authorNoteDepth === 'number'
                ? meta.authorNoteDepth
                : local.session.authorNoteDepth,
            continuity:
              meta.continuity && typeof meta.continuity === 'object'
                ? (meta.continuity as Session['continuity'])
                : local.session.continuity,
            memory:
              meta.memory && typeof meta.memory === 'object'
                ? (meta.memory as Session['memory'])
                : local.session.memory,
            pinned: meta.pinned === true,
            pinnedAt: typeof meta.pinnedAt === 'number' ? meta.pinnedAt : undefined,
            groupCardIds: Array.isArray(meta.groupCardIds)
              ? meta.groupCardIds.filter((id): id is string => typeof id === 'string')
              : local.session.groupCardIds,
            groupReactions:
              typeof meta.groupReactions === 'boolean' ? meta.groupReactions : undefined,
            groupMuted: Array.isArray(meta.groupMuted)
              ? meta.groupMuted.filter((id): id is string => typeof id === 'string')
              : undefined,
            groupTalkativeness:
              meta.groupTalkativeness && typeof meta.groupTalkativeness === 'object'
                ? (meta.groupTalkativeness as Record<string, number>)
                : undefined,
            forkedFrom: typeof meta.forkedFrom === 'string' ? meta.forkedFrom : undefined,
            forkedFromTitle:
              typeof meta.forkedFromTitle === 'string' ? meta.forkedFromTitle : undefined,
            forkPoint: typeof meta.forkPoint === 'string' ? meta.forkPoint : undefined,
          }
        }
        imported.add(sessionId)
        for (const [imagePath, id] of local.images) {
          images.set(imagePath, id)
        }
        await db.addStagingSession(local.session)
        report()
      } else if (path === INDEX_PATH && !index) {
        const read = readSessionIndex(await readJson(entry))
        index = selectedIds ? read.filter((row) => selectedIds.has(row.id)) : read
      } else if (path.startsWith('chat_sessions/')) {
        // 没被选中的会话/没被引用的文件直接跳过；引用了但缺失的图片只展示文件名。
        const id = images.get(path)
        await (id === undefined ? skipEntry(entry) : saveImage(entry, id))
      } else {
        await skipEntry(entry)
      }
    }
  } catch (error) {
    throw error instanceof ArchiveError ? new BackupError('backupIncomplete') : error
  }
  if (!manifest) {
    fail('backupUnrecognized')
  }
  // index 只列出成功写出的会话，与会话文件一一对应。
  const listed = new Set(index?.map((entry) => entry.id))
  if (
    !index ||
    listed.size !== index.length ||
    listed.size !== imported.size ||
    [...imported].some((id) => !listed.has(id))
  ) {
    fail('backupIncomplete')
  }
  report()
  await db.updateStagingFileTypes(stored)
}
