import { useSettings } from '../settings.js'
import { buildSystemPrompt } from './systemPrompt.js'
import { getVisibleMessages } from './branches.js'
import { getContextRounds } from './reply.js'
import { selectNotesForPrompt } from './noteSelection.js'
import type { Message, Session, SessionMemory } from './types.js'

/** 上下文上限按官方 1M 估算；只用来给用户看趋势，不参与服务端截断。 */
export const CONTEXT_LIMIT_TOKENS = 1_000_000
/** 到 45% 且用户关了自动整理时，提示一次建议手动整理。 */
export const AUTO_MEMORY_HINT_TOKENS = 450_000
/** 自动整理触发线：上下文到 45% 后台整理一次（与竞品 DS-Lite 对齐，避免长会话每轮拖全量历史）。 */
export const AUTO_MEMORY_TOKENS = 450_000
/** 安全线：超过这里就可能被服务端直接拒绝；不再自动整理，只拦下并提示手动整理。 */
/** 1M 上下文里给最大输出和校准留出余量：600k 输入 + 384k 输出 + 余量。 */
export const AUTO_MEMORY_HARD_TOKENS = 600_000

export type ContextLevel = 'low' | 'mid' | 'high'

export type ContextUsage = {
  usedTokens: number
  limitTokens: number
  ratio: number
  /** 仍进入请求的完整问答轮数 */
  rounds: number
  /** 已折叠进记忆的轮数 */
  foldedRounds: number
  level: ContextLevel
}

const CJK_RANGES: [number, number][] = [
  [0x3000, 0x303f],
  [0x3040, 0x30ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xff00, 0xffef],
]

const isWide = (code: number) => CJK_RANGES.some(([start, end]) => code >= start && code <= end)

/**
 * 本地 token 粗估：中日韩字符按 0.75 token，其他按 0.3 token。
 * 官方没有提供离线分词器，这个数字只用于展示趋势与触发整理。
 */
export const estimateTokens = (text: string): number => {
  let cost = 0
  for (const char of text) {
    cost += isWide(char.codePointAt(0) ?? 0) ? 0.75 : 0.3
  }
  return Math.ceil(cost)
}

const estimateMessage = (message: Message): number => {
  if (message.role === 'user') {
    let tokens = estimateTokens(message.content) + 8
    for (const file of message.files) {
      tokens += file.isImage ? 1024 : 2048
    }
    return tokens
  }
  let tokens = 8
  for (const block of message.blocks) {
    if (block.type === 'text') {
      tokens += estimateTokens(block.text)
    }
  }
  return tokens
}

const foldedSet = (memory: SessionMemory | undefined): ReadonlySet<string> =>
  new Set(memory?.foldedIds ?? [])

/** 当前仍会进入上下文的完整问答轮（已折叠的不算）。 */
export const getActiveRounds = (session: Session) => {
  const folded = foldedSet(session.memory)
  return getContextRounds(getVisibleMessages(session)).filter(
    ([, reply]) => !folded.has(reply.id)
  )
}

/**
 * 顶栏/面板的三段配色：0–40% 蓝，40–60% 橙，60% 以上红。
 * 只用于提示趋势；自动整理（58%）和发送安全线是另外的逻辑。
 */
export const contextLevel = (ratio: number): ContextLevel =>
  ratio >= 0.6 ? 'high' : ratio >= 0.4 ? 'mid' : 'low'

type CacheEntry = {
  messages: Session['messages']
  memory: Session['memory']
  usage: ContextUsage
}
const cache = new WeakMap<Session, CacheEntry>()

/**
 * system 段（角色卡/人设/世界书/前情/作者注/记忆）也要计入预算。
 * 这里按“会话结构 + 人设设置”做轻量缓存，避免流式每帧重新拼 prompt。
 */
const systemCache = new WeakMap<Session, { signature: string; tokens: number }>()

const systemSignature = (session: Session): string => {
  const { roleplay } = useSettings.getState()
  return [
    session.cardId ?? '',
    (session.groupCardIds ?? []).join(','),
    session.authorNote ?? '',
    session.authorNotePosition ?? 'system',
    session.authorNoteDepth ?? 4,
    session.worldbookPosition ?? 'system',
    session.worldbookDepth ?? 4,
    session.continuity?.updatedAt ?? 0,
    session.memory?.updatedAt ?? 0,
    roleplay.activeCardId ?? '',
    roleplay.activePersonaId ?? '',
    roleplay.personaName,
    roleplay.personaText,
    roleplay.memoryNote,
    roleplay.narration,
    roleplay.innerThoughts,
  ].join('|')
}

const systemTokensOf = (session: Session): number => {
  const signature = systemSignature(session)
  const cached = systemCache.get(session)
  if (cached && cached.signature === signature) {
    return cached.tokens
  }
  const tokens = estimateTokens(buildSystemPrompt(session))
  systemCache.set(session, { signature, tokens })
  return tokens
}

/** 估算当前会话会发给模型的 token；消息与记忆对象没变时复用上次结果。 */
export const getContextUsage = (session: Session): ContextUsage => {
  const cached = cache.get(session)
  if (cached && cached.messages === session.messages && cached.memory === session.memory) {
    return cached.usage
  }
  const memory = session.memory
  let used = systemTokensOf(session)
  if (session.authorNote?.trim() && session.authorNotePosition === 'chat') {
    used += estimateTokens(session.authorNote)
  }
  // 必须和 systemPrompt 的选择器保持一致：只有实际会注入的笔记才计入预算。
  const recentText = getVisibleMessages(session)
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
  const selectedNotes = selectNotesForPrompt(memory?.notes ?? [], recentText)
  for (const note of selectedNotes) {
    used += estimateTokens(note.text) + 8
  }
  const rounds = getActiveRounds(session)
  for (const [question, reply] of rounds) {
    used += estimateMessage(question) + estimateMessage(reply)
  }
  const usage: ContextUsage = {
    usedTokens: used,
    limitTokens: CONTEXT_LIMIT_TOKENS,
    ratio: used / CONTEXT_LIMIT_TOKENS,
    rounds: rounds.length,
    foldedRounds: memory?.foldedRounds ?? 0,
    level: contextLevel(used / CONTEXT_LIMIT_TOKENS),
  }
  cache.set(session, { messages: session.messages, memory: session.memory, usage })
  return usage
}

export const contextPercent = (usage: ContextUsage): number => Math.round(usage.ratio * 100)

/**
 * 把 token 粗估折算成「字」展示：中文一字约 0.75 token。
 * 英文界面用 chars，避免出现「万字」。
 */
export const formatContextSize = (tokens: number, locale: string): string => {
  const chars = Math.round(tokens / 0.75)
  if (locale === 'en-US') {
    return chars >= 1_000_000
      ? `${(chars / 1_000_000).toFixed(1).replace(/\.0$/, '')}M chars`
      : chars >= 1_000
        ? `${(chars / 1_000).toFixed(1).replace(/\.0$/, '')}K chars`
        : `${chars} chars`
  }
  return chars >= 10_000
    ? `${(chars / 10_000).toFixed(1).replace(/\.0$/, '')} 万字`
    : chars >= 1_000
      ? `${(chars / 1_000).toFixed(1).replace(/\.0$/, '')} 千字`
      : `${chars} 字`
}
