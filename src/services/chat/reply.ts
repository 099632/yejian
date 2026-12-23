import type {
  AssistantBlockParam,
  FileBlockParam,
  MessageParam,
  MessageStreamEvent,
  OutputBlockStart,
  TextBlockParam,
} from '../api/types.js'
import type {
  AssistantMessage,
  FileAttachment,
  Message,
  ReplyBlock,
  ReplyStatus,
  UserMessage,
} from './types.js'
import type { HistoryImageMode } from '../settings.js'
import { sanitizeSurrogates } from '../../utils/safeText.js'
import { stripSpecialTokens } from '../../utils/specialTokens.js'

/** 内联附件数据：附件本地 id → 图片 base64 / 文档文字（第三方站点没有 Files API） */
export type InlineAttachmentData = ReadonlyMap<
  string,
  | { kind: 'image'; mediaType: string; data: string }
  | { kind: 'text'; name: string; text: string }
>

/**
 * 文件块：官方 DeepSeek 按 Files API 的 file_id 引用（图片 image、其余 document）；
 * 内联模式（第三方/OpenAI 兼容站点）下图片带 base64、文档解析成文字直接发，
 * 都不再依赖 file_id。发送前 streamReply 会先补齐 serverId；
 * 仍为 null 且没有内联数据的附件不进入请求。
 */
const toFileBlocks = (
  files: FileAttachment[],
  inlineData?: InlineAttachmentData
): (FileBlockParam | TextBlockParam)[] =>
  files.flatMap(({ id, serverId, isImage }): (FileBlockParam | TextBlockParam)[] => {
    const inline = inlineData?.get(id)
    if (inline) {
      if (inline.kind === 'image' && isImage) {
        return [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: inline.mediaType,
              data: inline.data,
            },
          },
        ]
      }
      if (inline.kind === 'text' && !isImage) {
        return [{ type: 'text', text: `【附件：${inline.name}】\n${inline.text}` }]
      }
    }
    return serverId
      ? [
          {
            type: isImage ? 'image' : 'document',
            source: { type: 'file', file_id: serverId },
          },
        ]
      : []
  })

const toReplyBlock = (block: OutputBlockStart, now: number): ReplyBlock | null => {
  switch (block.type) {
    case 'text':
      return { type: 'text', text: block.text, citations: block.citations ?? [] }
    case 'thinking':
      return {
        type: 'thinking',
        thinking: block.thinking,
        signature: block.signature,
        startedAt: now,
      }
    case 'server_tool_use':
    case 'web_search_tool_result':
    case 'web_fetch_tool_result':
      return block
    default:
      return null
  }
}

const updateBlock = (
  reply: AssistantMessage,
  index: number,
  update: (block: ReplyBlock) => ReplyBlock
): AssistantMessage => {
  const block = reply.blocks[index]
  if (!block) {
    return reply
  }
  const blocks = [...reply.blocks]
  blocks[index] = update(block)
  return { ...reply, blocks }
}

/**
 * 把一个流式事件合并进回复：只追加可识别的内容块，用本次请求的临时索引映射处理增量。
 * 跳过的块不占位；续写直接追加到已有内容之后，message_delta 更新结束原因与累计用量。
 */
/** 合并流式 usage：服务端常在 message_delta 里把缓存字段置 0/省略，不能覆盖 message_start 的真实缓存 */
const mergeUsage = (
  prev: AssistantMessage['usage'],
  next: NonNullable<AssistantMessage['usage']>
): NonNullable<AssistantMessage['usage']> => ({
  ...prev,
  ...next,
  cache_read_input_tokens:
    next.cache_read_input_tokens && next.cache_read_input_tokens > 0
      ? next.cache_read_input_tokens
      : (prev?.cache_read_input_tokens ?? next.cache_read_input_tokens),
  cache_creation_input_tokens:
    next.cache_creation_input_tokens && next.cache_creation_input_tokens > 0
      ? next.cache_creation_input_tokens
      : (prev?.cache_creation_input_tokens ?? next.cache_creation_input_tokens),
})

