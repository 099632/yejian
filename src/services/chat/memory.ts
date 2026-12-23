import { runUtilityCall } from '../aiUtility.js'
import {
  emptyStructuredKnowledge,
  extractKnowledgeBlock,
  type StructuredKnowledge,
} from '../../core/knowledge/normalize.js'
import { formatSize, getExtension } from '../attachments.js'
import { createId } from '../../utils/id.js'
import { useSettings, type Locale } from '../settings.js'
import { estimateTokens, getActiveRounds, getContextUsage } from './context.js'
import { getVisibleMessages } from './branches.js'
import type { ContextCheckpoint, MemoryNote, Session, SessionMemory } from './types.js'
import {
  checkpointSystem,
  LABELS,
  buildCheckpointUser,
  isInputTooLongError,
  isNetworkFailure,
  shouldIncludeRecentReference,
  RECENT_REFERENCE_CHARS,
} from './checkpointPrompt.js'


/** 会话级「整理要求」最大字符数，避免把整段设定塞进每次检查点请求。 */
export const MAX_MEMORY_INSTRUCTION_CHARS = 300

/** 单次整理最多保留的自动笔记数；手写笔记不占这个上限。 */
const MAX_NOTES = 60
const MAX_PARSED_NOTES = 30
const MAX_NOTE_CHARS = 400
/** 自动/手动整理都先保留最近 12 轮原文，避免刚聊过的内容被压掉。 */
export const MEMORY_KEEP_ROUNDS = 12
/** 每次只折叠一小批，防止一次把 100 轮压成 30 条短句。 */
export const MEMORY_BATCH_ROUNDS = 10
/** 发送前兜底：上下文已经很高时，允许一次多折一点。 */
export const MEMORY_HARD_BATCH_ROUNDS = 24
const TRANSCRIPT_PER_MESSAGE = 1200
const TRANSCRIPT_TOTAL = 24_000
/** 深度整理的单段字符预算：太小请求多，太大容易超时。 */
export const SEGMENT_CHARS = 18_000
export const MAX_SEGMENT_CHARS = 90_000
export const MAX_SEGMENTS = 12
/** 手动重建允许更多段：单段更小、摘要更完整，代价是调用次数更多 */
export const MAX_SEGMENTS_LIMIT = 24
/** 小于这个字符量时生成检查点可能比原文还长，直接不整理。 */
export const MIN_CHECKPOINT_SOURCE_CHARS = 12_000

const COMPACT_SYSTEM: Record<Locale, string> = {
  'zh-CN': `你是对话记忆整理助手。你会看到同一个 AI 助手此前的长期记忆笔记，以及一段较早的对话记录。请把它整理成一份最新的长期记忆笔记，方便助手在看不到原文时继续这段对话。

要求：
1. 只写后续对话真正需要的事实：人物与关系、设定与世界观、已发生的关键情节、用户的偏好与禁忌、明确的约定或未完成的事、重要的名称与结论。
2. 覆盖式整理：你输出的就是整理后的完整笔记列表，它会整体替换旧笔记。请把【已有记忆】与本次对话合并去重；旧说法被推翻时直接改写成正确说法；已经过时或不再重要的删掉；不要保留「（更正）」这类前缀。
3. 每条一行，以「- 」开头，一条不超过 40 字；同类信息合并；总共最多 30 条。
4. 用户自己写下的偏好、约定、禁忌是重要事实，务必保留（可以合并措辞）。
5. 现实信息（称呼、偏好、雷区、时间安排、约定）只写用户明确说过的；推断必须标「（推测）」，不能写成事实。
6. 新旧说法冲突时不擅自裁定，写成「A 说…，此前…」，不要只留一边。
7. 不要复述说话过程，不要写「用户问…助手答…」，不要评价，不要加任何前言后语。
8. 不要记录任何关于「回复过短/字数不足/需要长版/重新生成/OOC/系统提示」的元信息，这些是出戏内容。
9. 只输出笔记列表。`,
  'en-US': `You maintain the long-term memory notes of an AI assistant. You see the notes so far plus an earlier part of the conversation. Produce the updated, complete note list so the assistant can continue without the original text.

Rules:
1. Keep only facts needed later: people and relationships, setting, key plot points, user preferences and dislikes, agreements or unfinished tasks, important names and conclusions.
2. Rewrite in place: your output is the complete note list and replaces the old one. Merge and deduplicate [Existing memory] with this conversation; when an old fact is superseded, write the correct fact directly; drop anything obsolete or unimportant; never keep "(corrected)" prefixes.
3. One line per note, starting with "- ", at most 40 words each, merge related items, at most 30 notes total.
4. Facts the user wrote themselves (preferences, agreements, dislikes) must be kept, wording may be merged.
5. Real-world facts (address, preferences, triggers, schedule, agreements) only if the user explicitly stated them; mark inferences as "(inferred)" and never as fact.
6. When statements conflict, keep both sides ("A said..., previously...") instead of silently deciding.
7. Do not narrate the exchange, do not write "the user asked...", no commentary, no preamble or closing.
8. Never record meta remarks about reply length, too-short output, asking to regenerate, OOC or system prompts — they are out of character.
9. Output the note list only.`,
}

