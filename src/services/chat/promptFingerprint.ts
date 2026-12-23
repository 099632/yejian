/**
 * 请求前缀指纹：回答「缓存为什么没命中」「token 为什么变大」。
 *
 * 缓存按「前缀」命中：系统提示或更早的历史一旦变化，后面全部按未缓存计费。
 * 这里只保存**哈希与字符数**，不保存任何正文，诊断报告可以安全带上：
 * - 系统段逐个哈希 → 哪个段变了（例如每轮都在变的记忆笔记）；
 * - 历史逐条哈希 → 第几条开始断（折叠、编辑、附件变化都会让某条变）。
 */

export type PromptFingerprint = {
  at: number
  segments: number
  systemChars: number
  historyChars: number
  messages: number
  /** 系统段是否与上一次请求完全一致 */
  systemSame: boolean
  /** 变化的系统段 id（新增的带 + 前缀） */
  systemChanged: string[]
  /** 历史前缀：append=只追加（缓存可复用）、break=第 N 条开始断、same=完全一致（多半是重试） */
  history: 'append' | 'same' | 'break'
  /** history=break 时，从第几条（0 起）开始不一致；否则 -1 */
  historyBreakAt: number
  /** 是否有上一份指纹可比（首轮为 false） */
  comparable: boolean
  /** 参与 system 的段 id 顺序（不含正文，仅结构） */
  ids: string[]
  /** 各段字符数（不含正文，仅长度） */
  segmentChars: Record<string, number>
}

let previous: { system: Record<string, string>; history: string[] } | null = null
let last: PromptFingerprint | null = null

/** FNV-1a 32 位：足够区分前缀，不保留正文 */
const hash = (value: string): string => {
  let h = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    h ^= value.charCodeAt(index)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

type FingerprintSegment = { id: string; text: string }

/**
 * 每次真正发出聊天请求前调用一次。
 * segments 是最终参与 system 的段（含格式预设等）；messages 是最终请求消息（最后一条是本轮提问）。
 */
export const recordPromptFingerprint = (
  segments: ReadonlyArray<FingerprintSegment>,
  messages: ReadonlyArray<unknown>
): void => {
  const systemMap: Record<string, string> = {}
  let systemChars = 0
  for (const segment of segments) {
    systemMap[segment.id] = hash(segment.text)
    systemChars += segment.text.length
  }
  const messageHashes = messages.map((message) => hash(JSON.stringify(message)))
  const serialized = JSON.stringify(messages)
  const previousSystem = previous?.system
  const previousHistory = previous?.history
  const changed = previousSystem
    ? Object.keys(systemMap).filter((id) => previousSystem[id] !== systemMap[id])
    : []
  const added = previousSystem ? Object.keys(systemMap).filter((id) => !(id in previousSystem)) : []
  const removed = previousSystem ? Object.keys(previousSystem).filter((id) => !(id in systemMap)) : []
  let history: PromptFingerprint['history'] = 'append'
  let historyBreakAt = -1
  if (previousHistory) {
    const common = Math.min(previousHistory.length, messageHashes.length)
    for (let index = 0; index < common; index += 1) {
      if (previousHistory[index] !== messageHashes[index]) {
        historyBreakAt = index
        break
      }
    }
    if (historyBreakAt >= 0) {
      history = 'break'
    } else if (messageHashes.length === previousHistory.length) {
      history = 'same'
    }
  }
  last = {
    at: Date.now(),
    segments: segments.length,
    systemChars,
    historyChars: serialized.length,
    messages: messages.length,
    systemSame: Boolean(previousSystem) && changed.length === 0 && added.length === 0 && removed.length === 0,
    systemChanged: [...changed, ...added.map((id) => `+${id}`), ...removed.map((id) => `-${id}`)],
    history,
    historyBreakAt,
    comparable: Boolean(previous),
    ids: segments.map((segment) => segment.id),
    segmentChars: Object.fromEntries(
      segments.map((segment) => [segment.id, segment.text.length])
    ),
  }
  previous = { system: systemMap, history: messageHashes }
}

export const getPromptFingerprint = (): PromptFingerprint | null => last