export const applyEvent = (
  reply: AssistantMessage,
  event: MessageStreamEvent,
  now: number,
  blockIndexes: Map<number, number>
): AssistantMessage => {
  const next: AssistantMessage =
    reply.status === 'streaming' ? reply : { ...reply, status: 'streaming' }
  switch (event.type) {
    case 'message_start':
      return { ...next, usage: event.message.usage ?? next.usage }
    case 'content_block_start': {
      blockIndexes.delete(event.index)
      const block = toReplyBlock(event.content_block, now)
      if (!block) {
        // 客户端工具内容不保存；未完成的工具往返也不能作为续写前缀。
        return event.content_block.type === 'tool_use' ? { ...next, prefix: false } : next
      }
      blockIndexes.set(event.index, next.blocks.length)
      return { ...next, blocks: [...next.blocks, block] }
    }
    case 'content_block_delta': {
      const index = blockIndexes.get(event.index)
      if (index === undefined) {
        return next
      }
      const { delta } = event
      return updateBlock(next, index, (block) => {
        if (block.type === 'text' && delta.type === 'text_delta') {
          return { ...block, text: block.text + delta.text }
        }
        if (block.type === 'thinking' && delta.type === 'thinking_delta') {
          return { ...block, thinking: block.thinking + delta.thinking }
        }
        if (block.type === 'thinking' && delta.type === 'signature_delta') {
          return { ...block, signature: (block.signature ?? '') + delta.signature }
        }
        if (block.type === 'text' && delta.type === 'citations_delta') {
          return { ...block, citations: [...(block.citations ?? []), delta.citation] }
        }
        return block
      })
    }
    case 'content_block_stop': {
      const index = blockIndexes.get(event.index)
      if (index === undefined) {
        return next
      }
      blockIndexes.delete(event.index)
      return updateBlock(next, index, (block) =>
        block.type === 'thinking' && block.startedAt !== undefined && block.endedAt === undefined
          ? { ...block, endedAt: now }
          : block
      )
    }
    case 'message_delta':
      return {
        ...next,
        stopReason: event.delta.stop_reason,
        stopDetails: event.delta.stop_details,
        usage: event.usage ? mergeUsage(next.usage, event.usage) : next.usage,
      }
    default:
      return next
  }
}

/**
 * 回复结束：未结束的思考块以当前时间收尾。
 * 安全拒绝（stop_reason: refusal）时已下发的思考与正文不能撤回，按协议要求由客户端丢弃，只保留工具块。
 */
export const settleReply = (
  reply: AssistantMessage,
  status: Extract<ReplyStatus, 'done' | 'stopped' | 'error'>,
  now: number,
  error?: AssistantMessage['error']
): AssistantMessage => ({
  ...reply,
  status,
  error,
  blocks: reply.blocks.flatMap((block): ReplyBlock[] => {
    if (reply.stopReason === 'refusal' && (block.type === 'thinking' || block.type === 'text')) {
      return []
    }
    const cleaned: ReplyBlock =
      block.type === 'text'
        ? {
            ...block,
            text: stripSpecialTokens(sanitizeSurrogates(block.text)),
          }
        : block.type === 'thinking'
          ? { ...block, thinking: sanitizeSurrogates(block.thinking) }
          : block
    return cleaned.type === 'thinking' &&
      cleaned.startedAt !== undefined &&
      cleaned.endedAt === undefined
      ? [{ ...cleaned, endedAt: now }]
      : [cleaned]
  }),
})

/** 回复里所有文本块拼起来，用于复制与判断是否有回答 */
export const getReplyText = (reply: AssistantMessage) =>
  reply.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')

/**
 * 只有正常达到输出上限或被停止的回复可续写，报错回复不能续写。
 * 末条限制由调用方判断，拒绝和客户端工具调用不能续写。
 * 本轮含服务端工具调用或结果（含 READ_LINK 和孤立结果块）的回复不能续写。
 * 服务端模板提示不能作为续写前缀。
 */
export const canContinueReply = (reply: AssistantMessage): boolean => {
  if (
    !reply.prefix ||
    reply.stopReason === 'refusal' ||
    reply.stopReason === 'tool_use' ||
    reply.blocks.some(
      (block) =>
        block.type === 'server_tool_use' ||
        block.type === 'web_search_tool_result' ||
        block.type === 'web_fetch_tool_result' ||
        (block.type === 'text' && block.isTemplate)
    )
  ) {
    return false
  }
  // 任何“已经写出内容但中途失败”的回复都允许续写，包括旧版本留下的 protocol 错误。
  if (reply.status === 'error' && getReplyText(reply) !== '') {
    return true
  }
  return (
    reply.status === 'stopped' || (reply.status === 'done' && reply.stopReason === 'max_tokens')
  )
}

