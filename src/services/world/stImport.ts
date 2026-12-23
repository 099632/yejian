import type { CharacterCard } from '../cards.js'
import type { WorldBook, WorldEntry } from '../worldbookFormat.js'
import type { WorldLoreEntry, WorldPack } from '../../core/world/types.js'

/**
 * SillyTavern 角色卡 / 世界书 → 世界包（.world.json）。
 *
 * ST 的数据是「角色中心」的：一张卡只有一个角色，世界书是关键词条目；
 * 地点、日程、钩子不在 ST 数据里，所以这里只做能确定的映射：
 * - 卡 → cast（一个人物）+ background / opening
 * - character_book / 独立世界书 → lore
 * - 生成一个默认地点「故事舞台」，保证能开局；其余地点/日程用编辑器补
 */

const slug = (value: string): string => {
  const ascii = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return ascii || `st-${Date.now().toString(36)}`
}

const clean = (value: string | undefined | null): string => (value ?? '').trim()

const loreFromEntry = (entry: WorldEntry, index: number): WorldLoreEntry => ({
  id: `st-lore-${index}`,
  title: entry.name || entry.keys[0] || `条目 ${index + 1}`,
  content: entry.content,
  ...(entry.keys.length > 0 ? { tags: entry.keys.slice(0, 8) } : {}),
})

const loreOf = (entries: WorldEntry[]): WorldLoreEntry[] => {
  const seen = new Set<string>()
  const result: WorldLoreEntry[] = []
  for (const [index, entry] of entries.entries()) {
    const content = clean(entry.content)
    if (!content || seen.has(content)) {
      continue
    }
    seen.add(content)
    result.push(loreFromEntry(entry, index))
    if (result.length >= 200) {
      break
    }
  }
  return result
}

export type StImportInput = {
  card?: CharacterCard | null
  worldbook?: WorldBook | null
  /** 世界包名称；默认用卡名/书名 */
  name?: string
}

export const buildWorldPackFromSt = ({ card, worldbook, name }: StImportInput): WorldPack => {
  const cardName = clean(card?.name)
  const bookName = clean(worldbook?.name)
  const title = clean(name) || (cardName ? `${cardName} · 故事` : bookName || 'SillyTavern 导入')
  const stageId = 'story-stage'
  const stageDescription =
    clean(card?.scenario) ||
    'SillyTavern 转换生成的故事舞台；导入后可以在「编辑世界包」里补地点、日程和钩子。'
  const locations = [
    {
      id: stageId,
      name: '故事舞台',
      description: stageDescription,
    },
  ]
  const cast = card
    ? [
        {
          id: `st-cast-${slug(card.name)}`,
          name: card.name,
          role: 'companion' as const,
          persona: {
            public:
              [clean(card.description), clean(card.personality)].filter(Boolean).join('\n\n') ||
              '来自 SillyTavern 的角色卡。',
            ...(clean(card.systemPrompt) ? { private: clean(card.systemPrompt) } : {}),
            speech:
              clean(card.style) || clean(card.exampleDialogue) || '按角色卡的语气与台词习惯说话。',
          },
          home: stageId,
        },
      ]
    : []
  const entries = [...(card?.characterBook ?? []), ...(worldbook?.entries ?? [])]
  const lore = loreOf(entries)
  const background =
    [clean(card?.description), clean(card?.scenario)].filter(Boolean).join('\n\n') ||
    clean(worldbook?.description) ||
    '由 SillyTavern 角色卡与世界书转换；导入后可继续补世界背景。'
  const tags = card?.tags?.filter(Boolean).slice(0, 12) ?? []

  return {
    schemaVersion: 1,
    id: `st-${slug(title)}-${Date.now().toString(36)}`,
    title,
    version: '1.0',
    genre: 'SillyTavern',
    tone: '',
    description: clean(card?.creatorNotes) || clean(worldbook?.description) || '',
    background,
    ...(lore.length > 0 ? { lore } : {}),
    author: clean(card?.creator) || '',
    rules: {
      timeUnit: 'slot',
      modules: { affinity: true, schedule: false, economy: false },
      ...(clean(card?.firstMessage) ? { opening: clean(card?.firstMessage) } : {}),
    },
    playerRoles: ['protagonist', 'observer'],
    defaultRole: 'protagonist',
    cast,
    locations,
    activities: [],
    hooks: [],
    meta: {
      tags,
      license: '按原角色卡/世界书许可使用（同人二创请注明出处）',
      source: cardName
        ? `SillyTavern 角色卡：${cardName}${bookName ? `；世界书：${bookName}` : ''}`
        : `SillyTavern 世界书：${bookName || '未命名'}`,
    },
  }
}

