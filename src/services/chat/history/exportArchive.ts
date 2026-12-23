import * as db from '../db.js'
import type { Session } from '../types.js'
import { EXPORT_FORMAT_VERSION, type Manifest, type SessionIndexEntry } from './format.js'
import {
  INDEX_PATH,
  INTEGRITY_PATH,
  MANIFEST_PATH,
  YJ_META_PATH,
  imagePath,
  sessionPath,
} from './paths.js'
import { archiveMessageIdMap, toIndexEntry, toSessionFile } from './toArchive.js'
import { writeArchive } from './zipWriter.js'
import { sha256Hex } from '../../../utils/sha256.js'

const json = (value: unknown) => new Blob([JSON.stringify(value)], { type: 'application/json' })

/**
 * 按导出格式生成 ZIP：manifest → 全部会话 JSON → index → 全部图片。没有账号信息，不写 user.json。
 * 只写出本地有原件的图片，每个会话目录各写一份；其他附件只有元数据。
 */
export const exportArchive = async (
  sessions: Iterable<Session> | AsyncIterable<Session>,
  extras: { name: string; blob: Blob }[] = []
): Promise<Blob> => {
  const manifest: Manifest = { export_format_version: EXPORT_FORMAT_VERSION }
  const entries = [{ name: MANIFEST_PATH, blob: json(manifest) }]
  const imageEntries: { name: string; blob: Blob }[] = []
  const index: SessionIndexEntry[] = []
  const originals = new Map<string, Blob | undefined>()
  const list: Session[] = []
  for await (const session of sessions) {
    list.push(session)
  }
  // 夜笺附加数据：角色绑定、记忆、前情、作者注、群聊设置；官方 ZIP 导入时忽略。
  const meta = {
    version: 2,
    exportedAt: new Date().toISOString(),
    sessions: list.map((session) => {
      const idMap = archiveMessageIdMap(session)
      const mapId = (id: string) => idMap.get(id)
      const memory = session.memory
        ? (() => {
            const notes = (session.memory?.notes ?? []).flatMap((note) => {
              if (!note.roundIds?.length) {
                return [note]
              }
              const roundIds = note.roundIds.flatMap((id) => {
                const mapped = mapId(id)
                return mapped ? [mapped] : []
              })
              return roundIds.length === note.roundIds.length ? [{ ...note, roundIds }] : []
            })
            const foldedIds = session.memory.foldedIds.flatMap((id) => {
              const mapped = mapId(id)
              return mapped ? [mapped] : []
            })
            const through = session.memory.checkpoint
              ? mapId(session.memory.checkpoint.throughMessageId)
              : undefined
            // 有折叠但映射不到新 id 时宁可全部还原，避免导入后原文和摘要重复。
            const checkpoint =
              session.memory.checkpoint && through
                ? { ...session.memory.checkpoint, throughMessageId: through }
                : undefined
            return {
              ...session.memory,
              notes,
              checkpoint,
              foldedIds: checkpoint ? foldedIds : [],
              foldedRounds: checkpoint ? foldedIds.length : 0,
            }
          })()
        : undefined
      return {
        id: session.id,
        cardId: session.cardId,
        authorNote: session.authorNote,
        authorNotePosition: session.authorNotePosition,
        authorNoteDepth: session.authorNoteDepth,
        continuity: session.continuity,
        // v2 保留完整记忆（含折叠后的数字 id/checkpoint），导入后按新会话 id 折叠。
        memory,
        pinned: session.pinned,
        pinnedAt: session.pinnedAt,
        groupCardIds: session.groupCardIds,
        groupReactions: session.groupReactions,
        groupMuted: session.groupMuted,
        groupTalkativeness: session.groupTalkativeness,
        forkedFrom: session.forkedFrom,
        forkedFromTitle: session.forkedFromTitle,
        forkPoint: session.forkPoint ? mapId(session.forkPoint) : undefined,
      }
    }),
  }
  entries.push({ name: YJ_META_PATH, blob: json(meta) })
  for (const session of list) {
    for (const message of session.messages) {
      if (message.role === 'user') {
        for (const file of message.files) {
          if (file.isImage && !originals.has(file.id)) {
            originals.set(file.id, await db.loadFile(file.id))
          }
        }
      }
    }
    const images = new Map<string, Blob>()
    const data = toSessionFile(session, ({ id, name, isImage }) => {
      const blob = originals.get(id)
      if (!blob || !isImage) {
        return null
      }
      const path = imagePath(session.id, id, name)
      images.set(path, blob)
      return path
    })
    entries.push({ name: sessionPath(session.id), blob: json(data) })
    for (const [name, blob] of images) {
      imageEntries.push({ name, blob })
    }
    index.push(toIndexEntry(data))
  }
  entries.push({ name: INDEX_PATH, blob: json(index) })
  // 完整性清单：覆盖 JSON 元数据、会话正文与图片原件。
  const hashed = entries.concat(extras)
  const integrity: Record<string, string> = {}
  for (const entry of hashed) {
    if (entry.name === MANIFEST_PATH) {
      continue
    }
    integrity[entry.name] = await sha256Hex(entry.blob)
  }
  for (const entry of imageEntries) {
    integrity[entry.name] = await sha256Hex(entry.blob)
  }
  const integrityEntry = {
    name: INTEGRITY_PATH,
    blob: json({
      version: 1,
      algorithm: 'sha256',
      createdAt: new Date().toISOString(),
      entries: integrity,
    }),
  }
  const manifestWithIntegrity = {
    ...manifest,
    integrity: { path: INTEGRITY_PATH, version: 1, algorithm: 'sha256' },
  }
  entries[0] = { name: MANIFEST_PATH, blob: json(manifestWithIntegrity) }
  return writeArchive(hashed.concat([integrityEntry]).concat(imageEntries))
}
