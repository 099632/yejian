/**
 * DeepSeek 特殊 token / DSML 工具标记清洗。
 *
 * 服务端偶发把内部工具协议标记当普通正文下发；原样存进历史再回传，会让后续请求持续被拒。
 * 整段字符串用 stripSpecialTokens 兜底；流式切分场景用 filterStreamChunk 保留半截标记。
 */

/** 竖线分隔：1~3 个 | 或全角 ｜，中间允许空白 */
const SEP = '[|｜](?:[ \\t]*[|｜]){0,2}'

/** 完整 DSML 标签；行尾没收完 `>` 的残片也一并清掉 */
const DSML_TAG = new RegExp(
  `<[ \\t]*/?[ \\t]*${SEP}[ \\t]*DSML[ \\t]*${SEP}(?:[^<>\\n]*?>|[^<>\\n]*$)`,
  'gim'
)
/** 丢了 `<` 的 DSML 残片；要求带 `>`，避免误删讨论这个标记的正文 */
const DSML_RESIDUE = new RegExp(`${SEP}[ \\t]*DSML[ \\t]*${SEP}[^<>\\n]*?>`, 'gi')

/** 常见特殊 token：<|end_of_sentence|>、<|begin_of_sentence|>、<|tool▁calls▁begin|> 等 */
const SPECIAL_TOKEN = /<[|｜][\w\u2581]{1,64}[|｜]>/g

/** 整段文本兜底清洗：渲染前、写库前、回传前都用它 */
export const stripSpecialTokens = (text: string): string => {
  if (!text.includes('<') && !/dsml/i.test(text)) {
    return text
  }
  return text.replace(DSML_TAG, '').replace(DSML_RESIDUE, '').replace(SPECIAL_TOKEN, '')
}

const MAX_PENDING = 512

const isTokenTail = (tail: string): boolean => {
  if (tail === '<') {
    return true
  }
  const second = tail[1]
  if (second === '|' || second === '｜') {
    return /^<[|｜][\w\u2581|｜="'.:-]*$/.test(tail)
  }
  if (second === '/') {
    const third = tail[2]
    return third === '|' || third === '｜'
      ? /^<\/[ \t]*[|｜][\w\u2581|｜ \t="'.:-]*$/.test(tail)
      : false
  }
  return false
}

const findPendingStart = (raw: string): number => {
  const start = raw.lastIndexOf('<')
  if (start < 0 || raw.length - start > MAX_PENDING) {
    return -1
  }
  return isTokenTail(raw.slice(start)) ? start : -1
}

export type StreamFilterChunk = {
  text: string
  pending: string
}

/** 流式入口：把「上次留下的 pending + 新 delta」清洗成可显示文本和新 pending */
export const filterStreamChunk = (pending: string, delta: string): StreamFilterChunk => {
  const raw = pending + delta
  const start = findPendingStart(raw)
  if (start < 0) {
    return { text: stripSpecialTokens(raw), pending: '' }
  }
  return { text: stripSpecialTokens(raw.slice(0, start)), pending: raw.slice(start) }
}

/** 流结束：半截标记宁可丢掉，也不把残缺协议标记显示给用户 */
export const flushStreamPending = (pending: string): string => {
  if (pending === '') {
    return ''
  }
  if (/^<\/?[|｜]/.test(pending)) {
    return ''
  }
  return stripSpecialTokens(pending)
}
