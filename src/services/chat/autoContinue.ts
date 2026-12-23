/**
 * 「要不要自动续写」的判定，独立成纯函数方便单测。
 *
 * 规则：
 * - 服务端 max_tokens 截断 → 续写（还有目标没写完）；
 * - 自然收尾（end_turn）但字数低于目标下限 → 续写；
 * - **一个正文都没写出来**（replyChars === 0）→ 不续写：第三方网关/内容审查
 *   返回空回复时，续写只会把同一份空回复再请求两次，既没用又让网关把它记成
 *   「客户端反复断开」。
 */
export type AutoContinueInput = {
  /** 已收到正文的字数（不含思考） */
  replyChars: number
  stopReason?: string
  /** 目标下限（0 表示不判「够不够长」） */
  goalMin: number
  continueRounds: number
  maxRounds: number
  /** 前缀续写被禁用（prefix === false） */
  prefixBlocked?: boolean
}

export const shouldAutoContinue = ({
  replyChars,
  stopReason,
  goalMin,
  continueRounds,
  maxRounds,
  prefixBlocked = false,
}: AutoContinueInput): boolean => {
  if (prefixBlocked || continueRounds >= maxRounds || goalMin <= 0) {
    return false
  }
  if (replyChars <= 0) {
    return false
  }
  if (stopReason === 'max_tokens') {
    return true
  }
  return stopReason === 'end_turn' && replyChars < goalMin
}
