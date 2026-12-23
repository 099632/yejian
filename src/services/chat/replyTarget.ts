import type { AssistantMessage } from './types.js'

/**
 * 严格的字数目标。只有用户显式设置过（>0）才有值；未设置与「不限」都返回 0。
 * 用于：max_tokens 预算、消息尾部的字数提醒、气泡的「字数不足」提示。
 */
export const effectiveReplyTarget = (session?: { replyMinChars?: number }): number =>
  session?.replyMinChars ?? 0

/** 目标字数的可选值：两个常用档 + 自定义（长文用自定义填 2000–3000） */
export const REPLY_TARGET_PRESETS = [200, 500] as const
export const REPLY_TARGET_MIN = 100
export const REPLY_TARGET_MAX = 5000

/** 目标字数上限：一轮最多 5000 字，再长应拆成多段生成 */
export const clampReplyTarget = (value: number): number =>
  Math.min(REPLY_TARGET_MAX, Math.max(REPLY_TARGET_MIN, Math.round(value)))

const punctuation = /[\s\p{P}\p{S}]/gu

/**
 * 统计正文“字数”：去掉空白、标点和符号后的字符数。
 * 中文按汉字计，英文按字母计；和提示词里的“不少于 N 字”口径保持一致。
 */
export const countContentChars = (text: string): number => [...text.replace(punctuation, '')].length

/** 回复正文（不含模板提示）的字数 */
export const replyContentChars = (reply: AssistantMessage): number =>
  countContentChars(
    reply.blocks
      .map((block) => (block.type === 'text' && !block.isTemplate ? block.text : ''))
      .join('')
  )

/** 目标字数的可接受区间：提示词和“过短”提示共用，避免一个说 200、另一个还按 200 判短 */
export const replyTargetRange = (targetChars: number): { min: number; max: number } => ({
  min: Math.max(1, Math.ceil(targetChars * 0.85)),
  max: Math.max(1, Math.ceil(targetChars * 1.15)),
})

// 输出预算挪到 services/prompt/budget.ts（world/write 也要用，不能被架构守卫拦）。
// 这里保留导出，聊天侧原有 import 不用改。
export { outputTokenBudget } from '../prompt/budget.js'