export const emptyMemory = (): SessionMemory => ({
  notes: [],
  foldedIds: [],
  foldedRounds: 0,
  updatedAt: Date.now(),
})

/** 兼容旧会话：没有 memory 字段时返回空结构。 */
export const normalizeMemory = (memory: SessionMemory | undefined): SessionMemory =>
  memory ?? { notes: [], foldedIds: [], foldedRounds: 0, updatedAt: 0 }

const truncate = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, limit)}…`

/** 长消息保留开头和结尾：压缩时既要知道怎么开始，也要知道停在哪里。 */
const truncateHeadTail = (text: string, limit: number) => {
  if (text.length <= limit) {
    return text
  }
  const head = Math.ceil(limit * 0.65)
  const tail = limit - head
  return `${text.slice(0, head)}\n…\n${text.slice(-tail)}`
}

/**
 * 把「待折叠」的问答轮转成整理素材。每条截 1200 字，总长只保留末尾 24000 字，
 * 避免一次整理把旧对话的最前面撑爆上下文。
 */
const buildTranscript = (
  rounds: ReturnType<typeof getActiveRounds>,
  locale: Locale,
  maxChars: number = TRANSCRIPT_TOTAL
): string => {
  const labels = LABELS[locale]
  const blocks = rounds.map(([question, reply], index) => {
    const text = reply.blocks
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('\n')
      .trim()
    const lines = [
      labels.round.replace('{n}', String(index + 1)),
      `${labels.user}：${truncateHeadTail(question.content.trim(), TRANSCRIPT_PER_MESSAGE)}`,
    ]
    if (question.files.length > 0) {
      lines.push(
        `${labels.files}：${question.files
          .map((file) =>
            file.isImage
              ? `${file.name}（${labels.image}，${formatSize(file.size)}）`
              : `${file.name}（${getExtension(file.name) || labels.file}，${formatSize(file.size)}）`
          )
          .join('；')}`
      )
    }
    if (text) {
      lines.push(`${labels.assistant}：${truncateHeadTail(text, TRANSCRIPT_PER_MESSAGE)}`)
    }
    return lines.join('\n')
  })
  const transcript = blocks.join('\n\n')
  if (transcript.length <= maxChars) {
    return transcript
  }
  // 只保留尾部会丢掉这一段的开头；检查点必须同时看到“最早发生了什么”和“停在哪里”。
  const head = Math.ceil(maxChars * 0.65)
  const tail = maxChars - head
  return `${transcript.slice(0, head)}\n…\n${transcript.slice(-tail)}`
}

const roundChars = (round: ReturnType<typeof getActiveRounds>[number]): number => {
  const [question, reply] = round
  const answer = reply.blocks
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('\n')
    .trim()
  return (
    Math.min(question.content.trim().length, TRANSCRIPT_PER_MESSAGE) +
    Math.min(answer.length, TRANSCRIPT_PER_MESSAGE)
  )
}

/** 一轮对话在整理原文里的字符量（按截断规则估算） */
export const roundsChars = (rounds: ReturnType<typeof getActiveRounds>): number =>
  rounds.reduce((sum, round) => sum + roundChars(round), 0)

/**
 * 把候选轮次切成若干段：一段一次请求，前一段笔记作为下一段【已有记忆】。
 * 这样长会话不必只取末尾 24k，也不会一次请求塞爆输入上限。
 */
export const splitRounds = (
  rounds: ReturnType<typeof getActiveRounds>,
  budget: number = SEGMENT_CHARS
): ReturnType<typeof getActiveRounds>[] => {
  const chunks: ReturnType<typeof getActiveRounds>[] = []
  let current: ReturnType<typeof getActiveRounds> = []
  let size = 0
  for (const round of rounds) {
    const next = roundChars(round)
    if (current.length > 0 && size + next > budget) {
      chunks.push(current)
      current = []
      size = 0
    }
    current.push(round)
    size += next
  }
  if (current.length > 0) {
    chunks.push(current)
  }
  return chunks
}

/** 解析模型输出的笔记列表：优先取列表行，退化为非标题行；去重、截断、限量。 */
export const parseNoteLines = (text: string): string[] => {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const bullets = lines
    .filter((line) => /^\s*(?:[-*•·]|\d+[.、)])\s+/.test(line))
    .map((line) => line.replace(/^\s*(?:[-*•·]|\d+[.、)])\s+/, '').trim())
    .filter(Boolean)
  const candidates = bullets.length > 0 ? bullets : lines.filter((line) => !line.endsWith('：'))
  const notes: string[] = []
  for (const line of candidates) {
    const text = truncate(line.replace(/^#+\s*/, ''), MAX_NOTE_CHARS).trim()
    if (text && !notes.includes(text)) {
      notes.push(text)
    }
  }
  return notes.slice(0, MAX_PARSED_NOTES)
}

/**
 * 合并整理结果：手写笔记永远保留；自动笔记以本次输出为准，旧 auto 笔记若
 * 没被新输出覆盖就删除，避免越积越多。
 */
export const mergeAutoNotes = (
  existing: MemoryNote[],
  texts: string[],
  now: number,
  roundIds?: string[]
): MemoryNote[] => {
  const manual = existing.filter((note) => note.source === 'manual')
  const existingByText = new Map(existing.map((note) => [note.text, note]))
  const seen = new Set<string>()
  const merged: MemoryNote[] = []
  for (const [index, text] of texts.entries()) {
    if (seen.has(text)) {
      continue
    }
    seen.add(text)
    const previous = existingByText.get(text)
    merged.push(
      previous?.source === 'auto'
        ? previous
        : {
            id: `note-${now.toString(36)}-${index}`,
            text,
            source: 'auto',
            createdAt: now,
            ...(roundIds && roundIds.length > 0 ? { roundIds } : {}),
          }
    )
  }
  // 手写笔记不占上限且永远保留：自动笔记的上限按「剩余名额」算，满了先淘汰自动笔记。
  const autoCap = Math.max(0, MAX_NOTES - manual.length)
  return [...merged.slice(0, autoCap), ...manual]
}

export type CompactOptions = {
  keep?: number
  minimum?: number
  /** 整理在生成回复期间触发时，允许与当前流并存 */
  duringStream?: boolean
  /** 兼容旧批处理：本次最多折叠多少轮；默认 10 */
  batch?: number
  /** 深度整理：一次点击按分段预算处理更多轮次（默认最多 12 段） */
  segments?: boolean
  /** 本次最多分几段；自动整理用较小值，避免一次自动触发打出一长串模型调用 */
  maxSegments?: number
  /** 取消/超时；取消后已完成段不写回 */
  signal?: AbortSignal
  /** 分段进度：done 从 1 开始 */
  onProgress?: (done: number, total: number) => void
}

export type CompactResult = { memory: SessionMemory; rounds: number; pendingRounds?: number }

export type CompactFailure = 'no-key' | 'no-session' | 'no-content' | 'no-rounds' | 'empty'

export class MemoryCompactError extends Error {
  readonly code: CompactFailure | 'failed'

  constructor(code: CompactFailure | 'failed', message?: string) {
    super(message ?? code)
    this.name = 'MemoryCompactError'
    this.code = code
  }
}

/**
 * 旧的“笔记式压缩”实现。
 * @deprecated 不再作为上下文压缩入口：手动/自动/发送前兜底都已切到
 * `consolidateSessionMemory`（滚动检查点）。保留此函数只用于兼容旧调用/实验，
 * 不要重新接回请求路径，避免继承覆盖式压缩丢信息的问题。
 */
export const compactSessionMemory = async ({
  session,
  apiKey,
  locale,
  mode,
  options = {},
}: {
  session: Session
  apiKey: string
  locale: Locale
  mode: 'auto' | 'manual'
  options?: CompactOptions
}): Promise<CompactResult> => {
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const existing = normalizeMemory(session.memory)
  const rounds = getActiveRounds(session)
  const keep = options.keep ?? MEMORY_KEEP_ROUNDS
  const minimum = options.minimum ?? (mode === 'manual' ? 1 : 2)
  const deep = options.segments === true
  const batch = options.batch ?? MEMORY_BATCH_ROUNDS
  const candidates = rounds.slice(0, Math.max(0, rounds.length - keep))
  const selected = deep ? candidates : candidates.slice(0, Math.max(1, batch))
  if (selected.length < minimum) {
    throw new MemoryCompactError(rounds.length === 0 ? 'no-rounds' : 'no-content')
  }

  const totalChars = roundsChars(selected)
  const budget = deep
    ? Math.min(MAX_SEGMENT_CHARS, Math.max(SEGMENT_CHARS, Math.ceil(totalChars / MAX_SEGMENTS)))
    : TRANSCRIPT_TOTAL
  const chunks = deep ? splitRounds(selected, budget).slice(0, MAX_SEGMENTS) : [selected]
  const processed = chunks.flat()
  const pendingRounds = selected.length - processed.length
  const labels = LABELS[locale]
  const manualNotes = existing.notes.filter((note) => note.source === 'manual')

  const buildExistingBlock = (texts: string[]) =>
    texts.length > 0
      ? `${labels.existing}\n${texts.map((text) => `- ${text}`).join('\n')}`
      : `${labels.existing}\n${labels.none}`

  let noteTexts = existing.notes.map((note) => note.text)
  try {
    for (const [index, chunk] of chunks.entries()) {
      if (options.signal?.aborted) {
        throw new MemoryCompactError('failed', 'aborted')
      }
      const transcript = buildTranscript(chunk, locale, budget)
      const output = await runUtilityCall({
        apiKey,
        purpose: deep ? 'memory-deep' : 'memory',
        system: COMPACT_SYSTEM[locale],
        user: `${buildExistingBlock(noteTexts)}\n\n${labels.transcript}\n${transcript}`,
        signal: options.signal,
        sessionId: session.id,
      })
      const notes = parseNoteLines(output)
      if (notes.length === 0) {
        throw new MemoryCompactError('empty')
      }
      // 下一段的【已有记忆】包含本段输出 + 手写笔记，避免模型漏掉用户自己写的约束。
      noteTexts = [
        ...notes,
        ...manualNotes.map((note) => note.text).filter((text) => !notes.includes(text)),
      ]
      options.onProgress?.(index + 1, chunks.length)
    }
  } catch (error) {
    if (error instanceof MemoryCompactError) {
      throw error
    }
    if (options.signal?.aborted) {
      throw new MemoryCompactError('failed', 'aborted')
    }
    throw new MemoryCompactError('failed', error instanceof Error ? error.message : String(error))
  }

  const now = Date.now()
  const ids = processed.map(([, reply]) => reply.id)
  const folded = new Set([...existing.foldedIds, ...ids])
  return {
    memory: {
      notes: mergeAutoNotes(existing.notes, noteTexts, now, ids),
      foldedIds: [...folded],
      foldedRounds: existing.foldedRounds + processed.length,
      updatedAt: now,
    },
    rounds: processed.length,
    ...(pendingRounds > 0 ? { pendingRounds } : {}),
  }
}

const CHECKPOINT_HEADINGS = [
  '角色（我演的）',
  '关系与称呼',
  '已发生事件',
  '用户偏好与边界',
  '设定与专名',
  '未完成线索',
  '当前场景',
  '进行状态',
]
const CHECKPOINT_HEADINGS_EN = [
  'Character (the one you play)',
  'Relationship & address',
  'Events so far',
  'User preferences & boundaries',
  'Setting & names',
  'Open threads',
  'Current scene',
  'Current state',
]

/** 不要求模型严格用 "## 标题"：常见变体（# / ### / 加粗 / 冒号）都算命中。 */
const checkpointHeadingHits = (text: string): number => {
  const all = [...CHECKPOINT_HEADINGS, ...CHECKPOINT_HEADINGS_EN]
  return all.filter((heading) => {
    const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|\\n)\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?${escaped}(?:\\*\\*)?\\s*[:：]?`, 'm').test(
      text
    )
  }).length
}

