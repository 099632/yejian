import { getActiveProtocol, useSettings } from '../settings.js'
import { buildSystemPrompt } from './systemPrompt.js'
import { getVisibleMessages } from './branches.js'
import { getContextRounds } from './reply.js'
import { selectNotesForPrompt } from './noteSelection.js'
import { getModelSpec, inferContextWindow } from './modelSpec.js'
import { createLatestReminder } from './latestReminder.js'
import { buildSessionWorldbook, buildSessionWorldbookRoster } from './worldbookPrompt.js'
import { effectiveReplyTarget } from './replyTarget.js'
import type { Message, Session, SessionMemory } from './types.js'

/** 模型未知时按 128k 保守处理：宁可早点整理，也不要被服务端直接拒绝。 */
export const DEFAULT_CONTEXT_WINDOW = 128_000
/** 自动整理触发线：上下文到 58% 后台整理一次（留余量到 60% 安全线）。 */
export const AUTO_MEMORY_RATIO = 0.58
/** 小提醒线：到这个比例就在输入框上方常驻一条“建议整理”，但不拦发送。 */
export const CONTEXT_WARN_RATIO = 0.75

/**
 * 当前模型真实的上下文窗口。
 * 官方 Flash 按 1M 算；第三方/未知模型按 128k 算；模型能力表以后可以逐条覆盖。
 */
export const contextWindowTokens = (): number => {
  const { model, apiProvider, apiOrigin, contextWindowOverride } = useSettings.getState()
  if (contextWindowOverride > 0) {
    return contextWindowOverride
  }
  const spec = getModelSpec(model, getActiveProtocol(), apiProvider, Boolean(apiOrigin))
  return spec.contextWindow ?? inferContextWindow(model) ?? DEFAULT_CONTEXT_WINDOW
}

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
 * 只用于提示趋势；自动整理（58%）是另外的逻辑。
 */
export const contextLevel = (ratio: number): ContextLevel =>
  ratio >= 0.6 ? 'high' : ratio >= 0.4 ? 'mid' : 'low'

type CacheEntry = {
  messages: Session['messages']
  memory: Session['memory']
  signature: string
  usage: ContextUsage
}
const cache = new WeakMap<Session, CacheEntry>()

/** system 段（角色卡/人设/世界书/前情/作者注/记忆/篇幅）也要计入预算。 */
const systemCache = new WeakMap<Session, { signature: string; tokens: number }>()

/**
 * 估算签名：所有会影响 system 段或世界书匹配的设置。
 * 任何一项变了就重算，避免改了篇幅/世界书后百分比不动。
 */
const usageSignature = (session: Session): string => {
  const { roleplay, worldbookEnabled, worldbookMaxChars } = useSettings.getState()
  return [
    session.cardId ?? '',
    (session.groupCardIds ?? []).join(','),
    (session.worldbookBookIds ?? []).join(','),
    session.authorNote ?? '',
    session.authorNotePosition ?? 'system',
    session.authorNoteDepth ?? 4,
    session.worldbookPosition ?? 'system',
    session.worldbookDepth ?? 4,
    session.continuity?.updatedAt ?? 0,
    session.memory?.updatedAt ?? 0,
    session.messages.length,
    session.messages.at(-1)?.id ?? '',
    session.replyMinChars ?? 'follow',
    roleplay.activeCardId ?? '',
    roleplay.activePersonaId ?? '',
    roleplay.personaName,
    roleplay.personaText,
    roleplay.memoryNote,
    roleplay.narration,
    roleplay.innerThoughts,
    roleplay.mode,
    worldbookEnabled ? 1 : 0,
    worldbookMaxChars,
  ].join('|')
}

const worldbookOf = (session: Session) => buildSessionWorldbook(session)

const systemTokensOf = (session: Session, signature: string): number => {
  const cached = systemCache.get(session)
  if (cached && cached.signature === signature) {
    return cached.tokens
  }
  // 世界书和发送路径共用同一份计算结果，真正会发出去的才计入预算
  const selection = worldbookOf(session)
  const tokens = estimateTokens(
    buildSystemPrompt(
      session,
      undefined,
      selection.prompt,
      buildSessionWorldbookRoster(session, selection)
    )
  )
  systemCache.set(session, { signature, tokens })
  return tokens
}

/** 估算当前会话会发给模型的 token；消息与记忆对象没变时复用上次结果。 */
export const getContextUsage = (session: Session): ContextUsage => {
  const signature = usageSignature(session)
  const cached = cache.get(session)
  if (
    cached &&
    cached.signature === signature &&
    cached.messages === session.messages &&
    cached.memory === session.memory
  ) {
    return cached.usage
  }
  const memory = session.memory
  const settings = useSettings.getState()
  let used = systemTokensOf(session, signature)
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
  // 日期/星期/语言提醒只在跨天时注入，这里按每轮都算，宁可高估
  used += estimateTokens(createLatestReminder(settings))
  // 只有显式指定字数时，才在本轮 user 消息末尾追加篇幅提醒。
  if (effectiveReplyTarget(session) > 0) {
    used += 60
  }
  const rounds = getActiveRounds(session)
  for (const [question, reply] of rounds) {
    used += estimateMessage(question) + estimateMessage(reply)
  }
  const limitTokens = contextWindowTokens()
  const usage: ContextUsage = {
    usedTokens: used,
    limitTokens,
    ratio: used / limitTokens,
    rounds: rounds.length,
    foldedRounds: memory?.foldedRounds ?? 0,
    level: contextLevel(used / limitTokens),
  }
  cache.set(session, { messages: session.messages, memory: session.memory, signature, usage })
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
