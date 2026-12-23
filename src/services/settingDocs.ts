import { unzipSync } from 'fflate'

export type SettingChunk = {
  title: string
  content: string
  keys: string[]
}

const HEADING_STYLE = /^(?:heading|标题)\s*([1-6])$/
const HEADING_NUMBER = /^([1-6])$/

/** 把 Word 段落样式还原成标题级别；普通正文返回 0 */
const headingLevel = (style: string): number => {
  const value = style.trim().toLowerCase()
  if (!value) {
    return 0
  }
  const named = HEADING_STYLE.exec(value)
  if (named) {
    return Number(named[1])
  }
  // 中文版 Word 有时把「标题 1」的 styleId 存成 "1"
  const numbered = HEADING_NUMBER.exec(value)
  if (numbered) {
    return Number(numbered[1])
  }
  return 0
}

const paragraphText = (node: Element): string =>
  Array.from(node.getElementsByTagName('w:t'))
    .map((run) => run.textContent ?? '')
    .join('')

const paragraphLine = (node: Element): string => {
  const text = paragraphText(node)
  if (!text.trim()) {
    return ''
  }
  const style = node.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val') ?? ''
  const level = headingLevel(style)
  return level > 0 ? `${'#'.repeat(Math.min(level, 3))} ${text}` : text
}

/** 表格：首行当表头，每行转「表头：值 | 表头：值」；单列时直接输出文本 */
const tableLines = (table: Element): string[] => {
  const rows = Array.from(table.getElementsByTagName('w:tr'))
    .map((row) =>
      Array.from(row.getElementsByTagName('w:tc'))
        .map((cell) => paragraphText(cell).replace(/\s+/g, ' ').trim())
        .filter((cell) => cell.length > 0)
    )
    .filter((cells) => cells.length > 0)
  if (rows.length === 0) {
    return []
  }
  const [header, ...body] = rows
  if (body.length === 0) {
    return [header.map((cell) => cell).join(' | ')]
  }
  return body.map((cells) =>
    cells
      .map((cell, index) => {
        const key = header[index]?.trim()
        return key ? `${key}：${cell}` : cell
      })
      .join(' | ')
  )
}

const bodyBlocks = (doc: Document): Element[] => {
  const body = doc.getElementsByTagName('w:body')[0]
  if (body) {
    return Array.from(body.childNodes).filter(
      (node): node is Element => node.nodeType === 1
    )
  }
  const paragraphs = doc.getElementsByTagName('w:p')
  return Array.from(paragraphs)
}

/** 读取 .docx 的文字：标题样式还原成 # / ## / ###；表格转成一行一个实体 */
export const extractDocxText = (buffer: ArrayBuffer): string => {
  const files = unzipSync(new Uint8Array(buffer))
  const xmlBytes = files['word/document.xml']
  if (!xmlBytes) {
    throw new Error('不是有效的 .docx 文件')
  }
  const xml = new TextDecoder().decode(xmlBytes)
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const lines: string[] = []
  for (const node of bodyBlocks(doc)) {
    const name = node.nodeName.toLowerCase()
    if (name.endsWith('tbl')) {
      lines.push(...tableLines(node))
      continue
    }
    if (name.endsWith('p')) {
      const line = paragraphLine(node)
      if (line) {
        lines.push(line)
      }
      continue
    }
    // 其他容器（sdt 等）按段落顺序展开
    const paragraphs = Array.from(node.getElementsByTagName('w:p'))
    for (const paragraph of paragraphs) {
      const line = paragraphLine(paragraph)
      if (line) {
        lines.push(line)
      }
    }
  }
  return lines.join('\n\n')
}

/** 单次导入允许的纯文字上限；超过时只取前面部分，避免把本地存储写爆 */
export const MAX_SETTING_TEXT = 1_200_000
/** 单条世界书太长会每次都挤占预算 */
const MAX_CHUNK = 1600
const MAX_CHUNKS = 800

