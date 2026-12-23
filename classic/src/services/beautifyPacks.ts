import {
  FONT_STYLE_IDS,
  SKIN_IDS,
  getClassicAppearance,
  setClassicAppearance,
  type FontStyle,
  type SkinId,
} from './classicAppearance.js'

export const BEAUTIFY_PACK_SCHEMA = 'yejian.beautify/1'
const STORAGE_KEY = 'yejian:beautify-packs'

export type BeautifyPack = {
  id: string
  name: string
  createdAt: number
  appearance: {
    skin: SkinId
    fontStyle: FontStyle
    glass: boolean
    rounded: boolean
  }
}

export type ParsedPack =
  | { ok: true; pack: Omit<BeautifyPack, 'id' | 'createdAt'> }
  | { ok: false; error: 'invalid-json' | 'invalid-schema' | 'invalid-name' | 'invalid-appearance' }

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const normalize = (rows: unknown): BeautifyPack[] => {
  if (!Array.isArray(rows)) {
    return []
  }
  return rows.flatMap((row) => {
    if (!isObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string') {
      return []
    }
    const appearance = isObject(row.appearance) ? row.appearance : {}
    const skin = appearance.skin
    const fontStyle = appearance.fontStyle
    if (!SKIN_IDS.includes(skin as SkinId) || !FONT_STYLE_IDS.includes(fontStyle as FontStyle)) {
      return []
    }
    return [
      {
        id: row.id,
        name: row.name.slice(0, 80),
        createdAt: typeof row.createdAt === 'number' ? row.createdAt : Date.now(),
        appearance: {
          skin: skin as SkinId,
          fontStyle: fontStyle as FontStyle,
          glass: appearance.glass === true,
          rounded: appearance.rounded === true,
        },
      },
    ]
  })
}

const load = (): BeautifyPack[] => {
  try {
    return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return []
  }
}

const persist = (packs: BeautifyPack[]) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(packs))
  } catch {
    // 存储不可用时仍允许本次使用。
  }
}

export const listBeautifyPacks = (): BeautifyPack[] => load()

export const saveBeautifyPack = (pack: Omit<BeautifyPack, 'id' | 'createdAt'>): BeautifyPack => {
  const packs = load()
  const saved: BeautifyPack = {
    ...pack,
    id: `pack-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
    createdAt: Date.now(),
  }
  persist([saved, ...packs])
  return saved
}

export const removeBeautifyPack = (id: string): BeautifyPack[] => {
  const packs = load().filter((pack) => pack.id !== id)
  persist(packs)
  return packs
}

export const applyBeautifyPack = (pack: Pick<BeautifyPack, 'appearance'>) => {
  setClassicAppearance(pack.appearance)
}

/** 导出当前外观为美化包 JSON；不含任何对话数据或 Key。 */
export const currentBeautifyPackJson = (name: string): string => {
  const extra = getClassicAppearance()
  const pack = {
    schema: BEAUTIFY_PACK_SCHEMA,
    name: name.trim().slice(0, 80) || '我的美化',
    appearance: {
      skin: extra.skin,
      fontStyle: extra.fontStyle,
      glass: extra.glass,
      rounded: extra.rounded,
    },
  }
  return JSON.stringify(pack, null, 2)
}

/** 解析导入的美化包：只认白名单 ID，不接受任意 CSS/JS。 */
export const parseBeautifyPack = (text: string): ParsedPack => {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'invalid-json' }
  }
  if (!isObject(raw) || raw.schema !== BEAUTIFY_PACK_SCHEMA) {
    return { ok: false, error: 'invalid-schema' }
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  if (!name || name.length > 80) {
    return { ok: false, error: 'invalid-name' }
  }
  const appearance = isObject(raw.appearance) ? raw.appearance : null
  const skin = appearance?.skin
  const fontStyle = appearance?.fontStyle
  if (!appearance || !SKIN_IDS.includes(skin as SkinId) || !FONT_STYLE_IDS.includes(fontStyle as FontStyle)) {
    return { ok: false, error: 'invalid-appearance' }
  }
  return {
    ok: true,
    pack: {
      name,
      appearance: {
        skin: skin as SkinId,
        fontStyle: fontStyle as FontStyle,
        glass: appearance.glass === true,
        rounded: appearance.rounded === true,
      },
    },
  }
}
