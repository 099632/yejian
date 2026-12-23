import { runUtilityCall } from '../aiUtility.js'
import { getVisibleMessages } from './branches.js'
import type { Session } from './types.js'

/**
 * 从旧角色扮演对话反推一张角色卡；无卡导入的会话可以一键生成，
 * 生成后与手动/导入的卡一样进入角色卡库，能用在别的会话里。
 */
const SYSTEM = `你是角色卡整理助手。用户会给你一段已有的角色扮演对话（用户 vs AI 角色）。
请从中提取出 AI 角色的角色卡，只输出 JSON，不要 Markdown、不要解释：
{
  "name": "AI 角色的名字（对话里明确出现的名字；没有就写「角色」）",
  "description": "身份、背景、世界观相关设定，200-400 字，只写对话里出现或能合理推断的内容，不要编造设定",
  "personality": "性格特点，100-200 字，包含矛盾点和反差",
  "style": "说话方式：语气、口癖、称呼对方的方式、句子长短，150 字以内",
  "rules": "行为准则与边界：会做什么、不会做什么、禁忌话题，150 字以内",
  "behavior": "互动模式：与对方的关系、亲密度、动作与心理描写的尺度，100 字以内",
  "scenario": "对话结束时的时间、地点、正在发生的事，100 字以内",
  "firstMessage": "AI 角色在对话里的第一句台词，原文摘录；没有就空字符串",
  "exampleDialogue": "从对话里摘 2-4 行最能体现角色说话方式的台词，保留「角色名：」前缀，原文摘录"
}
要求：只根据对话内容，不编造；角色在对话里没提过的设定留空字符串。`

const HISTORY_HEAD = 30
const HISTORY_TAIL = 40
const PER_MESSAGE_CHARS = 800
const TOTAL_CHARS = 24_000

const cut = (text: string, limit: number) =>
  text.length <= limit ? text : `${text.slice(0, Math.ceil(limit * 0.7))}…${text.slice(-Math.floor(limit * 0.3))}`

const transcriptOf = (session: Session): string => {
  const visible = getVisibleMessages(session)
  const picked =
    visible.length <= HISTORY_HEAD + HISTORY_TAIL
      ? visible
      : [...visible.slice(0, HISTORY_HEAD), ...visible.slice(-HISTORY_TAIL)]
  const lines = picked.flatMap((message) => {
    if (message.role === 'user') {
      const content = message.content.trim()
      return content ? [`用户：${cut(content, PER_MESSAGE_CHARS)}`] : []
    }
    const text = message.blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n')
      .trim()
    return text ? [`角色：${cut(text, PER_MESSAGE_CHARS)}`] : []
  })
  const joined = lines.join('\n\n')
  return joined.length <= TOTAL_CHARS
    ? joined
    : `${joined.slice(0, Math.ceil(TOTAL_CHARS * 0.6))}\n…\n${joined.slice(-Math.floor(TOTAL_CHARS * 0.4))}`
}

const text = (raw: Record<string, unknown>, key: string) =>
  typeof raw[key] === 'string' ? (raw[key] as string).trim() : ''

export type GeneratedCard = {
  name: string
  description: string
  personality: string
  style: string
  rules: string
  behavior: string
  scenario: string
  firstMessage: string
  exampleDialogue: string
}

export const generateCardFromSession = async (
  session: Session,
  apiKey: string
): Promise<GeneratedCard | null> => {
  const transcript = transcriptOf(session)
  if (!transcript) {
    return null
  }
  const output = await runUtilityCall({
    apiKey,
    purpose: 'profile',
    system: SYSTEM,
    user: `下面是一段已有的角色扮演对话，请为其中的 AI 角色整理一张角色卡：\n\n${transcript}`,
    sessionId: session.id,
  })
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start < 0 || end <= start) {
    return null
  }
  try {
    const raw = JSON.parse(output.slice(start, end + 1)) as Record<string, unknown>
    return {
      name: text(raw, 'name') || '角色',
      description: text(raw, 'description'),
      personality: text(raw, 'personality'),
      style: text(raw, 'style'),
      rules: text(raw, 'rules'),
      behavior: text(raw, 'behavior'),
      scenario: text(raw, 'scenario'),
      firstMessage: text(raw, 'firstMessage'),
      exampleDialogue: text(raw, 'exampleDialogue'),
    }
  } catch {
    return null
  }
}