/** 读取 TXT / Markdown / DOCX 的文字；不上传文件 */
export const extractSettingText = async (file: File): Promise<string> => {
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
    return new TextDecoder().decode(await file.arrayBuffer())
  }
  if (lower.endsWith('.docx')) {
    return extractDocxText(await file.arrayBuffer())
  }
  throw new Error('只支持 TXT / MD / DOCX')
}

const cleanHeading = (line: string) =>
  line
    .replace(/^#{1,6}\s*/, '')
    .replace(/^第[一二三四五六七八九十百千万0-9]+[章节回部篇]\s*[：:、.-]?\s*/, '')
    .replace(/^[一二三四五六七八九十]+[、.．]\s*/, '')
    .replace(/^\d+(\.\d+)*[、.．)]\s*/, '')
    .trim()

const keysOf = (title: string): string[] => {
  const clean = cleanHeading(title)
  const parts = clean
    .split(/[\s、，,：:·/|（）()【】《》]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 2)
  const keys = [...new Set([clean, ...parts])].filter((key) => key.length >= 2 && key.length <= 20)
  return keys.length > 0 ? keys.slice(0, 6) : [clean.slice(0, 12)].filter(Boolean)
}

/**
 * 纯分隔线：只当视觉分隔，不产生新条目。
 * 覆盖 `---`、`===`、`***`、`——`、`--`、`··`、`◆◆` 等：
 * 只要整行没有任何字母/数字/汉字，就按分隔线处理（避免被当成条目标题）。
 */
export const isSeparatorLine = (line: string) => {
  const raw = line.trim()
  if (!raw) {
    return false
  }
  return !/[\p{L}\p{N}]/u.test(raw)
}

const stripHeadingDecoration = (line: string) =>
  line
    .replace(/^\s*#{1,6}\s*/, '')
    .replace(/^\s*\*\*(.+?)\*\*\s*$/, '$1')
    .replace(/^\s*__(.+?)__\s*$/, '$1')
    .trim()

/**
 * 判断一行是不是条目标题，能识别：
 * Markdown 标题、第X章/节、一、/（一）、1./1.1、【标题】、[标题]、《标题》、独立的加粗短行。
 * 编号列表/加粗短行要求足够短且不以句末标点结尾，避免把正文当标题。
 */
const headingOf = (
  line: string,
  fallbackTitle: string,
  context: { prevBlank: boolean; nextNonEmpty: boolean; bodyEmpty: boolean } = {
    prevBlank: false,
    nextNonEmpty: false,
    bodyEmpty: false,
  }
): string | null => {
  const raw = line.trim()
  if (!raw || isSeparatorLine(raw)) {
    return null
  }
  const cleaned = stripHeadingDecoration(raw)
  const short = cleaned.length <= 32 && !/[。；;，,]$/.test(cleaned)
  if (/^#{1,6}\s+/.test(raw)) {
    return cleaned
  }
  if (/^【[^】]{1,30}】$/.test(raw) || /^\[[^\]]{1,30}\]$/.test(raw) || /^《[^》]{1,30}》$/.test(raw)) {
    return cleaned.replace(/^[【[《]/, '').replace(/[】\]》]$/, '').trim()
  }
  if (/^第[一二三四五六七八九十百千万0-9]+[章节回部篇]/.test(cleaned)) {
    return cleaned
  }
  if (/^[一二三四五六七八九十]+[、.．]/.test(cleaned) || /^[（(][一二三四五六七八九十]+[）)]/.test(cleaned)) {
    return cleaned
  }
  if (/^\d+(?:\.\d+)*[、.．)]\s*\S/.test(cleaned) && short) {
    return cleaned
  }
  // 独立成行的加粗短句（**xxx** 已被剥成 xxx，此时 raw 里还带 **）
  if (/^\*\*.+\*\*$/.test(raw) && short) {
    return cleaned
  }
  // 没有标记的短标题（世界书里很常见，如「旧神信仰」单独一行）：
  // 只有前面是空行/新段开头、下一行有正文、且本身很短无标点时才当标题。
  if (
    short &&
    cleaned.length <= 20 &&
    (context.bodyEmpty || context.prevBlank) &&
    context.nextNonEmpty &&
    /[\p{L}]/u.test(cleaned) &&
    !/[：:。；;，,！!？?]/.test(cleaned)
  ) {
    return cleaned
  }
  if (cleaned === fallbackTitle) {
    return null
  }
  return null
}

