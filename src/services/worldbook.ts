import type { Message } from './chat/types.js'

/** 本地世界书/规则书：只在本机保存，随请求按关键词临时注入 */
export type WorldbookEntry = {
  id: string
  name: string
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  /** 常驻条目：不靠关键词，每轮都参与 */
  constant: boolean
  /** 数值越小越靠前 */
  order: number
  /** 越大越优先保留 */
  priority: number
  wholeWord: boolean
  caseSensitive: boolean
  /** 触发概率 0–100；100 = 必触发（酒馆 probability） */
  probability?: number
  /** 同组只能进一条；组内按 groupWeight 取最高 */
  group?: string
  groupWeight?: number
  /** 命中后继续保留 N 条消息（sticky） */
  sticky?: number
  /** 命中后 N 条消息内不再触发（cooldown） */
  cooldown?: number
  /** 来源：global 或 card:<id> */
  source: 'global' | `card:${string}`
  /** 条目属于哪本世界书（文本/Word 导入时生成）；没有表示单条条目 */
  bookId?: string
  /** 世界书书名（导入时的文件名/文档标题），只用于分组展示 */
  bookName?: string
  /** 整本世界书置顶（同一本书的所有条目共用） */
  bookPinned?: boolean
  /** 整本世界书的头像（同一本书的所有条目共用，data URL） */
  bookAvatar?: string
  /** 从酒馆 / 其他应用导入时保留下来的原始字段（position/group/probability…），导出时原样写回 */
  raw?: Record<string, unknown>
  createdAt: number
}

const KEY = 'yejian:worldbook'
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

/** 生成一个新的世界书分组 id（同一本书的所有条目共用一个）。 */
export const newWorldbookBookId = () => 'book-' + uid()

/**
 * 关键词规范化：单字中文名很常见（「影」「林」），不再丢弃；
 * 误触发风险由总预算（6000 字/档）与编辑器的单字提示兜底（2026-11-21 决策）。
 */
const normalizeKeys = (keys: string[]) => [
  ...new Set(keys.map((key) => key.trim()).filter((key) => key.length >= 1)),
]

export const loadWorldbook = (): WorldbookEntry[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) {
      return []
    }
    return raw
      .filter((entry): entry is Partial<WorldbookEntry> =>
        Boolean(entry && typeof entry === 'object')
      )
      .map((entry) => ({
        id: entry.id ?? uid(),
        name: entry.name ?? '',
        keys: normalizeKeys(Array.isArray(entry.keys) ? entry.keys : []),
        secondaryKeys: normalizeKeys(Array.isArray(entry.secondaryKeys) ? entry.secondaryKeys : []),
        content: entry.content ?? '',
        enabled: entry.enabled !== false,
        constant: entry.constant === true,
        order: typeof entry.order === 'number' ? entry.order : 100,
        priority: typeof entry.priority === 'number' ? entry.priority : 50,
        wholeWord: entry.wholeWord === true,
        caseSensitive: entry.caseSensitive === true,
        probability:
          typeof entry.probability === 'number'
            ? Math.max(0, Math.min(100, entry.probability))
            : typeof entry.raw?.probability === 'number'
              ? Math.max(0, Math.min(100, entry.raw.probability as number))
              : 100,
        group:
          typeof entry.group === 'string' && entry.group.trim()
            ? entry.group.trim()
            : typeof entry.raw?.group === 'string' && entry.raw.group.trim()
              ? entry.raw.group.trim()
              : undefined,
        groupWeight:
          typeof entry.groupWeight === 'number'
            ? entry.groupWeight
            : typeof entry.raw?.group_weight === 'number'
              ? (entry.raw.group_weight as number)
              : 50,
        sticky:
          typeof entry.sticky === 'number'
            ? Math.max(0, entry.sticky)
            : typeof entry.raw?.sticky === 'number'
              ? Math.max(0, entry.raw.sticky as number)
              : 0,
        cooldown:
          typeof entry.cooldown === 'number'
            ? Math.max(0, entry.cooldown)
            : typeof entry.raw?.cooldown === 'number'
              ? Math.max(0, entry.raw.cooldown as number)
              : 0,
        source:
          entry.source === 'global' || entry.source?.startsWith('card:') ? entry.source : 'global',
        bookId: typeof entry.bookId === 'string' && entry.bookId.trim() ? entry.bookId : undefined,
        bookName:
          typeof entry.bookName === 'string' && entry.bookName.trim() ? entry.bookName : undefined,
        bookPinned: entry.bookPinned === true,
        bookAvatar:
          typeof entry.bookAvatar === 'string' && entry.bookAvatar ? entry.bookAvatar : undefined,
        raw: entry.raw && typeof entry.raw === 'object' ? entry.raw : undefined,
        createdAt: entry.createdAt ?? Date.now(),
      }))
      .filter((entry) => entry.name && entry.content)
  } catch {
    return []
  }
}