const normalizeCheckpoint = (raw: string): string => {
  const text = raw.trim()
  if (text.length < 40) {
    throw new MemoryCompactError('empty')
  }
  // 大文档/长上下文下模型偶尔会换标题格式；命中 3 段就接受，避免整次整理白跑。
  // 连标题都没有时，只要内容足够长仍接受，原文已完整保留，不能让整次整理回滚。
  if (checkpointHeadingHits(text) < 3 && text.length < 200) {
    throw new MemoryCompactError('failed', 'checkpoint headings')
  }
  if (text.length > 16_000) {
    return `${text.slice(0, 16_000)}…`
  }
  return text
}

export type ConsolidateResult = {
  memory: SessionMemory
  rounds: number
  pendingRounds?: number
  /** 同一次整理顺带抽出的结构化记忆；解析失败时不带这个字段 */
  knowledge?: StructuredKnowledge
}

/** 单段整理请求：网络中断（不是用户取消/超时）时自动再试一次，减少手机切后台、弱网导致的整次回滚。 */
const CHECKPOINT_NETWORK_RETRIES = 1
const CHECKPOINT_RETRY_DELAY_MS = 1_500

const runCheckpointRequest = async ({
  apiKey,
  system,
  user,
  signal,
  sessionId,
}: {
  apiKey: string
  system: string
  user: string
  signal?: AbortSignal
  sessionId?: string
}): Promise<string> => {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await runUtilityCall({
        apiKey,
        purpose: 'memory-checkpoint',
        system,
        user,
        signal,
        sessionId,
      })
    } catch (error) {
      if (
        attempt >= CHECKPOINT_NETWORK_RETRIES ||
        signal?.aborted ||
        !isNetworkFailure(error)
      ) {
        throw error
      }
      await new Promise((resolve) => setTimeout(resolve, CHECKPOINT_RETRY_DELAY_MS))
      if (signal?.aborted) {
        throw error
      }
    }
  }
}