/**
 * 已结束或停止且有回答文本的回复才放进上下文；被安全拒绝的轮次不回传。
 * 服务端模板提示不进入上下文。
 */
const isUsableReply = (message: Message): message is AssistantMessage =>
  message.role === 'assistant' &&
  (message.status === 'done' ||
    message.status === 'stopped' ||
    (message.status === 'error' && getReplyText(message) !== '')) &&
  message.stopReason !== 'refusal' &&
  !message.blocks.some((block) => block.type === 'text' && block.isTemplate) &&
  getReplyText(message) !== ''

/**
 * 历史图片预算：只决定「哪些历史图片进入这次请求」。
 * 服务端对单次请求的图片总大小有硬上限（DeepSeek 目前是 200MB），
 * 所以即使选「全部」也保留一个安全上限，避免一次请求把整条会话的图片全带上。
 */
const IMAGE_CAPS: Record<'recent' | 'all', { count: number; bytes: number }> = {
  recent: { count: 8, bytes: 24 * 1024 * 1024 },
  all: { count: 60, bytes: 150 * 1024 * 1024 },
}

/** 当前提问的图片永远带上；历史图片按设置和预算从新到旧挑 */
export const selectRequestImageIds = (
  history: Message[],
  question: UserMessage,
  mode: HistoryImageMode,
  foldedIds?: ReadonlySet<string>
): Set<string> => {
  const selected = new Set<string>()
  let count = 0
  let bytes = 0
  const add = (file: FileAttachment) => {
    if (selected.has(file.id)) {
      return
    }
    selected.add(file.id)
    count += 1
    bytes += Math.max(0, file.size || 0)
  }
  for (const file of question.files) {
    if (file.isImage) {
      add(file)
    }
  }
  if (mode === 'latest') {
    return selected
  }
  const cap = IMAGE_CAPS[mode]
  const rounds = getContextRounds(history)
  for (let index = rounds.length - 1; index >= 0; index -= 1) {
    const [user, reply] = rounds[index]
    if (foldedIds?.has(reply.id)) {
      continue
    }
    for (let fileIndex = user.files.length - 1; fileIndex >= 0; fileIndex -= 1) {
      const file = user.files[fileIndex]
      if (!file.isImage || selected.has(file.id)) {
        continue
      }
      if (count >= cap.count || bytes + Math.max(0, file.size || 0) > cap.bytes) {
        continue
      }
      add(file)
    }
  }
  return selected
}

/** 有文件时用内容块数组：先文件后文本，文件按 Files API 的 file_id 引用 */
type UserContent = Extract<MessageParam, { role: 'user' }>['content']

const withReminderContent = (content: UserContent, reminder: string): UserContent =>
  typeof content === 'string'
    ? content
      ? `${reminder}\n\n${content}`
      : reminder
    : [{ type: 'text' as const, text: reminder }, ...content]

/** 按图片预算过滤附件；非图片附件（文档）不受影响 */
export const filesForRequest = (
  files: FileAttachment[],
  imageIds?: ReadonlySet<string>
): FileAttachment[] =>
  imageIds ? files.filter((file) => !file.isImage || imageIds.has(file.id)) : files

const toUserParam = (
  { content, files }: UserMessage,
  reminder?: string,
  imageIds?: ReadonlySet<string>,
  inlineData?: InlineAttachmentData
): MessageParam => {
  const blocks = toFileBlocks(filesForRequest(files, imageIds), inlineData)
  const base: UserContent =
    blocks.length === 0
      ? content
      : [...blocks, ...(content ? [{ type: 'text' as const, text: content }] : [])]
  return { role: 'user', content: reminder ? withReminderContent(base, reminder) : base }
}