const firstMeaningfulLine = (body: string): string => {
  const line = body
    .split('\n')
    .map((item) => item.trim())
    .find((item) => item && !isSeparatorLine(item))
  if (!line) {
    return ''
  }
  return line.replace(/^#{1,6}\s*/, '').replace(/^[【[《]/, '').replace(/[】\]》]$/, '').trim().slice(0, 24)
}

const titleOfChunk = (title: string, body: string, index: number, fallbackTitle: string): string => {
  const usable = title && title !== fallbackTitle ? title : firstMeaningfulLine(body)
  const base = usable || fallbackTitle
  return index === 0 ? base : `${base}（${index + 1}）`
}

const splitLong = (title: string, body: string, fallbackTitle = '设定'): { title: string; content: string }[] => {
  if (body.length <= MAX_CHUNK) {
    return [{ title: titleOfChunk(title, body, 0, fallbackTitle), content: body }]
  }
  const paragraphs = body.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean)
  const chunks: { title: string; content: string }[] = []
  let current = ''
  const push = () => {
    if (current.trim()) {
      chunks.push({ title: titleOfChunk(title, current, chunks.length, fallbackTitle), content: current.trim() })
      current = ''
    }
  }
  for (const paragraph of paragraphs.length > 0 ? paragraphs : [body]) {
    if (paragraph.length > MAX_CHUNK) {
      push()
      for (let start = 0; start < paragraph.length; start += MAX_CHUNK) {
        const piece = paragraph.slice(start, start + MAX_CHUNK)
        chunks.push({ title: titleOfChunk(title, piece, chunks.length, fallbackTitle), content: piece })
      }
      continue
    }
    if (current.length + paragraph.length + 2 > MAX_CHUNK) {
      push()
    }
    current += `${current ? '\n\n' : ''}${paragraph}`
  }
  push()
  return chunks
}

/**
 * 把设定集拆成可做世界书的条目：先按标题/章节切，再按长度切。
 * 世界书只注入命中的条目，不应把整份 2.5MB 文档每轮塞进去。
 */
export const splitSettingText = (raw: string, fallbackTitle = '设定'): SettingChunk[] => {
  const text = raw.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').trim()
  if (!text) {
    return []
  }
  const limited = text.slice(0, MAX_SETTING_TEXT)
  const lines = limited.split('\n')
  const sections: { title: string; lines: string[] }[] = []
  let title = fallbackTitle
  let body: string[] = []
  const flush = () => {
    const content = body.join('\n').trim()
    if (content) {
      sections.push({ title, lines: body })
    }
    body = []
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    if (isSeparatorLine(line)) {
      // 视觉分隔线：既不进正文，也不产生新条目
      continue
    }
    const prev = lines[index - 1]
    const next = lines[index + 1]
    const heading = headingOf(line, fallbackTitle, {
      prevBlank: !prev || !prev.trim() || isSeparatorLine(prev),
      nextNonEmpty: Boolean(next && next.trim() && !isSeparatorLine(next)),
      bodyEmpty: body.every((item) => !item.trim()),
    })
    if (heading) {
      flush()
      title = cleanHeading(heading) || fallbackTitle
      body.push(line.trim())
    } else {
      body.push(line)
    }
  }
  flush()
  if (sections.length === 0) {
    sections.push({ title: fallbackTitle, lines })
  }
  const chunks = sections.flatMap((section) =>
    splitLong(section.title || fallbackTitle, section.lines.join('\n').trim(), fallbackTitle)
  )
  return chunks.slice(0, MAX_CHUNKS).flatMap((chunk) => {
    const content = chunk.content.trim()
    if (!content) {
      return []
    }
    const title = chunk.title || fallbackTitle
    // 没有真标题的条目（fallback/正文首行）不要拿书名当关键词，否则命中一个词就把整本塞进去
    let keys = keysOf(title)
    if (title === fallbackTitle) {
      keys = keysOf(firstMeaningfulLine(content) || content.slice(0, 24))
    }
    if (keys.length === 0) {
      keys = keysOf(content.slice(0, 40))
    }
    return [{ title, content, keys }]
  })
}