/**
 * 滚动检查点：把较早轮次分段整理成八段摘要，并用 foldedIds 替换原文。
 * 检查点负责“历史摘要”；笔记只作为锁定/细节事实，不再走覆盖式压缩。
 */
export const consolidateSessionMemory = async ({
  session,
  apiKey,
  locale,
  options = {},
}: {
  session: Session
  apiKey: string
  locale: Locale
  options?: CompactOptions
}): Promise<ConsolidateResult> => {
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const existing = normalizeMemory(session.memory)
  const rounds = getActiveRounds(session)
  const keep = options.keep ?? MEMORY_KEEP_ROUNDS
  const candidates = rounds.slice(0, Math.max(0, rounds.length - keep))
  if (candidates.length === 0) {
    throw new MemoryCompactError(rounds.length === 0 ? 'no-rounds' : 'no-content')
  }
  const totalChars = roundsChars(candidates)
  const minimumSource = existing.checkpoint ? 2_000 : MIN_CHECKPOINT_SOURCE_CHARS
  if (totalChars < minimumSource) {
    throw new MemoryCompactError('no-content')
  }
  const segmentTarget = Math.max(
    1,
    Math.min(options.maxSegments ?? MAX_SEGMENTS, MAX_SEGMENTS_LIMIT)
  )
  const budget = Math.min(
    MAX_SEGMENT_CHARS,
    Math.max(SEGMENT_CHARS, Math.ceil(totalChars / segmentTarget))
  )
  const chunks = splitRounds(candidates, budget).slice(0, segmentTarget)
  const previous = existing.checkpoint?.summary ?? ''
  const recentRounds = keep > 0 ? rounds.slice(Math.max(0, rounds.length - keep)) : []
  // 只在开关开启 + 已存在旧检查点时提供「只读参考」：首次整理没有旧说法可纠，白花 token。
  // 参考最近的内容，所以截尾而不是截头。
  const recentTranscript = shouldIncludeRecentReference({
    enabled: useSettings.getState().memoryRecentReference,
    hasCheckpoint: Boolean(previous),
    recentRounds: recentRounds.length,
  })
    ? buildTranscript(recentRounds, locale).slice(-RECENT_REFERENCE_CHARS)
    : ''
  const instruction = existing.instruction?.trim() ?? ''
  let summary = previous
  const queue = [...chunks]
  const processedChunks: typeof chunks = []
  const knowledge = emptyStructuredKnowledge()
  const scope = { kind: 'chat' as const, id: session.id }
  let totalSegments = chunks.length
  let splits = 0

  try {
    while (queue.length > 0) {
      const chunk = queue.shift()
      if (!chunk) {
        break
      }
      if (options.signal?.aborted) {
        throw new MemoryCompactError('failed', 'aborted')
      }
      const transcript = buildTranscript(chunk, locale, budget)
      const baseUser = buildCheckpointUser({
        locale,
        summary,
        transcript,
        recentTranscript,
        instruction,
      })
      let output: string
      try {
        output = await runCheckpointRequest({
          apiKey,
          system: checkpointSystem(locale, useSettings.getState().memoryCheckpointChars),
          user: baseUser,
          signal: options.signal,
          sessionId: session.id,
        })
      } catch (error) {
        // 单段输入被服务端判定过长：对半拆开重试，避免整次整理回滚。
        if (isInputTooLongError(error) && chunk.length > 1 && splits < 8) {
          splits += 1
          const half = Math.ceil(chunk.length / 2)
          queue.unshift(chunk.slice(half), chunk.slice(0, half))
          totalSegments += 1
          options.onProgress?.(processedChunks.length, totalSegments)
          continue
        }
        throw error
      }
      // 摘要后面可能跟了结构化记忆块：先拆出来，摘要按原来的格式校验
      const extracted = extractKnowledgeBlock(output, scope)
      if (extracted.payload) {
        knowledge.facts.push(...extracted.payload.facts)
        knowledge.events.push(...extracted.payload.events)
        knowledge.anchors.push(...extracted.payload.anchors)
      }
      try {
        summary = normalizeCheckpoint(extracted.cleaned)
      } catch (error) {
        if (!(error instanceof MemoryCompactError) || !error.message.includes('checkpoint headings')) {
          throw error
        }
        // 格式没对上时让模型只重排上一次的输出，不重新读整段原文。
        const repaired = await runCheckpointRequest({
          apiKey,
          system: checkpointSystem(locale, useSettings.getState().memoryCheckpointChars),
          user: `下面是一份检查点草稿，事实已经整理好，但标题格式不完整。请只调整成规定的七个二级标题，保留全部原有事实，不要补充新内容：\n\n${extracted.cleaned.slice(0, 16_000)}`,
          signal: options.signal,
          sessionId: session.id,
        })
        summary = normalizeCheckpoint(repaired)
      }
      processedChunks.push(chunk)
      options.onProgress?.(processedChunks.length, totalSegments)
    }
  } catch (error) {
    if (error instanceof MemoryCompactError) {
      throw error
    }
    if (options.signal?.aborted) {
      throw new MemoryCompactError('failed', 'aborted')
    }
    throw new MemoryCompactError('failed', error instanceof Error ? error.message : String(error))
  }

  const processed = processedChunks.flat()
  const pendingRounds = candidates.length - processed.length
  // 检查点必须真的比“上一版摘要 + 本次新增原文”短，否则整理反而让上下文变大。
  const previousChars = previous.length
  if (summary.length > (previousChars + totalChars) * 0.8) {
    throw new MemoryCompactError('failed', 'checkpoint too long')
  }
  const now = Date.now()
  const ids = processed.map(([, reply]) => reply.id)
  const checkpoint: ContextCheckpoint = {
    summary,
    throughMessageId: ids.at(-1) ?? existing.checkpoint?.throughMessageId ?? '',
    coveredRounds: (existing.checkpoint?.coveredRounds ?? 0) + processed.length,
    atTokens: getContextUsage(session).usedTokens,
    promptVersion: 1,
    createdAt: now,
  }
  const folded = new Set([...existing.foldedIds, ...ids])
  return {
    memory: {
      ...existing,
      checkpoint,
      foldedIds: [...folded],
      foldedRounds: existing.foldedRounds + processed.length,
      updatedAt: now,
    },
    rounds: processed.length,
    ...(pendingRounds > 0 ? { pendingRounds } : {}),
    ...(knowledge.facts.length + knowledge.events.length + knowledge.anchors.length > 0
      ? { knowledge }
      : {}),
  }
}