/**
 * assistant 的内容块按历史与续写场景转换：
 * - 历史思考及其签名不回传；开启思考时续写只保留本轮非空白思考及其签名；
 * - 文本块去掉 citations（服务端忽略）。相邻文本直接拼接，被思考或工具隔开的文本用空行连接；
 *   省略历史思考后仍保留其前后正文的空行；
 * - 工具调用和结果只保留 kind 为 read_link 的块，其他历史工具块不回传；
 * - 阅读链接结果原样回传，保留 signature：服务端解密后将页面拼回该轮提问末尾；
 */
const toAssistantParam = (
  { blocks }: AssistantMessage,
  prefix = false,
  thinking = false
): Extract<MessageParam, { role: 'assistant' }> => {
  const content: AssistantBlockParam[] = []
  // 成功阅读的网页靠签名恢复正文；缺少有效签名时，调用与结果都不回传。
  const unsignedReadLinks = new Set(
    blocks.flatMap((block) =>
      block.type === 'web_fetch_tool_result' &&
      block.kind === 'read_link' &&
      block.content.type === 'web_fetch_result' &&
      !block.signature?.trim()
        ? [block.tool_use_id]
        : []
    )
  )
  /** 正在拼接的文本块；遇到任何非文本块（含不回传的思考块）就结束 */
  let text: TextBlockParam | null = null
  for (const block of blocks) {
    // 空思考不改变续写位置，也不应把两段正文隔开，导致后端额外插入空行。
    if (prefix && block.type === 'thinking' && !block.thinking.trim()) {
      continue
    }
    if (block.type === 'text') {
      if (text) {
        text.text += block.text
      } else {
        const previous = content.at(-1)
        text = {
          type: 'text',
          text: `${previous?.type === 'text' ? '\n\n' : ''}${block.text}`,
        }
        content.push(text)
      }
      continue
    }
    text = null
    if (prefix && thinking && block.type === 'thinking') {
      // 续写保留本轮思考，历史轮次的思考省略。
      const { type, thinking, signature } = block
      content.push({ type, thinking, signature: signature ?? '' })
    } else if (
      block.type === 'server_tool_use' &&
      block.kind === 'read_link' &&
      !unsignedReadLinks.has(block.id)
    ) {
      const { type, id, name, input, kind } = block
      content.push({ type, id, name, input, kind })
    } else if (
      block.type === 'web_fetch_tool_result' &&
      block.kind === 'read_link' &&
      !unsignedReadLinks.has(block.tool_use_id)
    ) {
      content.push(block)
    }
  }
  return {
    role: 'assistant',
    content: content.filter((block) => block.type !== 'text' || block.text !== ''),
  }
}

/** 历史中会进入请求上下文的轮次：提问后紧跟可用回答的才保留 */
export const getContextRounds = (history: Message[]): [UserMessage, AssistantMessage][] => {
  const rounds: [UserMessage, AssistantMessage][] = []
  for (let i = 0; i + 1 < history.length; i++) {
    const [user, reply] = [history[i], history[i + 1]]
    if (user.role === 'user' && isUsableReply(reply)) {
      rounds.push([user, reply])
      i++
    }
  }
  return rounds
}

/**
 * 把会话转成请求的 messages：只保留「提问 + 有回答的回复」成对的轮次，最后接上本轮提问。
 * 失败或没有回答的轮次不进上下文。续写时末尾再带上本轮 assistant。
 */
