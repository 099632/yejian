/**
 * 清洗「出戏」内容：模型偶尔会在正文里写元信息（本次生成过短、如需长版请重新生成、OOC、系统提示…），
 * 这些句子一旦进入历史/记忆，会在后续被模仿。这里做本地规则扫描与清理，不调用模型。
 */
import type { AssistantMessage, Message, Session } from './types.js'

const OOC_PATTERNS: RegExp[] = [
  /本次(生成|回答|回复)(过短|太短|偏短|不足)/,
  /(生成|回答|回复)(内容)?(过短|太短|偏短|不足)/,
  /(回答|回复).{0,8}(过短|太短|不足)/,
  /字数(不足|不够|太少|未达)/,
  /如需(长版|更长|详细版|加长)/,
  /需要(长版|更长|详细版)/,
  /(请|可以|要不要|是否)?(重新生成|重新回答|再生成一次|让我重新生成)/,
  /我会(重新生成|重新回答|补上|再写一版)/,
  /(本次|这条)(回复|生成).{0,20}(短|不足)/,
  /(OOC|occ)(?=[）)】\s]|$)/,
  /(回复|回答|生成|写).{0,8}(长一点|长一些|更长|加长|长版|详细版)/,
  /(至少|不少于)\s*\d+\s*字/,
  /要求.{0,6}(长版|更长|加长|长一点)/,
  /(回复|回答|生成).{0,6}(简短|偏短|短一点|短一些|不要太长|别太长)/,
  /(篇幅|字数).{0,8}(短|少|不要长|不够)/,
  /(喜欢|偏好|要求|希望).{0,8}(简短|简洁|短一些|短一点)/,
  /(想要|需要|希望|可以).{0,6}(更长|长一点|长一些).{0,10}(重新生成|再生成|切换版本)/,
  /(点击|点|按).{0,8}(重新生成|切换版本).{0,8}(更长|长一点|长一些)/,
  /作为(一个)?(AI|人工智能|语言模型)/,
  /系统(提示|说明)[：:]/,
]

const isOocLine = (line: string) => {
  const trimmed = line.trim()
  return trimmed.length > 0 && OOC_PATTERNS.some((pattern) => pattern.test(trimmed))
}

const stripOocLines = (text: string): { text: string; removed: number } => {
  const lines = text.split('\n')
  const kept: string[] = []
  let removed = 0
  for (const line of lines) {
    if (isOocLine(line)) {
      removed += 1
      continue
    }
    kept.push(line)
  }
  return {
    text: kept.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    removed,
  }
}

export type OocCounts = {
  assistantMessages: number
  assistantLines: number
  userMessages: number
  memoryNotes: number
  checkpointLines: number
}

export type OocCleanOptions = {
  /** 同时清理用户消息里的长度/重生成指令（可能改变历史对话内容） */
  stripUserMeta?: boolean
  /** 是否清理记忆笔记与检查点（默认 true） */
  cleanMemory?: boolean
}

const countUserMeta = (message: Message): number => {
  if (message.role !== 'user') {
    return 0
  }
  return message.content.split('\n').filter(isOocLine).length
}

export const scanOoc = (session: Session): OocCounts => {
  let assistantMessages = 0
  let assistantLines = 0
  let userMessages = 0
  for (const message of session.messages) {
    if (message.role === 'assistant') {
      let messageLines = 0
      for (const block of message.blocks) {
        if (block.type === 'text') {
          messageLines += block.text.split('\n').filter(isOocLine).length
        }
      }
      if (messageLines > 0) {
        assistantMessages += 1
        assistantLines += messageLines
      }
    } else {
      const lines = countUserMeta(message)
      if (lines > 0) {
        userMessages += lines
      }
    }
  }
  const memory = session.memory
  const memoryNotes = (memory?.notes ?? []).filter((note) => stripOocLines(note.text).removed > 0).length
  const checkpointLines = memory?.checkpoint
    ? memory.checkpoint.summary.split('\n').filter(isOocLine).length
    : 0
  return { assistantMessages, assistantLines, userMessages, memoryNotes, checkpointLines }
}

export type OocCleanResult = {
  session: Session
  counts: OocCounts
  cleaned: number
}

/** 返回清理后的会话（不写库），cleaned 是实际清理的句子/条目数 */
export const cleanOoc = (session: Session, options: OocCleanOptions = {}): OocCleanResult => {
  const counts = scanOoc(session)
  let cleaned = 0

  const messages: Message[] = session.messages.map((message) => {
    if (message.role === 'user') {
      if (!options.stripUserMeta) {
        return message
      }
      const stripped = stripOocLines(message.content)
      if (stripped.removed === 0) {
        return message
      }
      cleaned += stripped.removed
      return { ...message, content: stripped.text }
    }
    let removedInMessage = 0
    let changed = false
    const blocks = (message as AssistantMessage).blocks.map((block) => {
      if (block.type !== 'text') {
        return block
      }
      const stripped = stripOocLines(block.text)
      if (stripped.removed === 0) {
        return block
      }
      removedInMessage += stripped.removed
      changed = true
      return { ...block, text: stripped.text }
    })
    if (!changed) {
      return message
    }
    cleaned += removedInMessage
    return {
      ...(message as AssistantMessage),
      blocks,
      editedAt: Date.now(),
    }
  })

  let memory = session.memory
  if (options.cleanMemory !== false && memory) {
    let changed = false
    const notes = memory.notes.filter((note) => {
      const stripped = stripOocLines(note.text)
      if (stripped.removed > 0) {
        cleaned += 1
        changed = true
        return false
      }
      return true
    })
    let checkpoint = memory.checkpoint
    if (checkpoint) {
      const stripped = stripOocLines(checkpoint.summary)
      if (stripped.removed > 0) {
        cleaned += stripped.removed
        changed = true
        checkpoint =
          stripped.text.length > 0
            ? { ...checkpoint, summary: stripped.text }
            : undefined
      }
    }
    if (changed) {
      memory = {
        ...memory,
        notes,
        ...(checkpoint ? { checkpoint } : { checkpoint: undefined }),
        updatedAt: Date.now(),
      }
    }
  }

  return {
    session: { ...session, messages, ...(memory !== session.memory ? { memory } : {}) },
    counts,
    cleaned,
  }
}