/** 从用户一句话里提取“叫我X / 称呼我X”这类长期称呼偏好 */
export const extractAddressPreference = (text: string): string | null => {
  if (!text || text.length > 240) {
    return null
  }
  const match = /(?:以后|之后|从现在开始)?\s*(?:请|要|都)?\s*(?:叫我|称呼我(?:为)?|喊我)\s*[「“"]?([^\s，。！？、,.!?」”"]{1,12})/.exec(text)
  const name = match?.[1]?.trim()
  return name && name.length >= 1 ? name : null
}

export const addManualNote = (memory: SessionMemory, text: string, keys?: string[]): SessionMemory => {
  const trimmed = truncate(text.trim(), MAX_NOTE_CHARS)
  if (!trimmed) {
    return memory
  }
  const existing = normalizeMemory(memory)
  if (existing.notes.some((note) => note.text === trimmed)) {
    return existing
  }
  const cleanKeys = (keys ?? [])
    .map((key) => key.trim())
    .filter((key) => key.length >= 2)
    .slice(0, 12)
  const note: MemoryNote = {
    id: createId(),
    text: trimmed,
    source: 'manual',
    pinned: true,
    ...(cleanKeys.length > 0 ? { keys: cleanKeys } : {}),
    createdAt: Date.now(),
  }
  let next = [...existing.notes, note]
  // 手写笔记永远保留：超上限时先淘汰一条自动笔记，绝不挤掉手写
  if (next.length > MAX_NOTES) {
    const autoIndex = next.findIndex((item) => item.source !== 'manual')
    if (autoIndex >= 0) {
      next = [...next.slice(0, autoIndex), ...next.slice(autoIndex + 1)]
    }
  }
  return {
    ...existing,
    notes: next,
    updatedAt: Date.now(),
  }
}

