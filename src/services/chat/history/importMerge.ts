import type { Message, Session, SessionMemory } from '../types.js'

/**
 * 导入选项。`new`：每条会话换新 id、按独立对话出现；`merge`：同一会话 id 追加消息。
 * 默认 `new`：重导同一个 ZIP 时不会看起来「成功但找不到」。
 */
export type HistoryImportMode = 'new' | 'merge'

export type SessionMergeStats = {
  session: Session
  /** 并入的新消息条数 */
  added: number
  /** 因父消息不存在/另一条主线而跳过的消息条数 */
  skipped: number
}

const trimTitle = (title: string) => title.trim()

/**
 * 生成不与已占用标题重复的标题：重名追加「（2）」「（3）」……。
 * 空标题保持为空（列表显示「新对话」），不强制改名。
 */
export const uniqueSessionTitle = (title: string, taken: ReadonlySet<string>): string => {
  if (!trimTitle(title)) {
    return title
  }
  const base = trimTitle(title)
  if (!taken.has(base)) {
    return title
  }
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}（${index}）`
    if (!taken.has(candidate)) {
      return candidate
    }
  }
  return `${base}（${Date.now()}）`
}

/** 参与重名判断的标题集合：只用 trim 后文本，和 uniqueSessionTitle 保持一致。 */
export const titleKeys = (titles: Iterable<string>): Set<string> =>
  new Set([...titles].map(trimTitle).filter(Boolean))

const mergeMemories = (
  existing: SessionMemory | undefined,
  incoming: SessionMemory | undefined
): SessionMemory | undefined => {
  if (!existing) {
    return incoming
  }
  if (!incoming) {
    return existing
  }
  const notes = [...existing.notes]
  const noteIds = new Set(notes.map((note) => note.id))
  for (const note of incoming.notes) {
    if (!noteIds.has(note.id)) {
      noteIds.add(note.id)
      notes.push(note)
    }
  }
  return {
    ...existing,
    notes,
    foldedIds: [...new Set([...existing.foldedIds, ...incoming.foldedIds])],
    foldedRounds: Math.max(existing.foldedRounds || 0, incoming.foldedRounds || 0),
    updatedAt: Date.now(),
  }
}

/**
 * 把归档会话并进本机同 id 的会话：按消息 id 求并集，本机已有的消息（可能被编辑/续写过）
 * 优先保留；归档多出来的分支接到父消息上，父消息还没选下一步时把它设为当前分支。
 * 消息树只保留一条根：本机已有对话时，归档里另一条无父消息的主线整体跳过。
 * 会话级元数据（角色卡、前情、记忆、作者注等）以本机为准，本机缺省时才用归档补齐。
 */
export const mergeSessionMessages = (
  existing: Session,
  incoming: Session
): SessionMergeStats => {
  const messages = existing.messages.map((message) => ({ ...message })) as Message[]
  const byId = new Map<string, Message>(messages.map((message) => [message.id, message]))
  const hadMessages = messages.length > 0
  // 已有对话只保留一条主线；没有消息时接受归档的第一条根消息。
  let hasRoot = hadMessages
  let added = 0
  let skipped = 0
  for (const message of incoming.messages) {
    if (byId.has(message.id)) {
      continue
    }
    if (message.parentId === null || message.parentId === undefined) {
      if (hasRoot) {
        skipped += 1
        continue
      }
      hasRoot = true
    } else if (!byId.has(message.parentId)) {
      skipped += 1
      continue
    }
    const copy: Message = { ...message }
    byId.set(copy.id, copy)
    messages.push(copy)
    added += 1
    const parent = copy.parentId ? byId.get(copy.parentId) : undefined
    if (parent && parent.selectedChildId === undefined) {
      parent.selectedChildId = copy.id
    }
  }

  const merged: Session = {
    ...existing,
    messages,
    title: existing.title.trim() ? existing.title : incoming.title,
    createdAt: Math.min(existing.createdAt, incoming.createdAt),
    updatedAt: Math.max(existing.updatedAt, incoming.updatedAt),
    rootMessageId: hadMessages
      ? existing.rootMessageId
      : (incoming.rootMessageId ?? (messages.length > 0 ? messages[0].id : null)),
  }

  // 本机缺省的会话级配置才用归档补齐，避免合并覆盖用户已经做过的绑定/设置。
  const fillKeys = [
    'cardId',
    'authorNote',
    'authorNotePosition',
    'authorNoteDepth',
    'continuity',
    'pinned',
    'pinnedAt',
    'mode',
    'groupCardIds',
    'groupReactions',
    'groupMuted',
    'groupTalkativeness',
    'forkedFrom',
    'forkedFromTitle',
    'forkPoint',
    'worldbookBookIds',
    'worldbookPosition',
    'worldbookDepth',
    'replyMinChars',
    'apiCardId',
    'model',
  ] as const
  for (const key of fillKeys) {
    if (merged[key] === undefined && incoming[key] !== undefined) {
      ;(merged as Record<string, unknown>)[key] = incoming[key]
    }
  }
  const memory = mergeMemories(existing.memory, incoming.memory)
  if (memory) {
    merged.memory = memory
  }
  return { session: merged, added, skipped }
}