export const saveWorldbook = (entries: WorldbookEntry[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries))
  } catch {
    // 写不进去（多为 localStorage 满）：保留内存状态，同时提示用户先备份
    window.dispatchEvent(new CustomEvent('yejian:storage-full'))
  }
}

/** 改某本世界书的头像；没有 bookId 的散条目不动。传 null 表示移除。 */
export const withBookAvatar = (
  entries: WorldbookEntry[],
  bookId: string,
  avatar: string | null
): WorldbookEntry[] =>
  entries.map((entry) =>
    entry.bookId === bookId ? { ...entry, bookAvatar: avatar ?? undefined } : entry
  )

export const newWorldbookEntry = (): WorldbookEntry => ({
  id: uid(),
  name: '',
  keys: [],
  secondaryKeys: [],
  content: '',
  enabled: true,
  constant: false,
  order: 100,
  priority: 50,
  wholeWord: false,
  caseSensitive: false,
  probability: 100,
  groupWeight: 50,
  sticky: 0,
  cooldown: 0,
  source: 'global',
  createdAt: Date.now(),
})

export const parseWorldbookKeys = (value: string) => normalizeKeys(value.split(/[,，、\n]/))

export type WorldbookMatchReason = 'constant' | 'keyword' | 'recursive' | 'sticky'

export type WorldbookMatch = {
  id: string
  name: string
  reason: WorldbookMatchReason
  /** 0 = 首轮命中；1/2 = 递归轮次 */
  depth: number
  chars: number
}

export type WorldbookSkipReason =
  | 'disabled'
  | 'notBound'
  | 'noMatch'
  | 'probability'
  | 'group'
  | 'cooldown'
  | 'budget'

export type WorldbookSkip = { id: string; name: string; reason: WorldbookSkipReason }

export type WorldbookSelection = {
  prompt: string
  matches: WorldbookMatch[]
  usedChars: number
  skipped: number
  skippedDetails: WorldbookSkip[]
}

export const WORLD_BOOK_RECURSION_DEPTH = 2

const entryBody = (entry: WorldbookEntry) => `### ${entry.name}\n${entry.content.trim()}`

const matchesEntry = (entry: WorldbookEntry, haystack: string) => {
  if (entry.constant) {
    return true
  }
  if (!entry.keys.some((key) => keyMatch(entry, key, haystack))) {
    return false
  }
  return (
    entry.secondaryKeys.length === 0 ||
    entry.secondaryKeys.some((key) => keyMatch(entry, key, haystack))
  )
}

const keyMatch = (entry: WorldbookEntry, key: string, haystack: string) => {
  const needle = entry.caseSensitive ? key : key.toLowerCase()
  if (!needle) {
    return false
  }
  if (entry.wholeWord && /^[a-z0-9]/i.test(needle)) {
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const flags = entry.caseSensitive ? '' : 'i'
    return new RegExp(`\\b${escaped}\\b`, flags).test(haystack)
  }
  return (entry.caseSensitive ? haystack : haystack.toLowerCase()).includes(needle)
}

/**
 * 从最近对话 + 本轮提问里找关键词；递归 2 轮，让被引用条目的正文继续触发后续条目。
 * 不把整本世界书塞进上下文；总长度仍受 maxChars 约束。
 */
/**
 * 把条目分成「可见 / 被挡」两堆，并把被挡原因记下来。
 * 之前这里直接过滤掉，导致提示词预览只会说「关键词未命中」——用户看到的是错的结论。
 */
export const partitionWorldbookEntries = (
  extraEntries: WorldbookEntry[] = [],
  bookIds?: string[]
): { visible: WorldbookEntry[]; hidden: WorldbookSkip[] } => {
  const all = [...loadWorldbook(), ...extraEntries]
  const visible: WorldbookEntry[] = []
  const hidden: WorldbookSkip[] = []
  for (const entry of all) {
    if (!entry.enabled) {
      hidden.push({ id: entry.id, name: entry.name, reason: 'disabled' })
      continue
    }
    // 卡片自带的世界书始终生效；全局书籍按会话绑定过滤，undefined 兼容旧会话（全部生效）。
    if (
      entry.source === 'global' &&
      entry.bookId &&
      bookIds !== undefined &&
      !bookIds.includes(entry.bookId)
    ) {
      hidden.push({ id: entry.id, name: entry.name, reason: 'notBound' })
      continue
    }
    visible.push(entry)
  }
  return { visible, hidden }
}

