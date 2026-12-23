import type { WorldCastMember, WorldLocation, WorldLoreEntry, WorldPack } from '../../core/world/types.js'
import { runStreamText } from '../ai/streamText.js'
import { buildWorldDocPrompt, parseWorldDocReply } from './docImport.js'

/** 每批交给模型的最大字数：8k 字 ≈ 8–12k token，单次输出可控 */
export const AI_BATCH_CHARS = 8000

/** deepseek-flash 价格（元/百万 token），与 usage.ts 保持一致 */
const INPUT_PRICE = 2
const OUTPUT_PRICE = 8

export type WorldAiEstimate = {
  batches: number
  inputTokens: number
  outputTokens: number
  /** 预计花费（元） */
  cost: number
}

/** 导入前的费用预估：按字符数粗算，误差主要来自输出 JSON 长度 */
export const estimateWorldAi = (chars: number): WorldAiEstimate => {
  const batches = Math.max(1, Math.ceil(chars / AI_BATCH_CHARS))
  const inputTokens = Math.ceil(chars * 1.2) + batches * 700
  const outputTokens = batches * 1200
  const cost = (inputTokens / 1_000_000) * INPUT_PRICE + (outputTokens / 1_000_000) * OUTPUT_PRICE
  return { batches, inputTokens, outputTokens, cost: Math.round(cost * 100) / 100 }
}

export type WorldAiResult = {
  cast: WorldCastMember[]
  locations: WorldLocation[]
  lore: WorldLoreEntry[]
  taboos: string[]
  opening: string
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const castOf = (raw: unknown): WorldCastMember | null => {
  const item = asObject(raw)
  const name = textOf(item?.name)
  const persona = asObject(item?.persona)
  if (!item || !name) {
    return null
  }
  return {
    id: textOf(item.id) || `npc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    role: (['companion', 'resident', 'npc', 'antagonist'] as const).includes(item.role as never)
      ? (item.role as WorldCastMember['role'])
      : 'npc',
    persona: {
      public: textOf(persona?.public),
      ...(textOf(persona?.private) ? { private: textOf(persona?.private) } : {}),
      speech: textOf(persona?.speech),
      ...(asArray(persona?.boundaries).length
        ? { boundaries: asArray(persona?.boundaries).map(textOf).filter(Boolean) }
        : {}),
    },
    ...(textOf(item.home) ? { home: textOf(item.home) } : {}),
    knowledge: asArray(item.knowledge).map(textOf).filter(Boolean),
  }
}

const locationOf = (raw: unknown): WorldLocation | null => {
  const item = asObject(raw)
  const name = textOf(item?.name)
  if (!item || !name) {
    return null
  }
  return {
    id: textOf(item.id) || `loc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    ...(textOf(item.description) ? { description: textOf(item.description) } : {}),
  }
}

const loreOf = (raw: unknown): WorldLoreEntry | null => {
  const item = asObject(raw)
  const title = textOf(item?.title)
  const content = textOf(item?.content)
  if (!item || !title || !content) {
    return null
  }
  return {
    id: textOf(item.id) || `lore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    content,
    ...(asArray(item.tags).length ? { tags: asArray(item.tags).map(textOf).filter(Boolean) } : {}),
  }
}

/** 单批回复（世界包 JSON 片段）→ 抽取需要的字段 */
export const parseAiBatchReply = (reply: string): WorldAiResult => {
  const raw = parseWorldDocReply(reply)
  const obj = asObject(raw)
  if (!obj) {
    return { cast: [], locations: [], lore: [], taboos: [], opening: '' }
  }
  const rules = asObject(obj.rules)
  return {
    cast: asArray(obj.cast).map(castOf).filter((item): item is WorldCastMember => item !== null),
    locations: asArray(obj.locations)
      .map(locationOf)
      .filter((item): item is WorldLocation => item !== null),
    lore: asArray(obj.lore).map(loreOf).filter((item): item is WorldLoreEntry => item !== null),
    taboos: asArray(rules?.taboos).map(textOf).filter(Boolean),
    opening: textOf(rules?.opening),
  }
}

const dedupeByName = <T extends { name: string }>(items: T[]): T[] => {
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

const dedupeByTitle = <T extends { title: string }>(items: T[]): T[] => {
  const seen = new Set<string>()
  return items.filter((item) => {
    const key = item.title.trim()
    if (!key || seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

/** 把 AI 分批结果合并进离线草稿：按名字/标题去重，离线已有条目优先 */
export const applyAiToPack = (pack: WorldPack, ai: WorldAiResult): WorldPack => {
  const cast = dedupeByName([...pack.cast, ...ai.cast])
  const locations = dedupeByName([...pack.locations, ...ai.locations])
  const lore = dedupeByTitle([...(pack.lore ?? []), ...ai.lore])
  const taboos = [...new Set([...(pack.rules.taboos ?? []), ...ai.taboos])].slice(0, 50)
  const opening = pack.rules.opening?.trim() || ai.opening
  return {
    ...pack,
    cast,
    locations,
    ...(lore.length > 0 ? { lore: lore.slice(0, 400) } : {}),
    rules: {
      ...pack.rules,
      ...(taboos.length > 0 ? { taboos } : {}),
      ...(opening ? { opening } : {}),
    },
  }
}

/** 按段落边界切批（每批 ≤ AI_BATCH_CHARS），保留换行 */
export const splitForAi = (text: string, limit = AI_BATCH_CHARS): string[] => {
  const clean = text.replace(/\r\n?/g, '\n').trim()
  const chunks: string[] = []
  let rest = clean
  while (rest.length > limit) {
    const window = rest.slice(0, limit)
    const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('\n'))
    const end = cut > limit * 0.4 ? cut : limit
    chunks.push(rest.slice(0, end).trim())
    rest = rest.slice(end).trim()
  }
  if (rest) {
    chunks.push(rest)
  }
  return chunks
}

export type AnalyzeOptions = {
  /** 每完成一批回调一次：已完成批次数 / 总批次 */
  onProgress?: (done: number, total: number) => void
  signal?: AbortSignal
}

/**
 * AI 辅助分析：把长文档按 8k 字分批抽取结构，合并去重。
 * 单批失败会中断并抛出——调用方应保留离线拆解结果作为兜底。
 */
export const analyzeWorldDoc = async (
  text: string,
  options: AnalyzeOptions = {}
): Promise<WorldAiResult> => {
  const chunks = splitForAi(text)
  const total = chunks.length
  const merged: WorldAiResult = { cast: [], locations: [], lore: [], taboos: [], opening: '' }
  for (let index = 0; index < chunks.length; index += 1) {
    if (options.signal?.aborted) {
      throw new DOMException('已取消', 'AbortError')
    }
    const prompt = buildWorldDocPrompt(chunks[index] ?? '')
    // 结构化抽取不需要思考，关掉省时间/省预算
    const result = await runStreamText({
      system: prompt.system,
      user: prompt.user,
      maxTokens: 3000,
      thinking: false,
      ...(options.signal ? { signal: options.signal } : {}),
    })
    const part = parseAiBatchReply(result.text)
    merged.cast.push(...part.cast)
    merged.locations.push(...part.locations)
    merged.lore.push(...part.lore)
    merged.taboos.push(...part.taboos)
    if (!merged.opening && part.opening) {
      merged.opening = part.opening
    }
    options.onProgress?.(index + 1, total)
  }
  return {
    cast: dedupeByName(merged.cast),
    locations: dedupeByName(merged.locations),
    lore: dedupeByTitle(merged.lore),
    taboos: [...new Set(merged.taboos)].slice(0, 50),
    opening: merged.opening,
  }
}
