import type { LoreEntry, LoreFilter } from './types.js'

/**
 * 设定条目筛选（纯函数）：世界包 / 长文设定条目多的时候，先靠关键词 + 分类 + 标签收窄。
 * 自动分类、相似度、AI 归类都放到后面，不在框架层做。
 */
export const filterLoreEntries = (entries: LoreEntry[], filter: LoreFilter = {}): LoreEntry[] => {
  const query = filter.query?.trim().toLowerCase() ?? ''
  const categories = new Set((filter.categories ?? []).map((item) => item.toLowerCase()))
  const tags = new Set((filter.tags ?? []).map((item) => item.toLowerCase()))
  const kinds = new Set(filter.kinds ?? [])
  const result = entries.filter((entry) => {
    if (filter.enabledOnly && !entry.enabled) {
      return false
    }
    if (kinds.size > 0 && !kinds.has(entry.kind)) {
      return false
    }
    if (categories.size > 0) {
      const category = entry.category?.toLowerCase() ?? ''
      if (!categories.has(category)) {
        return false
      }
    }
    if (tags.size > 0 && !entry.tags.some((tag) => tags.has(tag.toLowerCase()))) {
      return false
    }
    if (query) {
      const haystack = `${entry.title}\n${entry.content}\n${entry.tags.join(' ')}`.toLowerCase()
      if (!haystack.includes(query)) {
        return false
      }
    }
    return true
  })
  result.sort((a, b) => a.order - b.order || b.updatedAt - a.updatedAt)
  return filter.limit && filter.limit > 0 ? result.slice(0, filter.limit) : result
}

/** 按分类分组：给「用户塞了一堆设定」时的折叠列表用 */
export const groupLoreByCategory = (entries: LoreEntry[]): Map<string, LoreEntry[]> => {
  const groups = new Map<string, LoreEntry[]>()
  for (const entry of entries) {
    const key = entry.category?.trim() || '未分类'
    const list = groups.get(key)
    if (list) {
      list.push(entry)
    } else {
      groups.set(key, [entry])
    }
  }
  return groups
}