export const editMemoryNote = (
  memory: SessionMemory,
  id: string,
  text: string
): SessionMemory => {
  const trimmed = truncate(text.trim(), MAX_NOTE_CHARS)
  if (!trimmed) {
    return memory
  }
  const existing = normalizeMemory(memory)
  return {
    ...existing,
    notes: existing.notes.map((note) => (note.id === id ? { ...note, text: trimmed } : note)),
    updatedAt: Date.now(),
  }
}

export const setMemoryNotePinned = (
  memory: SessionMemory,
  id: string,
  pinned: boolean
): SessionMemory => ({
  ...memory,
  notes: memory.notes.map((note) => (note.id === id ? { ...note, pinned } : note)),
  updatedAt: Date.now(),
})

export const setMemoryNoteKeys = (
  memory: SessionMemory,
  id: string,
  keys: string[]
): SessionMemory => {
  const cleanKeys = keys
    .map((key) => key.trim())
    .filter((key) => key.length >= 2)
    .slice(0, 12)
  return {
    ...memory,
    notes: memory.notes.map((note) =>
      note.id === id ? { ...note, keys: cleanKeys.length > 0 ? cleanKeys : undefined } : note
    ),
    updatedAt: Date.now(),
  }
}

export const setMemoryNoteStatus = (
  memory: SessionMemory,
  id: string,
  status: 'active' | 'pending' | 'archived'
): SessionMemory => ({
  ...memory,
  notes: memory.notes.map((note) => (note.id === id ? { ...note, status } : note)),
  updatedAt: Date.now(),
})

