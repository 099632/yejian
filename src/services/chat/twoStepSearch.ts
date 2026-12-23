import { streamMessage } from '../api/client.js'
import type { ChatModel, MessageParam, ServerToolBlock } from '../api/types.js'
import { applyEvent, getContextRounds } from './reply.js'
import { buildChatRequest } from './request.js'
import { sanitizeSurrogates } from '../../utils/safeText.js'
import { stripSpecialTokens } from '../../utils/specialTokens.js'
import type { AssistantMessage, Message, UserMessage } from './types.js'

/**
 * 长上下文联网「两步法」：
 * 第一步：只用最近几轮 + 当前问题，带搜索工具，产出一份事实摘要；
 * 第二步（调用方）：完整历史 + 摘要，走标准模式回答。
 *
 * 为什么要拆：请求里一旦出现联网/读链接/标题/严格审查，输入上限就掉到 32768 token，
 * 长对话放不下。第一步的上下文远小于 32768，第二步不带工具所以能回标准模式。
 */

const MAX_HISTORY_TURNS = 3
const MAX_HISTORY_CHARS = 1_200
const MAX_QUESTION_CHARS = 3_000
const MAX_SUMMARY_CHARS = 6_000

const clip = (text: string, max: number): string => {
  const trimmed = text.trim()
  return trimmed.length <= max ? trimmed : `${trimmed.slice(0, max)}…`
}

const assistantText = (message: AssistantMessage): string =>
  message.blocks
    .filter((block) => block.type === 'text' && !block.isTemplate)
    .map((block) => (block.type === 'text' ? block.text.trim() : ''))
    .filter(Boolean)
    .join('\n')

const buildStepMessages = (
  history: Message[],
  question: UserMessage
): MessageParam[] => {
  const messages: MessageParam[] = []
  for (const [user, reply] of getContextRounds(history).slice(-MAX_HISTORY_TURNS)) {
    const fileHint =
      user.files.length > 0
        ? `[附件：${user.files.map((file) => file.name).join('、')}]\n`
        : ''
    const content = clip(`${fileHint}${user.content}`, MAX_HISTORY_CHARS)
    if (content) {
      messages.push({ role: 'user', content })
    }
    const answer = clip(assistantText(reply), MAX_HISTORY_CHARS)
    if (answer) {
      messages.push({ role: 'assistant', content: [{ type: 'text', text: answer }] })
    }
  }
  // 首条必须是 user，避免历史从 assistant 开始
  while (messages[0]?.role === 'assistant') {
    messages.shift()
  }
  const currentFiles =
    question.files.length > 0
      ? `[本轮附件：${question.files.map((file) => file.name).join('、')}]\n`
      : ''
  messages.push({
    role: 'user',
    content: clip(`${currentFiles}${question.content}`, MAX_QUESTION_CHARS) || '请帮我检索相关最新资料。',
  })
  return messages
}

const STEP1_SYSTEM = `你是一个联网检索助手。用户当前处于长上下文或携带大附件的对话中，请你根据最近的对话背景和当前提问：
1. 提炼最准确的搜索关键词，调用联网搜索或阅读链接工具获取最新、可靠的事实信息；
2. 用简明、客观的中文整理出「联网检索参考摘要」（列出关键事实、时间、数据与来源标题/链接）；
3. 只提供事实检索摘要，不要扮演人设，也不要编造未检索到的信息。`

export type TwoStepSearchResult = {
  /** 注入第二步主模型 system 的检索摘要 */
  summary: string
  /** 第一步产生的搜索工具块，交给界面展示 */
  toolBlocks: ServerToolBlock[]
  /** 第一步是否实际触发了搜索或阅读链接工具 */
  usedTools: boolean
}

/**
 * 跑第一步检索。失败/没触发工具时返回 null，调用方回退到原来的单步请求。
 * 不在这里处理第二步，也不改主回复状态。
 */
export const runTwoStepSearch = async (options: {
  apiKey: string
  model: ChatModel
  history: Message[]
  question: UserMessage
  latestReminder: string
  signal: AbortSignal
}): Promise<TwoStepSearchResult | null> => {
  const { apiKey, model, history, question, latestReminder, signal } = options
  const messages = buildStepMessages(history, question)
  const body = buildChatRequest({
    official: true,
    model,
    system: `${STEP1_SYSTEM}\n\n当前时间/环境：${latestReminder}`,
    messages,
    thinking: false,
    effort: 'low',
    safety: 'low',
    search: true,
    wantsTitle: false,
    maxTokens: 1200,
    questionText: question.content,
  })
  if (!body.tools?.length) {
    return null
  }

  let stepReply: AssistantMessage = {
    id: 'two-step-search',
    role: 'assistant',
    createdAt: Date.now(),
    model,
    status: 'streaming',
    blocks: [],
    prefix: false,
  }
  const blockIndexes = new Map<number, number>()
  let usedTools = false
  for await (const event of streamMessage(apiKey, body, signal)) {
    if (event.type === 'content_block_start') {
      const block = event.content_block
      if (
        block.type === 'server_tool_use' ||
        block.type === 'web_search_tool_result' ||
        block.type === 'web_fetch_tool_result'
      ) {
        usedTools = true
      }
    }
    stepReply = applyEvent(stepReply, event, Date.now(), blockIndexes)
  }

  const summary = clip(
    stripSpecialTokens(
      sanitizeSurrogates(
        stepReply.blocks
          .filter((block) => block.type === 'text')
          .map((block) => (block.type === 'text' ? block.text : ''))
          .join('\n')
          .trim()
      )
    ),
    MAX_SUMMARY_CHARS
  )
  if (!usedTools || !summary) {
    return null
  }
  const toolBlocks = stepReply.blocks.filter(
    (block): block is ServerToolBlock =>
      block.type === 'server_tool_use' ||
      block.type === 'web_search_tool_result' ||
      block.type === 'web_fetch_tool_result'
  )
  return { summary, toolBlocks, usedTools }
}