export const toRequestMessages = (
  history: Message[],
  question: UserMessage,
  prefix?: AssistantMessage,
  thinking = prefix?.thinking ?? false,
  latestReminder?: string,
  /** 已折叠进记忆的助手消息；这些轮次不再发给模型 */
  foldedIds?: ReadonlySet<string>,
  /** 本次允许进入请求的图片 file id；不传=不过滤（兼容旧调用） */
  imageIds?: ReadonlySet<string>,
  /** 第三方站点的内联图片数据（附件本地 id → base64） */
  inlineData?: InlineAttachmentData
): MessageParam[] => {
  const messages: MessageParam[] = []
  let previousReminder: string | undefined
  let pendingReminder: string | undefined
  const appendReminder = (reminder: string | undefined) => {
    // 快照变化时挂到紧随其后的 user 消息上；不再使用服务端不支持的 latest_reminder 角色。
    if (reminder && reminder !== previousReminder) {
      pendingReminder = reminder
      previousReminder = reminder
    }
  }
  for (const [user, reply] of getContextRounds(history)) {
    if (foldedIds?.has(reply.id)) {
      continue
    }
    // 历史提问没有文字、附件也没有可用块（file_id 或内联数据）时，提问为空，连同回答一起省略。
    if (
      !user.content &&
      toFileBlocks(filesForRequest(user.files, imageIds), inlineData).length === 0
    ) {
      continue
    }
    appendReminder(reply.latestReminder)
    messages.push(
      toUserParam(user, pendingReminder, imageIds, inlineData),
      toAssistantParam(reply)
    )
    pendingReminder = undefined
  }
  appendReminder(latestReminder)
  messages.push(toUserParam(question, pendingReminder, imageIds, inlineData))
  if (prefix?.prefix) {
    const assistant = toAssistantParam(prefix, true, thinking)
    // 没有非空白正文或有效思考时直接重发原问题，避免服务端拒绝空 Prefill。
    if (
      assistant.content.some(
        (block) =>
          (block.type === 'text' && block.text.trim()) ||
          (block.type === 'thinking' && block.thinking.trim())
      )
    ) {
      messages.push(assistant)
    }
  }
  return messages
}

/**
 * 群聊请求：历史里已经是「用户 + 若干角色回复」的顺序，不再追加问题。
 * 只带走可用的正式回复，折叠进记忆的轮次跳过。
 */
export const toGroupRequestMessages = (
  history: Message[],
  latestReminder?: string,
  foldedIds?: ReadonlySet<string>,
  imageIds?: ReadonlySet<string>,
  prefix?: AssistantMessage,
  thinking = false,
  inlineData?: InlineAttachmentData
): MessageParam[] => {
  const messages: MessageParam[] = []
  let lastUserIndex = -1
  for (const message of history) {
    if (message.role === 'user') {
      if (
        !message.content &&
        toFileBlocks(filesForRequest(message.files, imageIds), inlineData).length === 0
      ) {
        continue
      }
      lastUserIndex = messages.length
      messages.push(toUserParam(message, undefined, imageIds, inlineData))
    } else if (isUsableReply(message) && !foldedIds?.has(message.id)) {
      messages.push(toAssistantParam(message))
    }
  }
  // 续写：把已写一半的回复作为 assistant 前缀带上，让模型接着写。
  if (prefix?.prefix) {
    const assistant = toAssistantParam(prefix, true, thinking)
    if (
      assistant.content.some(
        (block) =>
          (block.type === 'text' && block.text.trim()) ||
          (block.type === 'thinking' && block.thinking.trim())
      )
    ) {
      messages.push(assistant)
    }
  }
  // 群聊最后一轮通常是当前用户发言；把提醒挂到这条上，不新增角色。
  if (latestReminder && lastUserIndex >= 0) {
    const target = messages[lastUserIndex]
    if (target?.role === 'user') {
      messages[lastUserIndex] = {
        role: 'user',
        content: withReminderContent(target.content, latestReminder),
      }
    }
  }
  return messages
}

/**
 * 是否有可展示的有效内容：正文、思考、或服务端工具结果。
 * 空回复兜底用它判断——模型 200 + usage + 空正文不能当成正常消息。
 */
export const hasVisibleReplyContent = (reply: AssistantMessage): boolean =>
  reply.blocks.some((block) => {
    if (block.type === 'text') {
      return !block.isTemplate && Boolean(block.text.trim())
    }
    if (block.type === 'thinking') {
      return Boolean(block.thinking.trim())
    }
    return (
      block.type === 'server_tool_use' ||
      block.type === 'web_search_tool_result' ||
      block.type === 'web_fetch_tool_result'
    )
  })

/** done 且没有任何可展示内容、又不是拒答：空回复兜底用 */
export const isEmptyDoneReply = (reply: AssistantMessage): boolean =>
  reply.status === 'done' && reply.stopReason !== 'refusal' && !hasVisibleReplyContent(reply)

/** 思考用时（秒），至少 1 秒 */
export const getThinkingSeconds = (startedAt: number, endedAt: number) =>
  Math.max(1, Math.round((endedAt - startedAt) / 1000))