export const deleteMemoryNote = (memory: SessionMemory, id: string): SessionMemory => ({
  ...memory,
  notes: memory.notes.filter((note) => note.id !== id),
  updatedAt: Date.now(),
})

export const clearSessionMemory = (): SessionMemory => ({
  notes: [],
  foldedIds: [],
  foldedRounds: 0,
  updatedAt: Date.now(),
})

/** 导出给换机/备份用的纯数据，不含 API Key 与正文。 */
export const memoryExportPayload = (session: Session) => {
  const memory = normalizeMemory(session.memory)
  return {
    app: 'yejian',
    version: 2,
    exportedAt: new Date().toISOString(),
    session: { id: session.id, title: session.title },
    memory: {
      notes: memory.notes,
      checkpoint: memory.checkpoint,
      foldedIds: memory.foldedIds,
      foldedRounds: memory.foldedRounds,
      updatedAt: memory.updatedAt,
      instruction: memory.instruction,
    },
  }
}

/** 面板里展示「进入上下文的历史」轮数；与请求估算共用同一套折叠规则。 */
export const activeRoundCount = (session: Session) => getActiveRounds(session).length

/** 记忆笔记的整体 token 粗估，用于调试与面板说明。 */
export const memoryTokens = (memory: SessionMemory) =>
  memory.notes.reduce((sum, note) => sum + estimateTokens(note.text) + 8, 0)

const BOOTSTRAP_CHUNK_CHARS = 20_000
const BOOTSTRAP_MIN_CHUNKS = 4
const BOOTSTRAP_MAX_CHUNKS = 32
const BOOTSTRAP_BATCH_CHUNKS = 4