/** AI 补全用的提示词：以离线转换结果为底，补地点/日程/钩子；只输出完整世界包 JSON */
export const buildStCompletionPrompt = ({
  card,
  worldbook,
  draft,
}: {
  card?: CharacterCard | null
  worldbook?: WorldBook | null
  draft: WorldPack
}): { system: string; user: string } => {
  const cardText = card
    ? [
        `角色卡：${card.name}`,
        card.description,
        card.personality,
        card.scenario,
        card.firstMessage,
        card.systemPrompt,
        card.exampleDialogue,
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 8000)
    : '（没有角色卡，只有世界书）'
  const bookText = (worldbook?.entries ?? [])
    .slice(0, 80)
    .map((entry) => `【${entry.name || entry.keys.join('/')}】${entry.content.slice(0, 500)}`)
    .join('\n\n')
    .slice(0, 8000)
  const system = `你是世界包编辑器。用户把 SillyTavern 的角色卡/世界书离线转换成了下面的世界包草稿，现在请你补全成可玩的文游世界包。只输出 JSON，不要解释、不要 markdown 代码块。

结构必须严格如下：
{
  "schemaVersion": 1,
  "id": "小写英文连字符",
  "title": "世界名",
  "genre": "类型",
  "tone": "基调",
  "description": "一句话简介",
  "background": "世界观正文",
  "rules": {
    "timeUnit": "slot",
    "modules": { "affinity": true, "schedule": true, "economy": false },
    "taboos": [],
    "opening": "开场白"
  },
  "playerRoles": ["protagonist", "observer"],
  "defaultRole": "protagonist",
  "cast": [{
    "id": "小写英文连字符",
    "name": "角色名",
    "role": "companion | resident | npc | antagonist",
    "persona": { "public": "公开人设", "private": "", "speech": "说话方式", "boundaries": [] },
    "home": "地点 id",
    "schedule": [{ "slot": "morning|afternoon|evening|night", "location": "地点 id", "activity": "在做什么" }],
    "relations": {},
    "knowledge": []
  }],
  "locations": [{ "id": "小写英文连字符", "name": "地点名", "description": "一句话描述" }],
  "activities": [{ "id": "小写英文连字符", "title": "活动名", "location": "地点 id", "effects": [], "narrative": { "brief": "一句话", "staticText": "执行时的一段文字", "llmBrief": "让模型怎么写的提示" } }],
  "hooks": [{ "id": "小写英文连字符", "title": "事件名", "trigger": { "week": 1, "slot": "evening" }, "once": true, "effects": [], "narrative": { "brief": "一句话", "staticText": "触发时的一段文字", "llmBrief": "让模型怎么写的提示" } }],
  "lore": [{ "id": "小写英文连字符", "title": "条目标题", "content": "正文", "tags": ["关键词"] }],
  "meta": { "tags": [], "license": "同人二创", "source": "SillyTavern 转换" }
}

规则：
- 保留草稿里的角色名、开场白和已有设定，不要改人物身份。
- 根据角色卡/世界书推断 3–6 个地点；cast.home 和 schedule.location 必须引用已存在的地点 id。
- 每个主要角色 2–4 条 schedule；不要给所有角色排满。
- 可以补 2–4 个日常活动、2–4 个事件钩子；没有依据就不要编。
- id 一律小写英文 + 连字符；名字保留中文。
- 只输出 JSON。`
  const user = `【离线转换的草稿】\n${JSON.stringify(draft).slice(0, 12000)}\n\n【角色卡】\n${cardText}\n\n【世界书】\n${bookText || '（无）'}\n\n请输出补全后的完整世界包 JSON。`
  return { system, user }
}