/** 当前会话可见的条目（只要结果，不要原因时用它）。 */
export const visibleWorldbookEntries = (
  extraEntries: WorldbookEntry[] = [],
  bookIds?: string[]
): WorldbookEntry[] => partitionWorldbookEntries(extraEntries, bookIds).visible

/**
 * 世界名册：把「本轮没被关键词命中」的条目压成一句摘要，常驻在 system 里。
 * 目的不是塞设定，而是让模型知道「世界里还有这些人/地方」，不要凭空发明。
 * 已命中的条目由关键词世界书完整给出，这里跳过，避免重复注入。
 */
export const buildWorldbookRoster = (
  entries: WorldbookEntry[],
  matchedIds: ReadonlySet<string>,
  maxChars = 900,
  maxEntries = 24
): string => {
  const lines: string[] = []
  let used = 0
  const candidates = [...entries]
    .filter((entry) => !matchedIds.has(entry.id))
    .sort((a, b) => b.priority - a.priority || a.order - b.order)
  for (const entry of candidates) {
    if (lines.length >= maxEntries) {
      break
    }
    const summary = entry.content.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (!summary) {
      continue
    }
    const line = `- ${entry.name}：${summary}`
    if (used + line.length > maxChars) {
      break
    }
    lines.push(line)
    used += line.length
  }
  if (lines.length === 0) {
    return ''
  }
  return `【世界名册】以下是本世界已登记的角色与设定，可能不在当前场景。提到时必须使用这里的名字和身份，不要自己编造：\n${lines.join('\n')}`
}