const BOOTSTRAP_MERGE_SYSTEM: Record<Locale, string> = {
  'zh-CN': `你是长期记忆合并助手。下面是从同一段旧对话不同段落提取的记忆条目，可能有重复、近义或前后矛盾。
请合并成一份最终长期记忆，最多 30 条，每条不超过 40 字。
优先保留：用户偏好与禁忌、人物关系变化、未完成约定、重要事件、世界设定；删掉寒暄、重复和过时内容。
只输出「- 」开头的列表，不要解释。`,
  'en-US': `Merge memory notes extracted from different parts of one long conversation. Deduplicate, resolve conflicts, and keep at most 30 notes, each under 40 words.
Prioritize user preferences/boundaries, relationship changes, unresolved promises, key events, and world facts. Drop small talk, duplicates, and outdated details.
Output only a "- " bullet list.`,
}

/**
 * 从导入的旧对话生成第一版长期记忆：只写 notes，不折叠原文。
 * 用于迁移后让模型先记住旧剧情，而不是每轮重新读完整历史。
 */
export const bootstrapSessionMemory = async ({
  session,
  apiKey,
  locale,
}: {
  session: Session
  apiKey: string
  locale: Locale
}): Promise<{ notes: MemoryNote[]; chunks: number }> => {
  if (!apiKey) {
    throw new MemoryCompactError('no-key')
  }
  const labels = LABELS[locale]
  const messages = getVisibleMessages(session)
  const lines = messages.flatMap((message) => {
    const text =
      message.role === 'user'
        ? message.content.trim()
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n')
            .trim()
    if (!text) {
      return []
    }
    return [`${message.role === 'user' ? labels.user : labels.assistant}：${text}`]
  })
  if (lines.length === 0) {
    throw new MemoryCompactError('no-content')
  }
  const totalChars = lines.reduce((sum, line) => sum + line.length, 0)
  // 根据内容长度和消息密度估算需要多少段；长对话自动多切，但设上限防止一次烧太多。
  const density = messages.length > 80 ? 1.25 : 1
  const planned = Math.max(
    BOOTSTRAP_MIN_CHUNKS,
    Math.min(BOOTSTRAP_MAX_CHUNKS, Math.ceil((totalChars / BOOTSTRAP_CHUNK_CHARS) * density))
  )
  const chunks: string[] = []
  let current = ''
  for (const line of lines) {
    if (current.length + line.length + 1 > BOOTSTRAP_CHUNK_CHARS) {
      if (current) {
        chunks.push(current)
      }
      current = line
    } else {
      current += `${current ? '\n' : ''}${line}`
    }
    if (chunks.length >= planned) {
      break
    }
  }
  if (chunks.length < planned && current) {
    chunks.push(current)
  }
  const collected: string[] = []
  for (let start = 0; start < chunks.length; start += BOOTSTRAP_BATCH_CHUNKS) {
    const batch = chunks.slice(start, start + BOOTSTRAP_BATCH_CHUNKS)
    const body = batch
      .map((chunk, offset) => `【段 ${start + offset + 1}】\n${chunk}`)
      .join('\n\n')
    let output = ''
    try {
      output = await runUtilityCall({
        apiKey,
        purpose: 'memory-bootstrap',
        system: COMPACT_SYSTEM[locale],
        user: `${LABELS[locale].existing}\n${LABELS[locale].none}\n\n${LABELS[locale].transcript}\n${body}`,
        sessionId: session.id,
      })
    } catch (error) {
      throw new MemoryCompactError('failed', error instanceof Error ? error.message : String(error))
    }
    collected.push(...parseNoteLines(output))
  }
  let finalNotes = collected.slice(0, 30)
  if (collected.length > 30) {
    try {
      const merged = await runUtilityCall({
        apiKey,
        purpose: 'memory',
        system: BOOTSTRAP_MERGE_SYSTEM[locale],
        user: collected.map((note) => `- ${note}`).join('\n'),
        sessionId: session.id,
      })
      const parsed = parseNoteLines(merged)
      if (parsed.length > 0) {
        finalNotes = parsed.slice(0, 30)
      }
    } catch {
      // 合并失败时保留前 30 条，不因为最后一次调用丢掉整批结果
    }
  }
  if (collected.length === 0) {
    throw new MemoryCompactError('empty')
  }
  return {
    notes: mergeAutoNotes(
      [],
      finalNotes,
      Date.now(),
      getVisibleMessages(session)
        .filter((message) => message.role === 'assistant')
        .map((message) => message.id)
    ),
    chunks: chunks.length,
  }
}
