import { replyTargetRange } from './replyTarget.js'

/**
 * 拼到「最后一条 user 消息」尾部的动态内容。
 *
 * 为什么不放 system：服务端上下文缓存是**前缀匹配**——system 里任何一段每轮变化，
 * 都会让后面的所有历史消息缓存失效（2026-11-22 定位：结构化记忆按轮检索塞进 system，
 * 命中率从 ~100% 掉到 2%~十几）。所以每轮会变的东西统一放这里，system 保持稳定。
 *
 * 内容：
 * - 结构化记忆事实（按本轮输入检索，每轮不同）
 * - 显式篇幅提醒（只有用户设了目标时才有）
 * - 当前具体时刻（可选；默认关闭，避免模型每轮报时）
 */
const pad2 = (n: number) => String(n).padStart(2, '0')

/** 浏览器本地 24 小时制时分（HH:mm） */
export const formatClockTime = (now = new Date()): string =>
  `${pad2(now.getHours())}:${pad2(now.getMinutes())}`

export const buildTailNote = ({
  memoryFacts,
  replyTarget,
  clockTime,
}: {
  memoryFacts: string
  replyTarget: number
  /** 当前具体时刻；null/空表示不附 */
  clockTime?: string | null
}): string => {
  const parts: string[] = []
  if (memoryFacts.trim()) {
    parts.push(
      `【记忆·当前状态】以下是已确认的事实与约定（按相关度挑出）。它们是当前状态，不是猜测；与历史对话冲突时以最近对话为准，不要编造新的关系或场景变化：\n${memoryFacts.trim()}`
    )
  }
  if (replyTarget > 0) {
    const { min, max } = replyTargetRange(replyTarget)
    parts.push(
      `（本场要求：回复约 ${replyTarget} 个汉字，可接受 ${min}–${max} 字；直接写角色/剧情内容，不要声明长度，也不需要回应本条括号内容。）`
    )
  }
  if (clockTime?.trim()) {
    parts.push(
      `<system_time>${clockTime.trim()}（环境时间参考，仅在语境自然相关时使用，不必每轮刻意提及）</system_time>`
    )
  }
  return parts.join('\n\n')
}
