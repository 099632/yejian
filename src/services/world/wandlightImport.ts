import type { WorldLoreEntry, WorldPack } from '../../core/world/types.js'

type WandlightEntry = Record<string, unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

const tagsOf = (entry: WandlightEntry): string[] => {
  const tags = new Set<string>()
  const effects = asObject(entry.effects)
  if (effects && Array.isArray(effects.addsTags)) {
    for (const tag of effects.addsTags) {
      if (typeof tag === 'string' && tag.trim()) {
        tags.add(tag.trim())
      }
    }
  }
  const scope = asObject(entry.scope)
  if (scope) {
    for (const key of ['topics', 'characters', 'locations', 'books']) {
      const values = scope[key]
      if (Array.isArray(values)) {
        for (const value of values) {
          if (typeof value === 'string' && value.trim()) {
            tags.add(value.trim())
          }
        }
      }
    }
  }
  const category = text(entry.category)
  if (category) {
    tags.add(category)
  }
  return [...tags].slice(0, 12)
}

/** Wandlight Lore JSON（MIT）→ 夜笺世界包的 lore 条目 */
export const wandlightLoreFromJson = (raw: unknown): WorldLoreEntry[] => {
  const entries = Array.isArray(raw)
    ? raw
    : (() => {
        const root = asObject(raw)
        return root && Array.isArray(root.entries) ? root.entries : []
      })()
  const result: WorldLoreEntry[] = []
  const seen = new Set<string>()
  for (const item of entries) {
    const entry = asObject(item)
    if (!entry) {
      continue
    }
    const content = asObject(entry.content)
    const body =
      text(content?.fact) || text(content?.injection) || text(entry.content) || text(entry.text)
    const title = text(entry.title) || text(entry.id)
    if (!body || !title) {
      continue
    }
    const key = `${title}|${body}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    result.push({
      id: `wandlight-${String(text(entry.id) || result.length + 1)
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .slice(0, 80)}`,
      title: title.slice(0, 80),
      content: body.slice(0, 4000),
      ...(tagsOf(entry).length > 0 ? { tags: tagsOf(entry) } : {}),
    })
    if (result.length >= 300) {
      break
    }
  }
  return result
}

/** 把 Wandlight 条目合并进世界包，并在 meta 里保留 MIT 出处 */
export const mergeWandlightLore = (
  pack: WorldPack,
  lore: WorldLoreEntry[],
  sourceUrl = 'https://github.com/MentallyQuill/Wandlight'
): WorldPack => {
  const existing = pack.lore ?? []
  const seen = new Set(existing.map((entry) => `${entry.title}|${entry.content}`))
  const added = lore.filter((entry) => !seen.has(`${entry.title}|${entry.content}`))
  const attribution = `Wandlight（MIT，${sourceUrl}）`
  const source = pack.meta?.source ? `${pack.meta.source}；${attribution}` : attribution
  return {
    ...pack,
    lore: [...existing, ...added].slice(0, 500),
    meta: {
      ...(pack.meta ?? {}),
      source,
      license: pack.meta?.license
        ? `${pack.meta.license}；Wandlight 数据 MIT`
        : 'Wandlight 数据 MIT；同人二创仅个人使用',
    },
  }
}
