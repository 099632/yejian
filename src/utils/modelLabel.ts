/** 模型简称：列表里显示“Flash · DeepSeek 官方”这种紧凑格式 */
export const shortModelName = (model: string): string => {
  const id = model.trim()
  const known: Record<string, string> = {
    'deepseek-flash': 'Flash',
    'deepseek-v4-pro': 'V4 Pro',
    'deepseek-chat': 'Chat',
    'deepseek-reasoner': 'Reasoner',
  }
  const mapped = known[id]
  if (mapped) {
    return mapped
  }
  const tail = id.includes('/') ? id.slice(id.lastIndexOf('/') + 1) : id
  const trimmed = tail.replace(/^deepseek-/i, '')
  return trimmed.length > 18 ? trimmed.slice(0, 18) + '…' : trimmed
}
