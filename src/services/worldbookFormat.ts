/**
 * 世界书（World Info / Lorebook）的纯函数读写层。
 *
 * 支持「外部写好 → 导进来」和「导出去给别的工具用」两个方向：
 * - 读：酒馆独立世界书（entries 为 uid 对象 / 数组）、角色卡 character_book、
 *   其它应用常见别名（key/keywords、content/text、comment/memo），
 *   以及夜笺自己的 Markdown 分节格式。
 * - 写：酒馆独立世界书（v1.12+ 导出格式）、角色卡 character_book（V2/V3 规范）、
 *   夜笺 Markdown 分节格式。
 *
 * 规范里本层不解释的字段（position / depth / group / probability / extensions…）
 * 会进 extra 并在导出时原样写回，保证「导入 → 导出」不丢配置。
 *
 * 纯函数：不依赖 DOM / localStorage，方便单元测试。
 */
import type { CardLoreEntry } from './cardFormat.js'

/** 一个世界书条目；字段与角色卡 character_book 共用一个形状 */
export type WorldEntry = CardLoreEntry

export type WorldBook = {
  name: string
  description: string
  entries: WorldEntry[]
  /** 整本书上本层不解释的字段 */
  extra?: Record<string, unknown>
  /** 有内容但没被采纳的条目数（缺正文 / 格式不对），用于导入后提示 */
  skipped?: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const stringArray = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value
      .split(/[\n,，、]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  if (!Array.isArray(value)) {
    return []
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
}

const unique = (values: string[]): string[] =>
  values.filter((value, index, all) => value && all.indexOf(value) === index)

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

/** 认识条目里所有已知别名；其余字段进 extra */
const ENTRY_ALIASES = [
  'uid',
  'id',
  'keys',
  'key',
  'keywords',
  'keysecondary',
  'secondary_keys',
  'secondaryKeys',
  'content',
  'text',
  'entry',
  'comment',
  'memo',
  'title',
  'name',
  'enabled',
  'disable',
  'constant',
  'order',
  'insertion_order',
  'priority',
]

const toEntry = (item: unknown): WorldEntry | null => {
  if (!isRecord(item)) {
    return null
  }
  const keys = unique(stringArray(item.keys ?? item.key ?? item.keywords))
  const secondaryKeys = unique(
    stringArray(item.keysecondary ?? item.secondary_keys ?? item.secondaryKeys)
  )
  const content = text(item.content) || text(item.text) || text(item.entry)
  if (!content.trim()) {
    return null
  }
  const extra: Record<string, unknown> = { ...item }
  for (const key of ENTRY_ALIASES) {
    Reflect.deleteProperty(extra, key)
  }
  const name = text(item.comment) || text(item.memo) || text(item.title) || text(item.name)
  // 酒馆导出格式用 disable 表示关闭，character_book 用 enabled 表示启用
  const enabled = item.disable === true ? false : item.enabled !== false
  const constant = item.constant === true
  // 关键词全空时退化成常驻，避免「导入后什么都不触发」
  return {
    name: name.trim() || keys[0] || '未命名条目',
    keys,
    secondaryKeys,
    content,
    enabled,
    constant,
    order: numberOr(item.insertion_order, numberOr(item.order, 100)),
    priority: numberOr(item.priority, 50),
    extra,
  }
}

const entriesFrom = (book: Record<string, unknown>): unknown[] | null => {
  const raw = book.entries
  if (Array.isArray(raw)) {
    return raw
  }
  if (isRecord(raw)) {
    return Object.values(raw)
  }
  return null
}

/**
 * 解析任意世界书 JSON。返回 null 表示「看起来不是世界书」。
 * 支持：{entries:{uid:…}} / {entries:[…]} / 顶层数组 / 角色卡 character_book / NovelAI lorebook。
 */
export const parseWorldbook = (json: unknown, fallbackName = ''): WorldBook | null => {
  // 顶层数组（部分工具直接导出条目数组）
  if (Array.isArray(json)) {
    const entries = json.flatMap((item): WorldEntry[] => {
      const entry = toEntry(item)
      return entry ? [entry] : []
    })
    if (entries.length === 0) {
      return null
    }
    const skipped = json.length - entries.length
    for (const entry of entries) {
      if (!entry.constant && entry.keys.length === 0) {
        entry.constant = true
      }
    }
    return { name: fallbackName, description: '', entries, extra: {}, skipped }
  }
  const root = isRecord(json) ? json : null
  if (!root) {
    return null
  }
  const data = isRecord(root.data) ? root.data : null
  const cardBook = data ? data.character_book : root.character_book
  const book =
    isRecord(cardBook) && entriesFrom(cardBook) ? cardBook : entriesFrom(root) ? root : null
  const list = book ? entriesFrom(book) : null
  if (!list) {
    return null
  }
  const entries = list.flatMap((item): WorldEntry[] => {
    const entry = toEntry(item)
    return entry ? [entry] : []
  })
  if (entries.length === 0) {
    return null
  }
  const skipped = list.length - entries.length
  // 常驻但没关键词的条目，命中逻辑上没问题；有内容没关键词但非常驻 → 补成常驻
  for (const entry of entries) {
    if (!entry.constant && entry.keys.length === 0) {
      entry.constant = true
    }
  }
  const bookRecord = book ?? root
  const extra: Record<string, unknown> = { ...bookRecord }
  for (const key of ['entries', 'name', 'description', 'character_book', 'data']) {
    Reflect.deleteProperty(extra, key)
  }
  return {
    name: text(bookRecord.name).trim() || text(root.name).trim() || fallbackName,
    description: text(bookRecord.description),
    entries,
    extra,
    skipped,
  }
}

export type WorldWrite = {
  name?: string
  description?: string
  entries: WorldEntry[]
}

const ST_PASSTHROUGH = [
  'selectiveLogic',
  'addMemo',
  'excludeRecursion',
  'preventRecursion',
  'delayUntilRecursion',
  'probability',
  'useProbability',
  'depth',
  'group',
  'groupOverride',
  'groupWeight',
  'scanDepth',
  'caseSensitive',
  'matchWholeWords',
  'useGroupScoring',
  'automationId',
  'role',
  'vectorized',
  'sticky',
  'cooldown',
  'delay',
  'displayIndex',
]

const pick = (extra: Record<string, unknown>, key: string): unknown => extra[key]

/**
 * 单个条目 → 酒馆独立世界书条目（v1.12+ 导出格式）。
 * 字段名用 key / keysecondary / comment / disable，因为酒馆导入时按这套读。
 */
const toWorldInfoEntry = (entry: WorldEntry, uid: number): Record<string, unknown> => {
  const extra = entry.extra ?? {}
  const position = typeof extra.position === 'number' ? extra.position : 0
  const selective = entry.secondaryKeys.length > 0 ? true : extra.selective === true
  const result: Record<string, unknown> = {
    uid,
    key: entry.keys,
    keysecondary: entry.secondaryKeys,
    comment: entry.name,
    content: entry.content,
    constant: entry.constant,
    selective,
    order: entry.order,
    position,
    disable: !entry.enabled,
  }
  for (const key of ST_PASSTHROUGH) {
    if (extra[key] !== undefined) {
      result[key] = pick(extra, key)
    }
  }
  result.extensions = {
    ...(isRecord(extra.extensions) ? extra.extensions : {}),
    position,
    exclude_recursion: extra.excludeRecursion === true,
    display_index: typeof extra.displayIndex === 'number' ? extra.displayIndex : uid,
    probability: typeof extra.probability === 'number' ? extra.probability : 100,
    useProbability: extra.useProbability !== false,
    depth: typeof extra.depth === 'number' ? extra.depth : 4,
    selectiveLogic: typeof extra.selectiveLogic === 'number' ? extra.selectiveLogic : 0,
    group: text(extra.group),
    group_override: extra.groupOverride === true,
    group_weight: typeof extra.groupWeight === 'number' ? extra.groupWeight : 100,
    prevent_recursion: extra.preventRecursion === true,
    delay_until_recursion:
      typeof extra.delayUntilRecursion === 'number'
        ? extra.delayUntilRecursion
        : extra.delayUntilRecursion === true
          ? 1
          : 0,
    scan_depth: extra.scanDepth ?? null,
    match_whole_words: extra.matchWholeWords ?? null,
    use_group_scoring: extra.useGroupScoring ?? null,
    case_sensitive: extra.caseSensitive ?? null,
    automation_id: text(extra.automationId),
    role: extra.role ?? null,
    vectorized: extra.vectorized === true,
    sticky: typeof extra.sticky === 'number' ? extra.sticky : 0,
    cooldown: typeof extra.cooldown === 'number' ? extra.cooldown : 0,
    delay: typeof extra.delay === 'number' ? extra.delay : 0,
  }
  // 第三方工具写在 extra 里的字段也带上（命名空间扩展不丢）
  for (const [key, value] of Object.entries(extra)) {
    if (result[key] === undefined && !key.startsWith('_')) {
      result[key] = value
    }
  }
  return result
}

/** 条目 → character_book 规范条目（V2/V3 卡内嵌用） */
const toCharacterBookEntry = (entry: WorldEntry, id: number): Record<string, unknown> => {
  const extra = entry.extra ?? {}
  // character_book 只接受 before_char / after_char；来源是酒馆数字 position 时，
  // 按酒馆自己的降级规则写（0 → before_char，其余 → after_char），原始数值留在 extensions
  const position =
    typeof extra.position === 'string'
      ? extra.position
      : extra.position === 0
        ? 'before_char'
        : 'after_char'
  const extensions: Record<string, unknown> = isRecord(extra.extensions)
    ? { ...extra.extensions }
    : {}
  if (typeof extra.position === 'number') {
    extensions.position = extra.position
  }
  if (extra.caseSensitive === true || extra.case_sensitive === true) {
    extensions.case_sensitive = true
  }
  if (extra.matchWholeWords === true || extra.match_whole_words === true) {
    extensions.match_whole_words = true
  }
  return {
    ...extra,
    keys: entry.keys,
    secondary_keys: entry.secondaryKeys,
    content: entry.content,
    enabled: entry.enabled,
    constant: entry.constant,
    insertion_order: entry.order,
    priority: entry.priority,
    comment: entry.name,
    name: entry.name,
    id,
    position,
    extensions,
  }
}

/** 世界书 → 酒馆独立世界书 JSON（可直接被酒馆「导入世界书」复用） */
export const buildWorldInfo = (book: WorldWrite): Record<string, unknown> => ({
  entries: Object.fromEntries(
    book.entries.map((entry, index) => [String(index), toWorldInfoEntry(entry, index)])
  ),
})

/** 世界书 → character_book（嵌进角色卡用） */
export const buildCharacterBook = (book: WorldWrite): Record<string, unknown> => ({
  name: book.name ?? '',
  description: book.description ?? '',
  entries: book.entries.map((entry, index) => toCharacterBookEntry(entry, index)),
  extensions: {},
})

/** 世界书 → 便于下载/保存的 JSON 文本 */
export const worldbookToJson = (book: WorldWrite): string =>
  JSON.stringify(buildWorldInfo(book), null, 2)

/* ────────────────────────── 人类友好：Markdown 分节格式 ────────────────────────── */

const HEADING = /^#{1,6}\s+(.+?)\s*$/
const META_LINE =
  /^(关键词|次要关键词|常驻|顺序|优先级|启用|备注|Key(?:s)?|Secondary Keys?|Constant|Order|Priority)\s*[：:]\s*(.*)$/i

const splitKeys = (value: string) =>
  unique(
    value
      .split(/[,，、;；]/)
      .map((item) => item.trim())
      .filter(Boolean)
  )

const parseBool = (value: string): boolean =>
  /^(是|开|开启|true|yes|1|y)$/i.test(value.trim())

/**
 * 标题 → 兜底关键词：和「设置文档按标题拆分」的启发式保持一致。
 * 没有写「关键词：」的 Markdown 也能命中，不会因为格式升级而退化成整段标题当关键词。
 */
const heuristicKeys = (title: string): string[] => {
  const clean = title
    .replace(/^第[一二三四五六七八九十百千万0-9]+[章节回部篇]\s*[：:、.-]?\s*/, '')
    .replace(/^[一二三四五六七八九十]+[、.．]\s*/, '')
    .replace(/^\d+(\.\d+)*[、.．)]\s*/, '')
    .trim()
  const parts = clean
    .split(/[\s、，,：:·/|（）()【】《》]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
  const keys = [...new Set([clean, ...parts])].filter(
    (key) => key.length >= 2 && key.length <= 20
  )
  return keys.length > 0 ? keys.slice(0, 6) : [clean.slice(0, 12)].filter(Boolean)
}

/**
 * 解析夜笺 Markdown 世界书：
 *
 *   # 书名（可选）
 *   ## 条目名
 *   关键词：港口, 灯塔
 *   次要关键词：夜晚
 *   常驻：否
 *   顺序：100
 *   优先级：50
 *   ---
 *   正文……
 *
 * 没有 `---` 时，正文 = 元信息行之后的全部内容；没有元信息时按标题自动提关键词。
 */
export const parseWorldbookMarkdown = (markdown: string, fallbackName = ''): WorldBook | null => {
  const lines = markdown
    .replace(/\r\n?/g, '\n')
    .replace(/^\uFEFF/, '')
    .split('\n')
  let bookName = fallbackName
  const entries: WorldEntry[] = []
  let current: {
    title: string
    meta: Record<string, string>
    body: string[]
    inBody: boolean
  } | null = null
  const flush = () => {
    if (!current) {
      return
    }
    const body = current.body.join('\n').trim()
    if (body) {
      const constant = parseBool(current.meta['常驻'] ?? current.meta.constant ?? '')
      const keys = splitKeys(current.meta['关键词'] ?? current.meta.keys ?? '')
      const secondaryKeys = splitKeys(
        current.meta['次要关键词'] ?? current.meta['secondary keys'] ?? ''
      )
      entries.push({
        name: current.title,
        keys,
        secondaryKeys,
        content: body,
        enabled: (current.meta['启用'] ?? '').trim() ? parseBool(current.meta['启用']) : true,
        constant,
        order: Number(current.meta['顺序'] ?? current.meta.order ?? 100) || 100,
        priority: Number(current.meta['优先级'] ?? current.meta.priority ?? 50) || 50,
        extra: {},
      })
    }
    current = null
  }
  for (const rawLine of lines) {
    const line = rawLine.trimEnd()
    const heading = HEADING.exec(line)
    if (heading) {
      const level = line.length - line.replace(/^#+/, '').length
      flush()
      // 开头的「标题 1」是整本书的名字；带了「世界书：」前缀就只取后半段。
      // Word 模板导入时同样走这里，所以不能只认 fallbackName 为空的情况。
      if (level === 1 && entries.length === 0 && !current) {
        const title = heading[1]
          .replace(/^(?:世界书|角色设定书)\s*[：:]\s*/, '')
          .trim()
        if (title) {
          bookName = title
        }
        continue
      }
      current = { title: heading[1].trim(), meta: {}, body: [], inBody: false }
      continue
    }
    if (!current) {
      continue
    }
    const trimmed = line.trim()
    if (!current.inBody) {
      if (trimmed === '---') {
        current.inBody = true
        continue
      }
      const meta = META_LINE.exec(trimmed)
      if (meta) {
        current.meta[meta[1].toLowerCase()] = meta[2].trim()
        continue
      }
      // 元信息之后的非元信息行 = 正文开始
      if (trimmed) {
        current.inBody = true
        current.body.push(line)
      }
      continue
    }
    current.body.push(line)
  }
  flush()
  if (entries.length === 0) {
    return null
  }
  for (const entry of entries) {
    if (!entry.constant && entry.keys.length === 0) {
      entry.keys = heuristicKeys(entry.name)
    }
  }
  return { name: bookName, description: '', entries }
}

/** 世界书 → 夜笺 Markdown（与 parseWorldbookMarkdown 对称） */
export const worldbookToMarkdown = (book: WorldWrite): string => {
  const lines: string[] = []
  lines.push(`# 世界书：${book.name?.trim() || '未命名世界书'}`, '')
  if (book.description?.trim()) {
    lines.push(book.description.trim(), '')
  }
  for (const entry of book.entries) {
    lines.push(`## ${entry.name}`)
    lines.push(`关键词：${entry.keys.join(', ')}`)
    if (entry.secondaryKeys.length > 0) {
      lines.push(`次要关键词：${entry.secondaryKeys.join(', ')}`)
    }
    lines.push(`常驻：${entry.constant ? '是' : '否'}`)
    lines.push(`启用：${entry.enabled ? '是' : '否'}`)
    lines.push(`顺序：${entry.order}`)
    lines.push(`优先级：${entry.priority}`)
    lines.push('---')
    lines.push(entry.content.trim())
    lines.push('')
  }
  return lines.join('\n')
}

/* ────────────────────────── 模板 ────────────────────────── */

/**
 * 世界书 JSON 模板：3 条示例覆盖「常驻 / 关键词 / 次要关键词」三种典型用法，
 * 直接下载 → 改内容 → 导入即可。字段与 parseWorldbook / 酒馆导入格式一致。
 */
export const worldbookTemplate = (): Record<string, unknown> =>
  buildWorldInfo({
    name: '示例世界书',
    entries: [
      {
        name: '世界观总述（常驻）',
        keys: [],
        secondaryKeys: [],
        content:
          '这段每轮都会进上下文，用来写时间、地点、势力、规则等「不做设定就会被写错」的底层事实。控制在 300 字以内。',
        enabled: true,
        constant: true,
        order: 100,
        priority: 90,
        extra: {},
      },
      {
        name: '关键词条目：港口旧灯塔',
        keys: ['灯塔', '港口', '旧灯'],
        secondaryKeys: [],
        content: '命中「灯塔 / 港口 / 旧灯」任意一个关键词时注入。写具体的人、地、物、传闻。',
        enabled: true,
        constant: false,
        order: 100,
        priority: 50,
        extra: {},
      },
      {
        name: '次要关键词条目：夜晚的灯塔',
        keys: ['灯塔'],
        secondaryKeys: ['夜晚', '深夜'],
        content: '主关键词和次要关键词都命中才注入，适合「同一地点、不同时间段」的分支设定。',
        enabled: true,
        constant: false,
        order: 110,
        priority: 50,
        extra: {},
      },
    ],
  })

/** Markdown 世界书模板（人类友好，适合在外面写） */
export const worldbookMarkdownTemplate = (
  description = '在外面用记事本 / Obsidian 写，写完保存为 .md，回夜笺「导入世界书」即可。'
): string =>
  worldbookToMarkdown({
    name: '示例世界书',
    description,
    entries: [
      {
        name: '世界观总述（常驻）',
        keys: [],
        secondaryKeys: [],
        content:
          '常驻条目每轮都会进上下文。写时间、地点、势力、规则这类「不写就会被模型写错」的底层事实，控制在 300 字以内。',
        enabled: true,
        constant: true,
        order: 100,
        priority: 90,
      },
      {
        name: '港口旧灯塔',
        keys: ['灯塔', '港口', '旧灯'],
        secondaryKeys: [],
        content: '命中任一关键词时注入。写具体的人、地、物、传闻。',
        enabled: true,
        constant: false,
        order: 100,
        priority: 50,
      },
    ],
  })

/** 夜笺 App 里的世界书条目（worldbook.ts 的 WorldbookEntry）用来转换的最小形状 */
export type AppEntryLike = {
  name: string
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  constant: boolean
  order: number
  priority: number
  wholeWord?: boolean
  caseSensitive?: boolean
  /** 导入时保留的原始字段 */
  raw?: Record<string, unknown>
}

/** App 条目 → 格式层条目（导出用） */
export const fromAppEntry = (entry: AppEntryLike): WorldEntry => ({
  name: entry.name,
  keys: entry.keys,
  secondaryKeys: entry.secondaryKeys,
  content: entry.content,
  enabled: entry.enabled,
  constant: entry.constant,
  order: entry.order,
  priority: entry.priority,
  extra: {
    ...(entry.raw ?? {}),
    ...(entry.wholeWord ? { matchWholeWords: true } : {}),
    ...(entry.caseSensitive ? { caseSensitive: true } : {}),
  },
})

/** 格式层条目 → App 需要补的字段（导入用） */
export const toAppFields = (entry: WorldEntry) => {
  const extra = entry.extra ?? {}
  return {
    wholeWord: extra.matchWholeWords === true || extra.match_whole_words === true,
    caseSensitive: extra.caseSensitive === true || extra.case_sensitive === true,
    raw: extra,
  }
}
