import type { TranslationKey } from '../i18n/index.js'

export type FormatPresetId = 'narration' | 'letter' | 'script' | 'minimal' | 'mindblock'

export type FormatPreset = {
  id: FormatPresetId
  name: TranslationKey
  desc: TranslationKey
  instruction: string
}

const STORAGE_KEY = 'yejian:format-preset-sessions'

/** 给模型的格式指令；只影响文字排版，不涉及世界观或角色设定。 */
export const FORMAT_PRESETS: FormatPreset[] = [
  {
    id: 'narration',
    name: 'formatPresetNarration',
    desc: 'formatPresetNarrationDesc',
    instruction:
      '【本次输出格式】只输出正文，不要解释规则。旁白/动作单独成行，用反引号包裹，如 `她收起伞。`；角色名单独一行；对话以 | 开头单独一行，如 |明早还要赶路吗？；旁白与对话之间空一行；时间用 HH:MM 写在旁白前。不要用代码块包住整段，不要输出 HTML/CSS/JS。',
  },
  {
    id: 'letter',
    name: 'formatPresetLetter',
    desc: 'formatPresetLetterDesc',
    instruction:
      '【本次输出格式】用书信体：第一行称呼（如「致 旅人：」），正文分段，结尾另起一行写落款与时间。不要解释规则，不要输出 HTML/CSS/JS。',
  },
  {
    id: 'script',
    name: 'formatPresetScript',
    desc: 'formatPresetScriptDesc',
    instruction:
      '【本次输出格式】用剧本格式：场景标题单独一行；动作/旁白单独一行；角色名单独一行；对白单独一行。不要解释规则，不要输出 HTML/CSS/JS。',
  },
  {
    id: 'mindblock',
    name: 'formatPresetMindBlock',
    desc: 'formatPresetMindBlockDesc',
    instruction:
      '【本次输出格式】\n' +
      '- 正文照常输出，不要用代码块包住剧情、旁白或状态面板。\n' +
      '- 回复的最后另起一个代码块写「心理活动」，规则严格：\n' +
      '  1. 只用三个反引号，不要用单个反引号当分隔符；\n' +
      '  2. 开头的三个反引号和结尾的三个反引号都必须单独占一行，前后各空一行；代码块中间不能再出现任何反引号；\n' +
      '  3. 整条回复只允许出现这一对反引号，不要在一个回复里写多个代码块；\n' +
      '  4. 代码块里只放心理活动：每行不超过 25 个字符，超过就换行；诚实、直白、丰富；不要重复之前写过的内容；\n' +
      '  5. 代码块之外不要再解释规则，也不要输出 HTML/CSS/JS。\n' +
      '正例（按顺序）：先写正文 → 空一行 → 单独一行三个反引号 → 从下一行开始写心理活动（可多行）→ 最后单独一行三个反引号 → 结束，后面不再有文字。',
  },
  {
    id: 'minimal',
    name: 'formatPresetMinimal',
    desc: 'formatPresetMinimalDesc',
    instruction:
      '【本次输出格式】只保留必要动作与对话：每句动作/对话独立成行，少写长篇旁白，不使用代码块或 HTML/CSS。',
  },
]

const PRESET_MAP = new Map(FORMAT_PRESETS.map((preset) => [preset.id, preset]))

const load = (): Record<string, FormatPresetId> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    const result: Record<string, FormatPresetId> = {}
    for (const [sessionId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'string' && PRESET_MAP.has(value as FormatPresetId)) {
        result[sessionId] = value as FormatPresetId
      }
    }
    return result
  } catch {
    return {}
  }
}

const persist = (value: Record<string, FormatPresetId>) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    // 存储不可用时只影响本次会话
  }
}

export const getFormatPresetForSession = (sessionId: string | null): FormatPresetId | null => {
  if (!sessionId) {
    return null
  }
  return load()[sessionId] ?? null
}

export const setFormatPresetForSession = (sessionId: string, id: FormatPresetId | null) => {
  const value = load()
  if (id) {
    value[sessionId] = id
  }
  persist(
    Object.fromEntries(
      Object.entries(value).filter(([key]) => (id ? true : key !== sessionId))
    ) as Record<string, FormatPresetId>
  )
}

/** 取出给模型的格式指令；没选返回 null。 */
export const formatPresetInstruction = (id: FormatPresetId | null): string | null =>
  id ? (PRESET_MAP.get(id)?.instruction ?? null) : null