export type ParsedWorldbookEntry = {
  title: string
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  constant: boolean
  order: number
  priority: number
  wholeWord: boolean
  caseSensitive: boolean
}

const stringList = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value
      .split(/[,，、\n]/)
      .map((item) => item.trim())
      .filter(Boolean)
  }
  return []
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const entriesOf = (book: Record<string, unknown>): unknown[] | null => {
  const entries = book.entries
  if (Array.isArray(entries)) {
    return entries
  }
  const record = asRecord(entries)
  return record ? Object.values(record) : null
}

/**
 * 识别酒馆常见世界书 JSON（SillyTavern World Info / V2 角色卡 character_book），
 * 直接按条目导入，保留原有 keys 与启用状态；识别不了返回 null，让调用方回退到文本切分。
 */
export const parseWorldbookJson = (
  raw: string
): { name: string; entries: ParsedWorldbookEntry[] } | null => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  const root = asRecord(parsed)
  const book: Record<string, unknown> | null =
    asRecord(root?.data)?.character_book != null
      ? (asRecord(asRecord(root?.data)?.character_book) as Record<string, unknown>)
      : asRecord(root?.character_book) != null
        ? (asRecord(root?.character_book) as Record<string, unknown>)
        : root && (Array.isArray(root.entries) || asRecord(root.entries))
          ? root
          : null
  const rawEntries = Array.isArray(parsed)
    ? parsed
    : book
      ? entriesOf(book)
      : null
  if (!rawEntries || rawEntries.length === 0) {
    return null
  }
  const bookRecord = asRecord(book)
  const name =
    (typeof bookRecord?.name === 'string' && bookRecord.name.trim()) ||
    (typeof root?.name === 'string' && root.name.trim()) ||
    ''
  const entries = rawEntries
    .map((item, index): ParsedWorldbookEntry | null => {
      const entry = asRecord(item)
      if (!entry) {
        return null
      }
      const content = typeof entry.content === 'string' ? entry.content : ''
      if (!content.trim()) {
        return null
      }
      const title =
        (typeof entry.comment === 'string' && entry.comment.trim()) ||
        (typeof entry.name === 'string' && entry.name.trim()) ||
        (typeof entry.title === 'string' && entry.title.trim()) ||
        `条目 ${index + 1}`
      return {
        title,
        keys: stringList(entry.keys ?? entry.key ?? entry.keywords),
        secondaryKeys: stringList(entry.secondary_keys ?? entry.secondaryKeys),
        content,
        enabled: entry.enabled !== false && entry.disable !== true,
        constant: entry.constant === true,
        order: typeof entry.order === 'number' ? entry.order : index + 1,
        priority: typeof entry.priority === 'number' ? entry.priority : 50,
        wholeWord: entry.match_whole_words === true || entry.wholeWord === true,
        caseSensitive: entry.case_sensitive === true || entry.caseSensitive === true,
      }
    })
    .filter((entry): entry is ParsedWorldbookEntry => Boolean(entry))
  return entries.length > 0 ? { name, entries } : null
}


/** 多文件合并：每个文件前加「## 文件名」小节，返回文本/字数/文件数 */
export const mergeSettingTexts = (
  files: Array<{ name: string; text: string }>
): { text: string; chars: number; files: number } => {
  const blocks = files
    .map((file) => {
      const title = file.name.replace(/\.(docx|txt|md|markdown)$/i, '').trim() || '设定'
      const content = file.text.replace(/\r\n?/g, '\n').trim()
      return content ? `## ${title}\n\n${content}` : ''
    })
    .filter(Boolean)
  const text = blocks.join('\n\n').slice(0, MAX_SETTING_TEXT)
  return { text, chars: text.length, files: files.length }
}
