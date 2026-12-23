import { splitSettingText } from './settingDocs.js'
import { parseWorldbookMarkdown } from './worldbookFormat.js'
import type { CardLoreEntry } from './cardFormat.js'

/**
 * Word 角色卡模板的本地解析：只认「标签：内容」这种固定写法，不调用任何模型。
 *
 * 支持两类内容：
 * - 角色字段：角色名 / 角色描述 / 性格 / 开场白 …（标签名固定，括号里的说明会被忽略）
 * - 角色设定书：`# 角色设定书` 之后按世界书条目的写法解析（## 条目 + 关键词： + 正文）
 *
 * 完全没有命中标签时返回 matched=false，调用方可以退回旧的「按标题拆条目」文档导入。
 */
export type CardDocxFields = {
  name?: string
  description?: string
  personality?: string
  style?: string
  rules?: string
  behavior?: string
  scenario?: string
  firstMessage?: string
  alternateGreetings?: string[]
  exampleDialogue?: string
  systemPrompt?: string
  postHistory?: string
  creatorNotes?: string
  tags?: string[]
  characterVersion?: string
  characterBook?: CardLoreEntry[]
}

export type CardDocxParse = {
  fields: CardDocxFields
  matched: boolean
}

/** 标签名（括号内的说明会被丢弃，方便在模板里直接写「角色描述（写外貌…）：」） */
const LABELS: Record<string, Exclude<keyof CardDocxFields, 'characterBook'>> = {
  角色名: 'name',
  名字: 'name',
  名称: 'name',
  角色描述: 'description',
  描述: 'description',
  人设: 'description',
  性格: 'personality',
  说话风格: 'style',
  语气: 'style',
  风格: 'style',
  行为准则: 'rules',
  规则: 'rules',
  互动模式: 'behavior',
  场景: 'scenario',
  初始场景: 'scenario',
  开场白: 'firstMessage',
  第一句话: 'firstMessage',
  备选开场白: 'alternateGreetings',
  示例对话: 'exampleDialogue',
  系统提示: 'systemPrompt',
  最后指令: 'postHistory',
  作者备注: 'creatorNotes',
  备注: 'creatorNotes',
  标签: 'tags',
  版本: 'characterVersion',
}

const BOOK_HEADING = /^#{0,3}\s*【?\s*角色设定书\s*】?\s*$/
// 标签行允许带很长的括号说明（模板里就是「角色描述（写外貌…）：」这种写法）
const LABEL_LINE = /^([^：:]{1,120})\s*[：:]\s*(.*)$/

/** 列表类字段：换行、中文逗号、顿号、分号都算分隔 */
const splitItems = (value: string): string[] =>
  value
    .split(/[\n、,，;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)

const cleanLines = (lines: string[]): string =>
  lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

export const parseCardDocxText = (raw: string, fallbackName = ''): CardDocxParse => {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const bookStart = lines.findIndex((line) => BOOK_HEADING.test(line.trim()))
  const fieldLines = bookStart >= 0 ? lines.slice(0, bookStart) : lines
  const bookLines = bookStart >= 0 ? lines.slice(bookStart + 1) : []

  const values = new Map<Exclude<keyof CardDocxFields, 'characterBook'>, string[]>()
  let current: Exclude<keyof CardDocxFields, 'characterBook'> | null = null
  for (const rawLine of fieldLines) {
    const line = rawLine.trim()
    if (!line) {
      if (current) {
        values.get(current)?.push('')
      }
      continue
    }
    // 标题只用于排版，不参与字段解析
    if (line.startsWith('#')) {
      continue
    }
    const match = LABEL_LINE.exec(line)
    if (match) {
      const label = match[1].replace(/[（(].*$/, '').replace(/[（(]/g, '').trim()
      const field = LABELS[label]
      if (field) {
        const inline = match[2].trim()
        values.set(field, inline ? [inline] : [])
        current = field
        continue
      }
    }
    // 标签前面的说明文字（current 为空）直接忽略，避免混进字段
    if (current) {
      values.get(current)?.push(line)
    }
  }

  const fields: CardDocxFields = {}
  for (const [field, linesOfField] of values) {
    const text = cleanLines(linesOfField)
    if (!text) {
      continue
    }
    if (field === 'tags') {
      const items = splitItems(text)
      if (items.length > 0) {
        fields.tags = items
      }
      continue
    }
    if (field === 'alternateGreetings') {
      // 开场白一句一行，不能像标签那样按逗号拆（台词里本来就有逗号）
      const items = text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && line !== '---')
      if (items.length > 0) {
        fields.alternateGreetings = items
      }
      continue
    }
    fields[field] = text
  }

  const bookText = bookLines.join('\n').trim()
  if (bookText) {
    const parsed = parseWorldbookMarkdown(bookText, fallbackName)
    const entries: CardLoreEntry[] =
      parsed?.entries ??
      splitSettingText(bookText, fallbackName).map((chunk, index) => ({
        name: chunk.title || `设定 ${index + 1}`,
        keys: chunk.keys,
        secondaryKeys: [],
        content: chunk.content,
        enabled: true,
        constant: false,
        order: index + 1,
        priority: 50,
      }))
    if (entries.length > 0) {
      fields.characterBook = entries
    }
  }

  return { fields, matched: Object.keys(fields).length > 0 }
}
