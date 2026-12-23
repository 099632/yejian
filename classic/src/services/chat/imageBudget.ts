import type { Message, UserMessage } from './types.js'

/** 历史图片发送策略：只发本轮 / 最近几张 / 全部（仍受安全上限约束） */
export type HistoryImageMode = 'latest' | 'recent' | 'all'

/**
 * 历史图片预算：决定「哪些历史图片进入这次请求」。
 *
 * 服务端对单次请求的图片总量有硬上限（DeepSeek 目前 200MB），
 * 所以即使选「全部」也保留安全上限；长会话里图片全量重发会同时拖慢发送、
 * 抬高输入 token 与内存占用，这是「越聊越卡、越聊越贵」的主要来源。
 */
export const IMAGE_CAPS: Record<Exclude<HistoryImageMode, 'latest'>, { count: number; bytes: number }> = {
  recent: { count: 8, bytes: 24 * 1024 * 1024 },
  all: { count: 60, bytes: 150 * 1024 * 1024 },
}

/**
 * 从历史轮次里按预算挑图片：本轮提问的图片永远带上；历史图片从新到旧挑。
 * 返回的是「本地附件 id」集合，未选中的图片不会生成 image 块。
 */
export const selectRequestImages = (
  rounds: ReadonlyArray<readonly [UserMessage, Message]>,
  question: UserMessage,
  mode: HistoryImageMode,
  foldedIds?: ReadonlySet<string>
): Set<string> => {
  const selected = new Set<string>()
  let count = 0
  let bytes = 0
  // 本轮提问的图片永远带上，且不占历史图片预算（用户刚发的图不能被悄悄丢）
  for (const file of question.files) {
    if (file.isImage) {
      selected.add(file.id)
    }
  }
  if (mode === 'latest') {
    return selected
  }
  const cap = IMAGE_CAPS[mode]
  for (let index = rounds.length - 1; index >= 0; index -= 1) {
    const [user, reply] = rounds[index]
    if (foldedIds?.has(reply.id)) {
      continue
    }
    for (let fileIndex = user.files.length - 1; fileIndex >= 0; fileIndex -= 1) {
      const file = user.files[fileIndex]
      if (!file.isImage || selected.has(file.id)) {
        continue
      }
      if (count >= cap.count || bytes + Math.max(0, file.size || 0) > cap.bytes) {
        continue
      }
      selected.add(file.id)
      count += 1
      bytes += Math.max(0, file.size || 0)
    }
  }
  return selected
}
