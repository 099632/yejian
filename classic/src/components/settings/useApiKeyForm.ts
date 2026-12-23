/** 剪贴板里常带换行、零宽字符或“sk-…”前后说明文字；只取真正的 Key。 */
export const normalizeApiKey = (raw: string): string => {
  const text = raw
    .replace(/\u200b/g, '')
    .replace(/\u200c/g, '')
    .replace(/\u200d/g, '')
    .replace(/\ufeff/g, '')
    .trim()
  const prefixed = /sk-[A-Za-z0-9_-]{8,}/.exec(text)
  if (prefixed) {
    return prefixed[0]
  }
  // 第三方 Key 不一定以 sk- 开头；去掉所有空白，避免换行被当成 Key 的一部分。
  return text.replace(/\s+/g, '')
}
