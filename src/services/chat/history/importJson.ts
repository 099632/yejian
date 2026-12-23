import * as db from '../db.js'
import { createId } from '../../../utils/id.js'
import { mergeHistory } from '../store.js'
import type { AssistantMessage, Message, Session, UserMessage } from '../types.js'

/** 第三方 JSON 兼容导入：只恢复文字对话，不写 ZIP 归档。 */
export type JsonConversation = {
  title: string
  createdAt: number
  updatedAt: number
  messages: { role: 'user' | 'assistant'; text: string; createdAt: number }[]
  attachmentsSkipped: number
}

export type JsonScan = {
  conversations: JsonConversation[]
  messageCount: number
  attachmentsSkipped: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const textOf = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') {
          return item
        }
        if (isRecord(item) && typeof item.text === 'string') {
          return item.text
        }
        return ''
      })
      .filter(Boolean)
      .join('\n')
  }
  if (isRecord(value)) {
    if (typeof value.text === 'string') {
      return value.text
    }
    if (value.parts) {
      return textOf(value.parts)
    }
  }
  return ''
}

const timeOf = (value: unknown, fallback: number): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 10_000_000_000 ? value : value * 1000
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) {
      return parsed
    }
  }
  return fallback
}

const roleOf = (message: Record<string, unknown>): 'user' | 'assistant' | null => {
  const author = isRecord(message.author) ? message.author.role : undefined
  const role = typeof message.role === 'string' ? message.role : author
  if (role === 'user' || role === 'USER') {
    return 'user'
  }
  if (role === 'assistant' || role === 'ASSISTANT') {
    return 'assistant'
  }
  return null
}

const messageText = (message: Record<string, unknown>): { text: string; attachments: number } => {
  const content = message.content
  const text = isRecord(content) && 'parts' in content ? textOf(content.parts) : textOf(content)
  if (typeof content === 'string' || Array.isArray(content)) {
    const attachments = Array.isArray(content)
      ? content.filter((block) => isRecord(block) && (block.type === 'image' || block.type === 'file')).length
      : 0
    return { text: text.trim(), attachments }
  }
  return { text: text.trim(), attachments: 0 }
}

const fromMapping = (mapping: Record<string, unknown>, current: unknown): unknown[] => {
  const path: unknown[] = []
  let id = typeof current === 'string' ? current : ''
  if (!id) {
    const rows = Object.values(mapping).filter(isRecord)
    const leaf = rows.find((row) => !isRecord(row.children) || Object.keys(row.children).length === 0)
    id = leaf && typeof leaf.id === 'string' ? leaf.id : ''
  }
  const seen = new Set<string>()
  while (id && !seen.has(id)) {
    seen.add(id)
    const node = mapping[id]
    if (!isRecord(node)) {
      break
    }
    if (isRecord(node.message)) {
      path.unshift(node.message)
    }
    id = typeof node.parent === 'string' ? node.parent : ''
  }
  return path
}

const conversationMessages = (conversation: Record<string, unknown>): unknown[] => {
  if ('messages' in conversation) {
    return Array.isArray(conversation.messages) ? conversation.messages : []
  }
  if ('chat_messages' in conversation) {
    return Array.isArray(conversation.chat_messages) ? conversation.chat_messages : []
  }
  if (isRecord(conversation.mapping)) {
    return fromMapping(conversation.mapping, conversation.current_node ?? conversation.current_message_id)
  }
  return []
}

const listOf = (data: unknown): Record<string, unknown>[] => {
  if (Array.isArray(data)) {
    // 扁平消息数组当作一个会话
    if (data.every((item) => isRecord(item) && roleOf(item))) {
      return [{ title: 'JSON 导入的对话', messages: data }]
    }
    return data.filter(isRecord)
  }
  if (!isRecord(data)) {
    return []
  }
  for (const key of ['conversations', 'sessions', 'chats', 'data', 'items', 'list']) {
    if (Array.isArray(data[key])) {
      return (data[key] as unknown[]).filter(isRecord)
    }
  }
  if ('messages' in data || 'chat_messages' in data || 'mapping' in data) {
    return [data]
  }
  return []
}

const normalizeConversation = (conversation: Record<string, unknown>): JsonConversation | null => {
  const now = Date.now()
  const rawMessages = conversationMessages(conversation)
  const messages: JsonConversation['messages'] = []
  let attachmentsSkipped = 0
  for (const item of rawMessages) {
    if (!isRecord(item)) {
      continue
    }
    const role = roleOf(item)
    if (!role) {
      continue
    }
    const { text, attachments } = messageText(item)
    attachmentsSkipped += attachments
    if (!text) {
      continue
    }
    messages.push({ role, text, createdAt: timeOf(item.createdAt ?? item.create_time, now) })
  }
  if (messages.length === 0) {
    return null
  }
  const titleRaw = conversation.title ?? conversation.name ?? conversation.subject
  const firstUser = messages.find((message) => message.role === 'user')
  const title =
    typeof titleRaw === 'string' && titleRaw.trim()
      ? titleRaw.trim()
      : (firstUser?.text ?? 'JSON 导入的对话').replace(/\s+/g, ' ').slice(0, 30)
  return {
    title,
    createdAt: timeOf(conversation.createdAt ?? conversation.inserted_at, messages[0]?.createdAt ?? now),
    updatedAt: timeOf(
      conversation.updatedAt ?? conversation.updated_at,
      messages[messages.length - 1]?.createdAt ?? now
    ),
    messages,
    attachmentsSkipped,
  }
}

/** 扫描 JSON，不写库；结构不认识时返回空 */
export const scanJsonHistory = async (file: File): Promise<JsonScan> => {
  const data: unknown = JSON.parse(await file.text())
  const conversations = listOf(data)
    .map(normalizeConversation)
    .filter((row): row is JsonConversation => Boolean(row))
  return {
    conversations,
    messageCount: conversations.reduce((total, row) => total + row.messages.length, 0),
    attachmentsSkipped: conversations.reduce((total, row) => total + row.attachmentsSkipped, 0),
  }
}

/** 确认后写入：只生成纯文字会话；附件/分支/角色绑定等不恢复 */
export const importJsonHistory = async (scan: JsonScan): Promise<number> => {
  if (scan.conversations.length === 0) {
    return 0
  }
  const sessions: Session[] = scan.conversations.map((conversation) => {
    const now = conversation.updatedAt || Date.now()
    const messages: Message[] = []
    let parentId: string | null = null
    for (const row of conversation.messages) {
      const id = createId()
      if (row.role === 'user') {
        const user: UserMessage = {
          id,
          role: 'user',
          content: row.text,
          files: [],
          createdAt: row.createdAt,
          parentId,
        }
        messages.push(user)
      } else {
        const assistant: AssistantMessage = {
          id,
          role: 'assistant',
          createdAt: row.createdAt,
          parentId,
          model: null,
          prefix: true,
          status: 'done',
          blocks: [{ type: 'text', text: row.text }],
        }
        messages.push(assistant)
      }
      if (parentId) {
        const parent = messages.find((message) => message.id === parentId)
        if (parent) {
          parent.selectedChildId = id
        }
      }
      parentId = id
    }
    return {
      id: createId(),
      // 导入的聊天记录天然是角色扮演；文游/写文以后走各自的导入入口
      mode: 'chat',
      title: conversation.title,
      createdAt: conversation.createdAt || now,
      updatedAt: now,
      messages,
      rootMessageId: messages[0]?.id ?? null,
      worldbookBookIds: [],
    }
  })
  await mergeHistory(async () => {
    for (const session of sessions) {
      await db.addStagingSession(session)
    }
  })
  return sessions.length
}
