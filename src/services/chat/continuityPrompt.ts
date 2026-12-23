import type { Session } from './types.js'

/**
 * 前情档案 → 一段可注入的提示。纯函数，不依赖 API 层。
 * 单独成文件是为了让 prompt 组装（systemPrompt）不必牵出整个 API 客户端，
 * 纯测试（node --experimental-strip-types）也能直接跑。
 */
export const buildContinuityPrompt = (session: Session): string => {
  const c = session.continuity
  if (!c) {
    return ''
  }
  // 有检查点时，检查点负责「最近发生了什么」；前情档案只保留稳定的人设/关系/称呼。
  // 否则同一段过去被两份来源以不同说法注进 prompt，旧地点/旧时间会互相打架
  // （1.0.59 修的「家里戴戒指 vs 山上戴戒指」就是这个来源）。
  const hasCheckpoint = Boolean(session.memory?.checkpoint?.summary.trim())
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
  if (!hasCheckpoint) {
    if (c.lastScene) {
      lines.push(`上次停在这里：${c.lastScene}`)
    }
    if (c.threads.length > 0) {
      lines.push(`未完成：${c.threads.join('；')}`)
    }
    if (c.summary) {
      lines.push(`前情：${c.summary}`)
    }
  }
  if (lines.length === 0) {
    return ''
  }
  return `【前情与关系】\n${lines.join('\n')}\n\n这不是初次见面。不要重新自我介绍，不要问已经知道的事，不要表现得像刚认识；自然使用称呼、共同经历和之前约定。除非用户要求，不要主动总结前情。`
}
