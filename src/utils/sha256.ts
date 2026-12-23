/** 浏览器/Node 22 都可用的 SHA-256；用于备份完整性校验，不处理超大数据流。 */
export const sha256Hex = async (data: Blob | string | Uint8Array): Promise<string> => {
  const bytes =
    typeof data === 'string'
      ? new TextEncoder().encode(data)
      : data instanceof Uint8Array
        ? data
        : new Uint8Array(await data.arrayBuffer())
  const digest = await crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