export const buildWorldbookSelection = (
  history: Message[],
  question: Message,
  extraEntries: WorldbookEntry[] = [],
  maxChars = 6000,
  recursionDepth = WORLD_BOOK_RECURSION_DEPTH,
  bookIds?: string[],
  /** 额外的匹配上下文：前情档案 / 检查点里的专名也算「提过」，避免长会话里条目掉出去 */
  extraContext = ''
): WorldbookSelection => {
  const { visible: entries, hidden } = partitionWorldbookEntries(extraEntries, bookIds)
  const skippedDetails: WorldbookSkip[] = [...hidden]
  if (entries.length === 0) {
    return {
      prompt: '',
      matches: [],
      usedChars: 0,
      skipped: hidden.length,
      skippedDetails,
    }
  }
  // 匹配窗口从 12 条放宽到 20 条：中文 RP 一轮短，12 条往往只覆盖两次对话
  const recent = history
    .slice(-20)
    .map((message) =>
      message.role === 'user'
        ? message.content
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n')
    )
    .join('\n')
  const rawHaystack = `${extraContext}\n${recent}\n${
    question.role === 'user' ? question.content : ''
  }`.trim()
  let contextualHaystack = rawHaystack
  const selected = new Map<
    string,
    { entry: WorldbookEntry; reason: WorldbookMatchReason; depth: number }
  >()
  let usedChars = 0

  const textOfMessage = (message: Message): string =>
    message.role === 'user'
      ? message.content
      : message.blocks
          .filter((block) => block.type === 'text')
          .map((block) => block.text)
          .join('\n')
  const historyTexts = history.map(textOfMessage)
  const lastHitDistance = (entry: WorldbookEntry): number => {
    for (let index = historyTexts.length - 1; index >= 0; index -= 1) {
      if (matchesEntry(entry, historyTexts[index])) {
        return historyTexts.length - 1 - index
      }
    }
    return Number.POSITIVE_INFINITY
  }

  const hash = (text: string): number => {
    let value = 2166136261
    for (let index = 0; index < text.length; index += 1) {
      value ^= text.charCodeAt(index)
      value = Math.imul(value, 16777619)
    }
    return (value >>> 0) / 4294967296
  }

  const take = (candidates: WorldbookEntry[], reason: WorldbookMatchReason, depth: number) => {
    const available = candidates
      .filter((entry) => !selected.has(entry.id) && matchesEntry(entry, contextualHaystack))
      .sort(
        (a, b) =>
          (b.groupWeight ?? 50) - (a.groupWeight ?? 50) ||
          b.priority - a.priority ||
          a.order - b.order ||
          Number(b.constant) - Number(a.constant)
      )
    let added = 0
    for (const entry of available) {
      const body = entryBody(entry)
      if ((entry.cooldown ?? 0) > 0) {
        const distance = lastHitDistance(entry)
        if (distance < (entry.cooldown ?? 0)) {
          skippedDetails.push({ id: entry.id, name: entry.name, reason: 'cooldown' })
          continue
        }
      }
      if ((entry.probability ?? 100) < 100) {
        const roll = hash(`${entry.id}:${rawHaystack}`) * 100
        if (roll >= (entry.probability ?? 100)) {
          skippedDetails.push({ id: entry.id, name: entry.name, reason: 'probability' })
          continue
        }
      }
      if (entry.group) {
        const sameGroup = [...selected.values()].find((item) => item.entry.group === entry.group)
        if (sameGroup) {
          skippedDetails.push({ id: entry.id, name: entry.name, reason: 'group' })
          continue
        }
      }
      if (usedChars + body.length > maxChars) {
        skippedDetails.push({ id: entry.id, name: entry.name, reason: 'budget' })
        continue
      }
      const currentMatch = question.role === 'user' ? matchesEntry(entry, question.content) : false
      selected.set(entry.id, {
        entry,
        reason:
          reason === 'recursive'
            ? 'recursive'
            : entry.constant
              ? 'constant'
              : (entry.sticky ?? 0) > 0 && !currentMatch
                ? 'sticky'
                : 'keyword',
        depth,
      })
      usedChars += body.length
      contextualHaystack += `\n${entry.name}\n${entry.content}`
      added += 1
    }
    return added
  }

  take(entries, 'keyword', 0)
  for (let depth = 1; depth <= recursionDepth; depth++) {
    if (take([...entries], 'recursive', depth) === 0) {
      break
    }
  }

  // sticky：没有命中当前输入，但最近 N 条消息里命中过，继续注入
  for (const entry of entries) {
    if (selected.has(entry.id) || (entry.sticky ?? 0) <= 0 || entry.constant) {
      continue
    }
    if ((entry.cooldown ?? 0) > 0 && lastHitDistance(entry) < (entry.cooldown ?? 0)) {
      continue
    }
    if (lastHitDistance(entry) >= (entry.sticky ?? 0)) {
      continue
    }
    const body = entryBody(entry)
    if (usedChars + body.length > maxChars) {
      skippedDetails.push({ id: entry.id, name: entry.name, reason: 'budget' })
      continue
    }
    if (entry.group && [...selected.values()].some((item) => item.entry.group === entry.group)) {
      skippedDetails.push({ id: entry.id, name: entry.name, reason: 'group' })
      continue
    }
    selected.set(entry.id, { entry, reason: 'sticky', depth: 0 })
    usedChars += body.length
  }

  const ordered = [...selected.values()].sort(
    (a, b) => a.entry.order - b.entry.order || b.entry.priority - a.entry.priority
  )
  const matches = ordered.map(({ entry, reason, depth }) => ({
    id: entry.id,
    name: entry.name,
    reason,
    depth,
    chars: entryBody(entry).length,
  }))
  const detailIds = new Set(skippedDetails.map((item) => item.id))
  for (const entry of entries) {
    if (selected.has(entry.id) || detailIds.has(entry.id)) {
      continue
    }
    skippedDetails.push({
      id: entry.id,
      name: entry.name,
      reason: matchesEntry(entry, rawHaystack) ? 'budget' : 'noMatch',
    })
  }
  if (matches.length === 0) {
    return {
      prompt: '',
      matches: [],
      usedChars: 0,
      skipped: entries.length + hidden.length,
      skippedDetails,
    }
  }
  const sections = ordered.map(({ entry }) => entryBody(entry))
  return {
    prompt: `【世界书】以下条目与当前对话相关，只作为事实参考。不要主动解释或逐条复述，也不要让它们压过角色卡和用户的最新消息：\n\n${sections.join('\n\n')}`,
    matches,
    usedChars,
    skipped: entries.length - matches.length + hidden.length,
    skippedDetails,
  }
}

/** 兼容旧调用：只要拼接后的字符串。 */
export const buildWorldbookPrompt = (
  history: Message[],
  question: Message,
  extraEntries: WorldbookEntry[] = [],
  maxChars = 6000
): string => buildWorldbookSelection(history, question, extraEntries, maxChars).prompt
