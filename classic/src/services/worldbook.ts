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
  /** 来源：global 或 card:<id> */
  source: 'global' | `card:${string}`
  /** 条目属于哪本世界书（文本/Word 导入时生成）；没有表示单条条目 */
  bookId?: string
  /** 世界书书名（导入时的文件名/文档标题），只用于分组展示 */
  bookName?: string
  /** 整本世界书置顶（同一本书的所有条目共用） */
  bookPinned?: boolean
  /** 从酒馆 / 其他应用导入时保留下来的原始字段（position/group/probability…），导出时原样写回 */
  raw?: Record<string, unknown>
  createdAt: number
}

const KEY = 'yejian:worldbook'
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

/** 生成一个新的世界书分组 id（同一本书的所有条目共用一个）。 */
export const newWorldbookBookId = () => 'book-' + uid()

const normalizeKeys = (keys: string[]) =>
  [...new Set(keys.map((key) => key.trim()).filter((key) => key.length >= 2))]

export const loadWorldbook = (): WorldbookEntry[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) {
      return []
    }
    return raw
      .filter((entry): entry is Partial<WorldbookEntry> => Boolean(entry && typeof entry === 'object'))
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
        source: entry.source === 'global' || entry.source?.startsWith('card:') ? entry.source : 'global',
        bookId: typeof entry.bookId === 'string' && entry.bookId.trim() ? entry.bookId : undefined,
        bookName: typeof entry.bookName === 'string' && entry.bookName.trim() ? entry.bookName : undefined,
        bookPinned: entry.bookPinned === true,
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
  source: 'global',
  createdAt: Date.now(),
})

export const parseWorldbookKeys = (value: string) =>
  normalizeKeys(value.split(/[,，、\n]/))

export type WorldbookMatchReason = 'constant' | 'keyword' | 'recursive'

export type WorldbookMatch = {
  id: string
  name: string
  reason: WorldbookMatchReason
  /** 0 = 首轮命中；1/2 = 递归轮次 */
  depth: number
  chars: number
}

export type WorldbookSelection = {
  prompt: string
  matches: WorldbookMatch[]
  usedChars: number
  skipped: number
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
export const buildWorldbookSelection = (
  history: Message[],
  question: Message,
  extraEntries: WorldbookEntry[] = [],
  maxChars = 6000,
  recursionDepth = WORLD_BOOK_RECURSION_DEPTH,
  bookIds?: string[]
): WorldbookSelection => {
  const entries = [...loadWorldbook(), ...extraEntries]
    .filter((entry) => entry.enabled)
    .filter((entry) => {
      // 卡片自带的世界书始终生效；全局书籍按会话绑定过滤，undefined 兼容旧会话（全部生效）。
      if (entry.source !== 'global' || !entry.bookId) {
        return true
      }
      return bookIds === undefined || bookIds.includes(entry.bookId)
    })
  if (entries.length === 0) {
    return { prompt: '', matches: [], usedChars: 0, skipped: 0 }
  }
  const recent = history
    .slice(-12)
    .map((message) =>
      message.role === 'user'
        ? message.content
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n')
    )
    .join('\n')
  const rawHaystack = `${recent}\n${question.role === 'user' ? question.content : ''}`.trim()
  let contextualHaystack = rawHaystack
  const selected = new Map<string, { entry: WorldbookEntry; reason: WorldbookMatchReason; depth: number }>()
  let usedChars = 0

  const take = (candidates: WorldbookEntry[], reason: WorldbookMatchReason, depth: number) => {
    const available = candidates
      .filter((entry) => !selected.has(entry.id) && matchesEntry(entry, contextualHaystack))
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          a.order - b.order ||
          Number(b.constant) - Number(a.constant)
      )
    let added = 0
    for (const entry of available) {
      const body = entryBody(entry)
      if (usedChars + body.length > maxChars) {
        continue
      }
      selected.set(entry.id, {
        entry,
        reason: reason === 'recursive' ? 'recursive' : entry.constant ? 'constant' : 'keyword',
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
  if (matches.length === 0) {
    return { prompt: '', matches: [], usedChars: 0, skipped: entries.length }
  }
  const sections = ordered.map(({ entry }) => entryBody(entry))
  return {
    prompt: `【世界书】以下条目与当前对话相关，只作为事实参考。不要主动解释或逐条复述，也不要让它们压过角色卡和用户的最新消息：\n\n${sections.join('\n\n')}`,
    matches,
    usedChars,
    skipped: entries.length - matches.length,
  }
}

/** 兼容旧调用：只要拼接后的字符串。 */
export const buildWorldbookPrompt = (
  history: Message[],
  question: Message,
  extraEntries: WorldbookEntry[] = [],
  maxChars = 6000
): string => buildWorldbookSelection(history, question, extraEntries, maxChars).prompt
