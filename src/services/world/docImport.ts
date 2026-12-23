import { mergeSettingTexts, splitSettingText } from '../settingDocs.js'
import type { WorldPack } from '../../core/world/types.js'

/**
 * 把一份 Word / TXT / Markdown 设定文档拆成世界包草稿。
 * 离线版只做「标题分节 + 常见字段识别」：地点/人物/规则/设定各自成条目；
 * 更细的钩子、日程、关系交给「AI 拆解」（见 buildWorldDocPrompt）。
 */

type Section = { title: string; content: string }

const CATEGORY = {
  location: /(地点|场景|地图|区域|房间|场所)/,
  cast: /(人物|角色|npc|NPC|学生|老师|教授|居民)/,
  rules: /(规则|禁忌|校规|制度|限制|注意事项)/,
  opening: /(开场|开局|序章|引子)/,
  background: /(世界观|背景|简介|概述|世界设定)/,
  event: /(事件|剧情|钩子|主线|支线|时间线|日程)/,
} as const

const asSection = (title: string, content: string): Section => ({
  title: title.replace(/^#{1,6}\s*/, '').trim(),
  // 去掉正文里残留的标题记号，避免背景/设定里出现 "## 世界观"
  content: content
    .split('\n')
    .map((line) => line.replace(/^#{1,6}\s*/, '').trimEnd())
    .join('\n')
    .trim(),
})

const headingMatch = (title: string, pattern: RegExp) => pattern.test(title)

type Entity = { name: string; description: string; nameKey: string }

const NAME_KEYS = /^(姓名|名字|名称|角色名|人物|地点|场景|地点名)$/
const DESC_KEYS = /^(描述|简介|说明|人设|背景|备注|介绍)$/

/** Word 表格行：「表头：值 | 表头：值」，返回实体（姓名/地点列当名字） */
const parseTableEntity = (line: string): Entity | null => {
  if (!line.includes('|')) {
    return null
  }
  const pairs: Array<[string, string]> = []
  for (const part of line.split('|')) {
    const match = /^([^：:]{1,12})[：:]\s*(.+)$/.exec(part.trim())
    if (match) {
      pairs.push([match[1].trim(), match[2].trim()])
    }
  }
  if (pairs.length === 0) {
    return null
  }
  const namePair = pairs.find(([key]) => NAME_KEYS.test(key))
  if (!namePair || !namePair[1]) {
    return null
  }
  const descPair = pairs.find(([key]) => DESC_KEYS.test(key))
  const description =
    descPair?.[1] ??
    pairs
      .filter(([key]) => key !== namePair[0])
      .map(([, value]) => value)
      .join('；')
  return { name: namePair[1], description, nameKey: namePair[0] }
}

const parseEntities = (section: Section): Entity[] => {
  const lines = section.content
    .split(/\n+/)
    .map((line) => line.replace(/^[-*·•]\s*/, '').trim())
    .filter(Boolean)
  const entities: Entity[] = []
  for (const line of lines) {
    const tableEntity = parseTableEntity(line)
    if (tableEntity) {
      entities.push(tableEntity)
      continue
    }
    const match = /^([^：:]{1,24})[：:]\s*(.+)$/.exec(line)
    if (match) {
      const name = match[1].trim()
      entities.push({ name, description: match[2].trim(), nameKey: name })
      continue
    }
    // 没有冒号时，把短行当名字，下一行当描述
    if (line.length <= 20 && !/[。！？!?]$/.test(line)) {
      entities.push({ name: line, description: '', nameKey: line })
    } else if (entities.length > 0 && !entities.at(-1)?.description) {
      entities[entities.length - 1].description = line
    }
  }
  return entities.filter((item) => item.name.length > 0)
}

const idOf = (prefix: string, index: number) =>
  `${prefix}-${(index + 1).toString(36).padStart(2, '0')}`

const makeLocationId = (name: string, index: number) => {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return ascii.length >= 2 ? `loc-${ascii}` : idOf('loc', index)
}

/** 离线拆解：标题分节 → 地点 / 人物 / 规则 / 设定条目 */
export const docToWorldPackDraft = (
  input: string | Array<{ name: string; text: string }>,
  fileName = '世界设定'
): WorldPack => {
  const merged = Array.isArray(input) ? mergeSettingTexts(input) : null
  const text = merged ? merged.text : (input as string)
  const settledFileName = merged
    ? (input as Array<{ name: string; text: string }>)[0]?.name ?? fileName
    : fileName
  const clean = text.replace(/\r\n?/g, '\n').trim()
  const sections = splitSettingText(clean, '设定').map((chunk) =>
    asSection(chunk.title, chunk.content)
  )
  const fallback = sections.length > 0 ? sections : [asSection('设定', clean.slice(0, 12000))]
  const titleBase =
    sections
      .map((section) => section.title)
      .find((value) => value && !headingMatch(value, /^(设定|正文)$/)) ??
    settledFileName.replace(/\.(docx|txt|md|markdown)$/i, '')
  const title = titleBase.slice(0, 40) || (settledFileName || '导入的世界')

  const locationSections = fallback.filter((section) =>
    headingMatch(section.title, CATEGORY.location)
  )
  const castSections = fallback.filter((section) => headingMatch(section.title, CATEGORY.cast))
  const ruleSections = fallback.filter((section) => headingMatch(section.title, CATEGORY.rules))
  const openingSection = fallback.find((section) => headingMatch(section.title, CATEGORY.opening))
  const backgroundSections = fallback.filter((section) =>
    headingMatch(section.title, CATEGORY.background)
  )

  // 表格行可以在任何小节里：按表头（姓名/地点）归类，不再要求小节标题命中
  const isCastKey = (key: string) => /^(姓名|名字|角色名|人物)$/.test(key)
  const isLocationKey = (key: string) => /^(地点|场景|地点名)$/.test(key)
  const tableEntities = fallback.flatMap((section) => parseEntities(section))
  const dedupe = (items: Entity[]) => {
    const seen = new Set<string>()
    return items.filter((item) => {
      const key = item.name.trim()
      if (!key || seen.has(key)) {
        return false
      }
      seen.add(key)
      return true
    })
  }
  const locationDrafts = dedupe([
    ...locationSections.flatMap(parseEntities),
    ...tableEntities.filter((item) => isLocationKey(item.nameKey)),
  ]).slice(0, 80)
  const locations = locationDrafts.map((item, index) => ({
    id: makeLocationId(item.name, index),
    name: item.name.slice(0, 20),
    description: item.description || item.name,
    tags: ['public'],
    adjacent: [],
  }))

  const castDrafts = dedupe([
    ...castSections.flatMap(parseEntities),
    ...tableEntities.filter((item) => isCastKey(item.nameKey)),
  ]).slice(0, 80)
  const cast = castDrafts.map((item, index) => ({
    id: `npc-${(index + 1).toString(36)}`,
    name: item.name.slice(0, 20),
    role: 'npc' as const,
    persona: {
      public: (item.description || item.name).slice(0, 300),
      private: '（文档未提供，可在世界详情里补）',
      speech: '（文档未提供）',
      boundaries: ['（文档未提供）'],
    },
    home: locations[index % Math.max(locations.length, 1)]?.id ?? '',
    schedule: locations.length
      ? (['morning', 'afternoon', 'evening'] as const).map((slot) => ({
          at: slot,
          locationId: locations[index % locations.length].id,
        }))
      : [],
    relations: {},
    knowledge: [],
  }))

  const background = (backgroundSections.length > 0 ? backgroundSections : fallback)
    .map((section) => section.content)
    .join('\n\n')
    .slice(0, 12000)

  const taboos = ruleSections
    .flatMap((section) =>
      section.content
        .split(/\n+/)
        .map((line) => line.replace(/^[-*·•\d.、\s]+/, '').trim())
        .filter(Boolean)
    )
    .slice(0, 50)

  const lore = fallback
    .filter((section) => section.content.trim())
    .map((section, index) => ({
      id: idOf('lore', index),
      title: section.title.slice(0, 40) || `设定 ${index + 1}`,
      content: section.content.slice(0, 4000),
      tags: section.title
        .split(/[\s、，,：:·/|（）()【】《》]+/)
        .filter((word) => word.length >= 2)
        .slice(0, 4),
    }))
    .slice(0, 400)

  return {
    schemaVersion: 1,
    id: `imported-${Date.now().toString(36)}`,
    title,
    version: '1',
    genre: 'imported',
    tone: '从文档导入',
    description: (background || clean).replace(/\s+/g, ' ').slice(0, 160),
    background,
    author: '',
    rules: {
      timeUnit: 'slot',
      modules: { affinity: false, schedule: locations.length > 0, economy: false },
      ...(taboos.length > 0 ? { taboos } : {}),
      ...(openingSection?.content ? { opening: openingSection.content.slice(0, 800) } : {}),
    },
    playerRoles: ['protagonist', 'observer'],
    defaultRole: 'protagonist',
    cast,
    locations,
    activities: [],
    hooks: [],
    lore,
    meta: {
      tags: ['从文档导入'],
      license: '由用户自己的设定文档生成，版权归原作者所有。',
      source: '夜笺 · 文档拆解',
    },
  }
}

const SYSTEM_PROMPT = `你是「世界包拆解器」。用户会给你一份中文世界观/角色设定文档，你要把它拆成夜笺文游世界包的 JSON。

只输出 JSON，不要解释、不要 markdown 代码块。结构必须严格如下：
{
  "schemaVersion": 1,
  "id": "小写英文连字符",
  "title": "世界名",
  "genre": "类型",
  "tone": "基调",
  "description": "一句话简介",
  "author": "",
  "background": "世界观正文（可用原文压缩，2000字以内）",
  "rules": {
    "timeUnit": "slot",
    "modules": { "affinity": true, "schedule": true, "economy": false },
    "taboos": ["禁忌/校规/规则"],
    "opening": "开场白（可空）"
  },
  "playerRoles": ["protagonist", "observer"],
  "defaultRole": "protagonist",
  "cast": [{
    "id": "小写英文连字符",
    "name": "角色名",
    "role": "companion | resident | npc | antagonist",
    "persona": {
      "public": "公开人设（别人能看到的）",
      "private": "私下动机（可以留空字符串）",
      "speech": "说话方式",
      "boundaries": ["不会做的事"]
    },
    "home": "地点 id",
    "schedule": [{ "slot": "morning", "location": "地点 id", "activity": "在做什么" }],
    "relations": { "角色 id": 0 },
    "knowledge": ["知道的秘密"]
  }],
  "locations": [{ "id": "小写英文连字符", "name": "地点名", "description": "一句话描述", "tags": ["indoor"], "adjacent": ["地点 id"] }],
  "activities": [],
  "hooks": [],
  "lore": [{ "id": "小写英文连字符", "title": "设定条目标题", "content": "正文", "tags": ["关键词"] }],
  "meta": { "tags": [], "license": "", "source": "用户文档" }
}

规则：
- 先列 locations，再列 cast；cast.home 和 schedule.location 必须引用已存在的地点 id。
- 原文没有的人物/地点不要编造；不确定就少写。
- id 一律小写英文 + 连字符；名字保留中文。
- 每个角色尽量有 2–4 条 schedule（morning/afternoon/evening/night）。
- 文档里的事件/剧情放进 lore，不要编造成 hooks。
- 只输出 JSON。`

/** AI 拆解用的提示词：把文档截到 12000 字，避免超上下文 */
export const buildWorldDocPrompt = (text: string): { system: string; user: string } => ({
  system: SYSTEM_PROMPT,
  user: `下面是一份世界设定文档，请拆成世界包 JSON。文档开始：\n\n${text.slice(0, 12000)}`,
})

/** 从模型回复里抠出 JSON（容忍代码块/前后废话） */
export const parseWorldDocReply = (reply: string): unknown => {
  const stripped = reply
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()
  const start = stripped.indexOf('{')
  const end = stripped.lastIndexOf('}')
  if (start === -1 || end <= start) {
    return null
  }
  try {
    return JSON.parse(stripped.slice(start, end + 1))
  } catch {
    return null
  }
}
