import { runUtilityCall } from '../aiUtility.js'
import type { Session, SessionContinuity } from './types.js'
import { getVisibleMessages } from './branches.js'

/** 绑定到单个会话的“前情档案”；不是角色卡，也不跨会话共享。 */
export type { SessionContinuity } from './types.js'
const SYSTEM = `你是角色扮演对话的前情分析助手。请从给定旧对话中提取“接着聊”必须知道的连续性信息。
只输出 JSON，不要 Markdown，不要解释：
{
 "relationship": "两人当前关系、认识多久、关系阶段、最近的矛盾或变化",
 "characterName": "AI 扮演的主要角色名",
 "characterSpeech": "该角色的说话风格、称呼方式、语气特点",
 "userName": "用户扮演的角色名",
 "userAddress": "角色通常怎么称呼用户",
 "userTraits": "用户在对话中表现出的性格、身份、偏好、边界",
 "userSpeech": "用户的说话风格和习惯",
 "lastScene": "对话结束时的时间、地点、正在发生的事",
 "threads": ["未完成的约定、伏笔、待办，最多 6 条"],
 "summary": "这段对话的简短前情摘要，200 字以内"
}
只根据对话内容，不要编造；没有的信息留空字符串或空数组。`

const parse = (text: string): SessionContinuity | null => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    return null
  }
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
    const str = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string).trim() : '')
    const threads = Array.isArray(raw.threads)
      ? raw.threads.filter((item): item is string => typeof item === 'string').slice(0, 6)
      : []
    return {
      relationship: str('relationship'),
      characterName: str('characterName'),
      characterSpeech: str('characterSpeech'),
      userName: str('userName'),
      userAddress: str('userAddress'),
      userTraits: str('userTraits'),
      userSpeech: str('userSpeech'),
      lastScene: str('lastScene'),
      threads,
      summary: str('summary'),
      updatedAt: Date.now(),
    }
  } catch {
    return null
  }
}

export const buildContinuityPrompt = (session: Session): string => {
  const c = session.continuity
  if (!c) {
    return ''
  }
  const lines: string[] = []
  if (c.relationship) {
    lines.push(`关系：${c.relationship}`)
  }
  if (c.characterName) {
    lines.push(`你扮演：${c.characterName}`)
  }
  if (c.characterSpeech) {
    lines.push(`说话方式：${c.characterSpeech}`)
  }
  if (c.userName) {
    lines.push(`对方：${c.userName}`)
  }
  if (c.userAddress) {
    lines.push(`你通常称呼对方：${c.userAddress}`)
  }
  if (c.userTraits) {
    lines.push(`对方的特点：${c.userTraits}`)
  }
  if (c.userSpeech) {
    lines.push(`对方的说话方式：${c.userSpeech}`)
  }
  if (c.lastScene) {
    lines.push(`上次停在这里：${c.lastScene}`)
  }
  if (c.threads.length > 0) {
    lines.push(`未完成：${c.threads.join('；')}`)
  }
  if (c.summary) {
    lines.push(`前情：${c.summary}`)
  }
  if (lines.length === 0) {
    return ''
  }
  return `【前情与关系】\n${lines.join('\n')}\n\n这不是初次见面。不要重新自我介绍，不要问已经知道的事，不要表现得像刚认识；自然使用称呼、共同经历和之前约定。除非用户要求，不要主动总结前情。`
}

/** 分析一段导入对话的前情；调用一次 Flash，只读有限长度 */
export const analyzeSessionContinuity = async (
  session: Session,
  apiKey: string
): Promise<SessionContinuity | null> => {
  const messages = getVisibleMessages(session)
  const text = messages
    .map((message) =>
      message.role === 'user'
        ? `用户：${message.content}`
        : `角色：${message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n')}`
    )
    .filter((line) => line.trim().length > 0)
    .join('\n\n')
  if (!text.trim()) {
    return null
  }
  // 首尾各取一段：开头通常交代身份/关系，结尾通常是最新进度。
  const head = text.slice(0, 36_000)
  const tail = text.length > 48_000 ? text.slice(-16_000) : ''
  const output = await runUtilityCall({
    apiKey,
    purpose: 'continuity',
    system: SYSTEM,
    user: tail ? `${head}\n\n【结尾】\n${tail}` : head,
    sessionId: session.id,
  })
  return parse(output)
}
