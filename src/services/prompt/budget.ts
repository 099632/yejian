import type { ThinkingEffort } from '../settings.js'

/** 思考预算也占 max_tokens；按档位预留，避免正文被思考挤掉 */
const thinkingReserve = (effort: ThinkingEffort): number =>
  effort === 'max' ? 8192 : effort === 'high' ? 4096 : 2048

/**
 * 输出 token 预算：目标字数换算成 token，并给续写/思考留余量。
 * 目标 0 时返回 undefined，交给服务端默认上限 —— 没设字数的人不应该被人为封顶。
 *
 * 为什么放 services/prompt/ 而不是 services/chat/：world/write 也要用，
 * 而架构守卫禁止 world/write 反向 import 聊天运行时（2026-11-25 修 test:pure 守卫报错）。
 */
export const outputTokenBudget = (
  targetChars: number,
  currentChars = 0,
  thinking = false,
  effort: ThinkingEffort = 'low'
): number | undefined => {
  if (targetChars <= 0) {
    return undefined
  }
  const remaining = Math.max(0, targetChars - currentChars)
  const budget = Math.ceil(remaining * 2) + 512 + (thinking ? thinkingReserve(effort) : 0)
  return Math.min(32_000, Math.max(1024, budget))
}
