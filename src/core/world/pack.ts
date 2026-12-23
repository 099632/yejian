import type {
  TimeSlot,
  WorldCastMember,
  WorldLoreEntry,
  WorldPack,
  WorldPackRules,
  WorldModules,
} from './types.js'

/**
 * 世界包校验（纯函数，不依赖服务端）。
 * 目前只校验骨架；cast/locations/hooks 的细结构等导入器接入时按 world.schema.json 展开。
 */

export type WorldPackValidation = {
  ok: boolean
  errors: string[]
  pack?: WorldPack
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const asString = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const parseModules = (raw: unknown): WorldModules | null => {
  if (!isObject(raw)) {
    return null
  }
  if (
    typeof raw.affinity !== 'boolean' ||
    typeof raw.schedule !== 'boolean' ||
    typeof raw.economy !== 'boolean'
  ) {
    return null
  }
  return {
    affinity: raw.affinity,
    schedule: raw.schedule,
    economy: raw.economy,
  }
}

const parseRules = (raw: unknown): WorldPackRules | null => {
  if (!isObject(raw)) {
    return null
  }
  const modules = parseModules(raw.modules)
  const timeUnit = raw.timeUnit === 'day' ? 'day' : raw.timeUnit === 'slot' ? 'slot' : ''
  if (!modules || !timeUnit) {
    return null
  }
  return {
    timeUnit,
    modules,
    ...(Array.isArray(raw.taboos)
      ? { taboos: raw.taboos.map(asString).filter(Boolean).slice(0, 50) }
      : {}),
    ...(asString(raw.opening) ? { opening: asString(raw.opening) } : {}),
  }
}

const TIME_SLOT_SET = new Set<TimeSlot>(['morning', 'afternoon', 'evening', 'night'])

/** 世界包 schema 里日程写作 slot/location；运行时用 at/locationId，这里统一成后一种 */
const normalizeSchedule = (raw: unknown): WorldCastMember['schedule'] => {
  if (!Array.isArray(raw)) {
    return undefined
  }
  const entries = raw
    .filter(isObject)
    .map((entry) => {
      const slot = entry.at ?? entry.slot
      const locationId = entry.locationId ?? entry.location
      if (typeof slot !== 'string' || !TIME_SLOT_SET.has(slot as TimeSlot)) {
        return null
      }
      if (typeof locationId !== 'string' || !locationId.trim()) {
        return null
      }
      const activity = typeof entry.activity === 'string' ? entry.activity.trim() : ''
      return {
        at: slot as TimeSlot,
        locationId: locationId.trim(),
        ...(activity ? { activity } : {}),
      }
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
  return entries.length > 0 ? entries : undefined
}

const normalizeCast = (raw: unknown[]): WorldCastMember[] =>
  raw.filter(isObject).map((member) => ({
    ...(member as unknown as WorldCastMember),
    schedule: normalizeSchedule(member.schedule),
  }))

const parseLore = (raw: unknown): WorldLoreEntry[] | undefined => {
  if (!Array.isArray(raw)) {
    return undefined
  }
  const entries = raw
    .filter(isObject)
    .map((entry) => {
      const id = asString(entry.id)
      const title = asString(entry.title)
      const content = asString(entry.content)
      if (!id || !title || !content) {
        return null
      }
      return {
        id,
        title,
        content: content.slice(0, 4000),
        ...(Array.isArray(entry.tags)
          ? { tags: entry.tags.map(asString).filter(Boolean).slice(0, 12) }
          : {}),
      }
    })
    .filter((entry): entry is WorldLoreEntry => entry !== null)
  return entries.length > 0 ? entries.slice(0, 400) : undefined
}

export const validateWorldPack = (raw: unknown): WorldPackValidation => {
  const errors: string[] = []
  if (!isObject(raw)) {
    return { ok: false, errors: ['不是对象'] }
  }
  if (raw.schemaVersion !== 1) {
    errors.push('schemaVersion 必须是 1')
  }
  const id = asString(raw.id)
  const title = asString(raw.title)
  if (!id) {
    errors.push('缺少 id')
  }
  if (!title) {
    errors.push('缺少 title')
  }
  const rules = parseRules(raw.rules)
  if (!rules) {
    errors.push('rules.timeUnit / rules.modules 不合法')
  }
  if (!Array.isArray(raw.cast)) {
    errors.push('cast 必须是数组')
  }
  if (!Array.isArray(raw.locations)) {
    errors.push('locations 必须是数组')
  }
  if (!Array.isArray(raw.hooks ?? [])) {
    errors.push('hooks 必须是数组')
  }
  if (!rules || errors.length > 0) {
    return { ok: false, errors }
  }
  const lore = parseLore(raw.lore)
  const pack: WorldPack = {
    schemaVersion: 1,
    id,
    title,
    ...(asString(raw.version) ? { version: asString(raw.version) } : {}),
    ...(asString(raw.genre) ? { genre: asString(raw.genre) } : {}),
    ...(asString(raw.tone) ? { tone: asString(raw.tone) } : {}),
    ...(asString(raw.description) ? { description: asString(raw.description) } : {}),
    ...(asString(raw.background) ? { background: asString(raw.background).slice(0, 20000) } : {}),
    ...(lore ? { lore } : {}),
    ...(asString(raw.author) ? { author: asString(raw.author) } : {}),
    rules,
    ...(Array.isArray(raw.playerRoles)
      ? {
          playerRoles: raw.playerRoles
            .filter(
              (role): role is 'protagonist' | 'observer' =>
                role === 'protagonist' || role === 'observer'
            )
            .slice(0, 2),
        }
      : {}),
    ...(raw.defaultRole === 'protagonist' || raw.defaultRole === 'observer'
      ? { defaultRole: raw.defaultRole }
      : {}),
    // 日程统一成运行时的 at/locationId；其他细结构仍按 schema 校验
    cast: normalizeCast(raw.cast as unknown[]),
    locations: (raw.locations as WorldPack['locations']) ?? [],
    ...(Array.isArray(raw.activities) ? { activities: raw.activities } : {}),
    ...(Array.isArray(raw.hooks) ? { hooks: raw.hooks } : {}),
    ...(isObject(raw.meta)
      ? {
          meta: {
            ...(Array.isArray(raw.meta.tags)
              ? { tags: raw.meta.tags.map(asString).filter(Boolean).slice(0, 20) }
              : {}),
            ...(asString(raw.meta.license) ? { license: asString(raw.meta.license) } : {}),
            ...(asString(raw.meta.source) ? { source: asString(raw.meta.source) } : {}),
            ...(asString(raw.meta.continuationOf)
              ? { continuationOf: asString(raw.meta.continuationOf) }
              : {}),
          },
        }
      : {}),
  }
  return { ok: true, errors: [], pack }
}

/** 世界包里的通用模组开关（好感/日程/经济），给设置页和导演用 */
export const packModules = (pack: WorldPack): WorldModules => pack.rules.modules
