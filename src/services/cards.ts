import { inflateSync, unzipSync } from 'fflate'
import { buildCard, parseCard, type CardLoreEntry, type ParsedCard } from './cardFormat.js'
import { extractDocxText, splitSettingText } from './settingDocs.js'
import { parseCardDocxText, type CardDocxFields } from './cardDocx.js'

/** 角色卡自带的世界书条目（酒馆 V2/V3 character_book）；类型定义在 cardFormat.ts */
export type { CardLoreEntry }

export const PROFILE_FIELDS = [
  'appearance',
  'personality',
  'background',
  'family',
  'relationships',
  'speech',
  'habits',
  'values',
  'strengths',
  'flaws',
  'goals',
] as const
export type ProfileField = (typeof PROFILE_FIELDS)[number]
export const PROFILE_LABELS: [ProfileField, string][] = [
  ['appearance', '外貌'],
  ['personality', '性格'],
  ['background', '背景'],
  ['family', '家庭'],
  ['relationships', '人物关系'],
  ['speech', '说话风格'],
  ['habits', '习惯与癖好'],
  ['values', '爱情观 / 价值观'],
  ['strengths', '优点'],
  ['flaws', '缺点'],
  ['goals', '目标 / 恐惧'],
]
export type CharacterProfile = {
  enabled: boolean
  enabledFields: ProfileField[]
  fields: Partial<Record<ProfileField, string>>
}
export const emptyProfile = (): CharacterProfile => ({
  enabled: false,
  enabledFields: [],
  fields: {},
})

/** 本地角色卡：只存本机，格式向酒馆 PNG/JSON 卡靠拢 */
export type CharacterCard = {
  id: string
  name: string
  description: string
  personality: string
  /** 说话风格：语气、口头禅、句子长短 */
  style: string
  /** 行为准则：该做什么、不该做什么 */
  rules: string
  /** 互动模式：亲密程度、动作与心理描写的尺度 */
  behavior: string
  scenario: string
  firstMessage: string
  exampleDialogue: string
  systemPrompt: string
  postHistory: string
  avatar: string | null
  /** 详细档案：大设定集经 AI 整理后的核心字段 */
  profile?: CharacterProfile
  /** 导入时从 character_book 读取；角色会话会额外参与世界书扫描 */
  characterBook: CardLoreEntry[]
  createdAt: number
  /** 卡库置顶（只影响列表顺序） */
  pinned?: boolean
  /** 备选开场白（酒馆 alternate_greetings），可在会话里切换 */
  alternateGreetings?: string[]
  /** 作者备注：只展示，不进上下文（酒馆 creator_notes） */
  creatorNotes?: string
  tags?: string[]
  creator?: string
  characterVersion?: string
  /** 酒馆 V3 昵称：存在时 {{char}} 替换成它 */
  nickname?: string
  groupOnlyGreetings?: string[]
  /** 未识别的标准字段 / 根字段，导出时原样写回，保证「导入→导出」不丢数据 */
  extraData?: Record<string, unknown>
  extraRoot?: Record<string, unknown>
  /** data.extensions 里除 yejian 之外的扩展原样保留 */
  extensions?: Record<string, unknown>
  /** 这张卡推荐的插件开关；导入后由用户确认写入，新会话继承 */
  pluginBindings?: Record<string, boolean>
  /** 卡自带的正则脚本（酒馆 regex_scripts）；只在正则插件开启时生效 */
  regexScripts?: import('./plugins/cardRegex.js').CardRegexRule[]
}

const KEY = 'yejian:cards'
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)

/** 老数据 / 旧备份里缺字段时补齐，保证 UI 不用到处判空 */
export const normalizeCard = (card: CharacterCard): CharacterCard => ({
  ...card,
  pinned: card.pinned === true,
  style: card.style ?? '',
  rules: card.rules ?? '',
  behavior: card.behavior ?? '',
  characterBook: Array.isArray(card.characterBook) ? card.characterBook : [],
  profile: card.profile?.enabled ? card.profile : undefined,
  alternateGreetings: Array.isArray(card.alternateGreetings)
    ? card.alternateGreetings.filter((item) => typeof item === 'string')
    : [],
  groupOnlyGreetings: Array.isArray(card.groupOnlyGreetings)
    ? card.groupOnlyGreetings.filter((item) => typeof item === 'string')
    : [],
  tags: Array.isArray(card.tags) ? card.tags.filter((item) => typeof item === 'string') : [],
})

export const loadCards = (): CharacterCard[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(raw)
      ? (raw as CharacterCard[])
          .filter((card) => card && typeof card === 'object')
          .map(normalizeCard)
      : []
  } catch {
    return []
  }
}

export const saveCards = (cards: CharacterCard[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(cards))
  } catch {
    // 写不进去（多为 localStorage 满）：卡片还在内存里，但刷新就没了 —— 必须让用户知道
    window.dispatchEvent(new CustomEvent('yejian:storage-full'))
  }
}

const decodeBase64 = (value: string) => {
  const binary = atob(value.replace(/\s+/g, ''))
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * chunk 里的卡数据 → 对象。
 * 酒馆标准是 base64(UTF-8 JSON)；也兼容少数工具直接把 JSON 写进 chunk 的做法。
 */
const decodeCardPayload = (raw: string): unknown => {
  const value = raw.replace(/^\uFEFF/, '').trim()
  if (value.startsWith('{') || value.startsWith('[')) {
    return JSON.parse(value)
  }
  const text = new TextDecoder().decode(decodeBase64(value)).replace(/^\uFEFF/, '')
  return JSON.parse(text)
}

/** 读 PNG 的 tEXt / iTXt，返回关键字（小写）到文本的映射；支持压缩的 iTXt */
const readPngText = async (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  if (signature.some((value, index) => bytes[index] !== value)) {
    throw new Error('不是 PNG 文件')
  }
  const found = new Map<string, string>()
  let offset = 8
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = new TextDecoder().decode(bytes.slice(offset + 4, offset + 8))
    const start = offset + 8
    const end = start + length
    if (end > bytes.length) {
      break
    }
    const data = bytes.slice(start, end)
    if (type === 'tEXt') {
      const nul = data.indexOf(0)
      if (nul > 0) {
        const keyword = new TextDecoder('latin1').decode(data.slice(0, nul)).toLowerCase()
        found.set(keyword, new TextDecoder('latin1').decode(data.slice(nul + 1)))
      }
    } else if (type === 'zTXt') {
      // zTXt: keyword \0 compressionMethod(1B) + zlib 压缩的 Latin-1 文本
      const nul = data.indexOf(0)
      if (nul > 0) {
        const keyword = new TextDecoder('latin1').decode(data.slice(0, nul)).toLowerCase()
        try {
          const text = new TextDecoder('latin1').decode(inflateSync(data.slice(nul + 2)))
          found.set(keyword, text)
        } catch {
          // 压缩块坏了就当没这个块
        }
      }
    } else if (type === 'iTXt') {
      const nul = data.indexOf(0)
      if (nul > 0) {
        const keyword = new TextDecoder('latin1').decode(data.slice(0, nul)).toLowerCase()
        // iTXt: keyword \0 compressionFlag compressionMethod languageTag \0 translatedKeyword \0 text
        const compressed = data[nul + 1] === 1
        let cursor = nul + 3
        const langEnd = data.indexOf(0, cursor)
        if (langEnd > 0) {
          cursor = langEnd + 1
          const translatedEnd = data.indexOf(0, cursor)
          if (translatedEnd > 0) {
            let payload = data.slice(translatedEnd + 1)
            if (compressed) {
              try {
                payload = inflateSync(payload)
              } catch {
                payload = new Uint8Array()
              }
            }
            found.set(keyword, new TextDecoder().decode(payload))
          }
        }
      }
    } else if (type === 'IEND') {
      break
    }
    offset = end + 4
  }
  return found
}

const isPng = (bytes: Uint8Array) =>
  bytes.length > 8 &&
  [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)

const isJpeg = (bytes: Uint8Array) => bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8

/** ZIP 头：PK\x03\x04 / PK\x05\x06 / PK\x07\x08 */
const isZip = (bytes: Uint8Array) => bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b

/** CHARX（RisuAI 的 zip 卡）：根目录 card.json + assets；头像优先取 icon */
const readCharx = async (buffer: ArrayBuffer) => {
  const files = unzipSync(new Uint8Array(buffer))
  const cardPath =
    Object.keys(files).find((path) => /^card\.json$/i.test(path)) ??
    Object.keys(files).find((path) => /(^|\/)card\.json$/i.test(path))
  if (!cardPath) {
    throw new Error('CHARX 里没有 card.json')
  }
  const json: unknown = JSON.parse(new TextDecoder().decode(files[cardPath]))
  const assets =
    isRecord(json) && isRecord(json.data) && Array.isArray(json.data.assets) ? json.data.assets : []
  const icon = assets.find(
    (asset): asset is Record<string, unknown> =>
      isRecord(asset) && typeof asset.uri === 'string' && asset.type === 'icon'
  )
  let avatar: string | null = null
  const uri = icon && typeof icon.uri === 'string' ? icon.uri : ''
  const assetPath = uri.startsWith('embeded://') ? uri.slice('embeded://'.length) : ''
  const bytes = assetPath ? files[assetPath] : undefined
  if (bytes) {
    const ext = assetPath.split('.').pop()?.toLowerCase()
    const mime =
      ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
    avatar = await toAvatar(new Blob([bytes], { type: mime }))
  }
  return { json, avatar }
}


/** 极简 YAML 子集：够读酒馆 YAML 人物卡的扁平/一层嵌套字段，不引入额外依赖。 */
const parseYamlCard = (source: string): unknown => {
  type Line = { indent: number; text: string }
  const lines: Line[] = []
  for (const raw of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) {
      continue
    }
    lines.push({ indent: raw.length - raw.trimStart().length, text: raw.trim() })
  }

  const findColon = (value: string) => {
    let quote: string | null = null
    for (let i = 0; i < value.length; i += 1) {
      const char = value[i]
      if (quote) {
        if (char === quote && value[i - 1] !== '\\') {
          quote = null
        }
      } else if (char === '"' || char === "'") {
        quote = char
      } else if (char === ':' && (i === value.length - 1 || value[i + 1] === ' ')) {
        return i
      }
    }
    return -1
  }

  const parseScalar = (value: string): unknown => {
    const text = value.trim()
    if (!text) {
      return ''
    }
    if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
      return text.slice(1, -1)
    }
    if (text === 'true') { return true }
    if (text === 'false') { return false }
    if (text === 'null' || text === '~') { return null }
    if (/^-?\d+(?:\.\d+)?$/.test(text)) { return Number(text) }
    if (text.startsWith('[') && text.endsWith(']')) {
      return text
        .slice(1, -1)
        .split(',')
        .map((item) => parseScalar(item))
        .filter((item) => item !== '')
    }
    return text
  }

  const parseBlock = (start: number, indent: number): { value: unknown; next: number } => {
    if (lines[start]?.text.startsWith('- ')) {
      const list: unknown[] = []
      let i = start
      while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith('- ')) {
        const rest = lines[i].text.slice(2).trim()
        if (!rest) {
          const nested = parseBlock(i + 1, lines[i + 1]?.indent ?? indent + 2)
          list.push(nested.value)
          i = nested.next
        } else if (findColon(rest) > 0) {
          const map: Record<string, unknown> = {}
          const colon = findColon(rest)
          const key = rest.slice(0, colon).trim()
          const value = rest.slice(colon + 1).trim()
          map[key] = value ? parseScalar(value) : ''
          i += 1
          while (i < lines.length && lines[i].indent > indent) {
            const line = lines[i]
            const subColon = findColon(line.text)
            if (subColon < 0) { break }
            const subKey = line.text.slice(0, subColon).trim()
            const subValue = line.text.slice(subColon + 1).trim()
            map[subKey] = subValue ? parseScalar(subValue) : ''
            i += 1
          }
          list.push(map)
        } else {
          list.push(parseScalar(rest))
          i += 1
        }
      }
      return { value: list, next: i }
    }

    const map: Record<string, unknown> = {}
    let i = start
    while (i < lines.length && lines[i].indent === indent && !lines[i].text.startsWith('- ')) {
      const line = lines[i]
      const colon = findColon(line.text)
      if (colon < 0) {
        i += 1
        continue
      }
      const key = line.text.slice(0, colon).trim()
      const rest = line.text.slice(colon + 1).trim()
      if (!rest) {
        const nextLine = lines[i + 1]
        if (nextLine && nextLine.indent > indent) {
          const nested = parseBlock(i + 1, nextLine.indent)
          map[key] = nested.value
          i = nested.next
        } else {
          map[key] = ''
          i += 1
        }
      } else if (rest === '|' || rest === '|-' || rest === '>' || rest === '>-') {
        const block: string[] = []
        i += 1
        while (i < lines.length && lines[i].indent > indent) {
          block.push(lines[i].text)
          i += 1
        }
        map[key] = block.join(rest.startsWith('>') ? ' ' : '\n')
      } else {
        map[key] = parseScalar(rest)
        i += 1
      }
    }
    return { value: map, next: i }
  }

  const first = lines[0]
  return first ? parseBlock(0, first.indent).value : {}
}

/** BYAF（Backyard AI 的 zip 卡）：manifest.json + 角色/场景 JSON + 图片资源 */
const readByaf = async (buffer: ArrayBuffer) => {
  const files = unzipSync(new Uint8Array(buffer))
  const find = (path: string) => {
    if (files[path]) {
      return files[path]
    }
    const key = Object.keys(files).find(
      (item) => item.replace(/^\/+/, '') === path.replace(/^\/+/, '')
    )
    return key ? files[key] : undefined
  }
  const manifestRaw = find('manifest.json')
  if (!manifestRaw) {
    throw new Error('BYAF 里没有 manifest.json')
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestRaw)) as Record<string, unknown>
  const characterPath = Array.isArray(manifest.characters) ? manifest.characters[0] : null
  const scenarioPath = Array.isArray(manifest.scenarios) ? manifest.scenarios[0] : null
  if (typeof characterPath !== 'string') {
    throw new Error('BYAF 缺少角色文件')
  }
  const characterRaw = find(characterPath)
  if (!characterRaw) {
    throw new Error('BYAF 角色文件不存在')
  }
  const character = JSON.parse(new TextDecoder().decode(characterRaw)) as Record<string, unknown>
  const scenarioRaw = typeof scenarioPath === 'string' ? find(scenarioPath) : undefined
  const scenario = scenarioRaw
    ? (JSON.parse(new TextDecoder().decode(scenarioRaw)) as Record<string, unknown>)
    : {}
  const firstMessages = Array.isArray(scenario.firstMessages) ? scenario.firstMessages : []
  const first = firstMessages[0]
  const firstText = isRecord(first) && typeof first.text === 'string' ? first.text : ''
  const data: Record<string, unknown> = {
    name:
      typeof character.name === 'string' && character.name.trim()
        ? character.name
        : typeof character.displayName === 'string'
          ? character.displayName
          : '',
    description: typeof character.persona === 'string' ? character.persona : '',
    personality: '',
    scenario: typeof scenario.narrative === 'string' ? scenario.narrative : '',
    first_mes: firstText,
    mes_example: '',
    creator_notes: typeof manifest.author === 'object' && isRecord(manifest.author) && typeof manifest.author.name === 'string' ? manifest.author.name : '',
    system_prompt: typeof scenario.formattingInstructions === 'string' ? scenario.formattingInstructions : '',
    post_history_instructions: '',
    alternate_greetings: firstMessages
      .slice(1)
      .flatMap((item) => (isRecord(item) && typeof item.text === 'string' ? [item.text] : [])),
    tags: character.isNSFW === true ? ['nsfw'] : [],
    creator: isRecord(manifest.author) && typeof manifest.author.name === 'string' ? manifest.author.name : '',
    character_version: '',
    extensions: {},
  }
  let avatar: string | null = null
  const images = Array.isArray(character.images) ? character.images : []
  const firstImage = images[0]
  const imagePath = isRecord(firstImage) && typeof firstImage.path === 'string' ? firstImage.path : ''
  const imageBytes = imagePath ? find(imagePath) : undefined
  if (imageBytes) {
    const ext = imagePath.split('.').pop()?.toLowerCase()
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
    avatar = await toAvatar(new Blob([imageBytes], { type: mime }))
  }
  return { json: { spec: 'chara_card_v2', spec_version: '2.0', data }, avatar }
}


/** 从任意文本里找 JSON 卡：直接 JSON / base64 JSON / 前后带说明文字都试一遍 */
const jsonFromMetadataText = (text: string): unknown | null => {
  const value = text.split('\u0000').join('').trim()
  if (!value) {
    return null
  }
  const candidates = [value]
  const start = value.indexOf('{')
  const end = value.lastIndexOf('}')
  if (start >= 0 && end > start) {
    candidates.push(value.slice(start, end + 1))
  }
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate)
      if (isRecord(parsed) && ('name' in parsed || 'data' in parsed || 'spec' in parsed)) {
        return parsed
      }
    } catch {
      // 继续试下面的 base64
    }
    const base64 = candidate.replace(/\s+/g, '')
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(base64) && base64.length > 16) {
      try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(decodeBase64(base64)))
        if (isRecord(parsed)) {
          return parsed
        }
      } catch {
        // 不是 base64 卡
      }
    }
  }
  return null
}

/** 读取 JPEG 的 EXIF / XMP / COM 元数据。JPG 卡通常把 JSON 放在 UserComment 或 XMP 里。 */
const readJpegCard = async (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer)
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error('不是 JPG 文件')
  }
  const texts: string[] = []
  let offset = 2
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1
      continue
    }
    const marker = bytes[offset + 1]
    if (marker === 0xd8 || marker === 0xd9) {
      offset += 2
      continue
    }
    if (marker === 0xda) {
      break
    }
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (length < 2 || offset + 2 + length > bytes.length) {
      break
    }
    const data = bytes.slice(offset + 4, offset + 2 + length)
    if (marker === 0xfe) {
      texts.push(new TextDecoder().decode(data))
    } else if (marker === 0xe1) {
      const prefix = new TextDecoder().decode(data.slice(0, 6))
      if (prefix.startsWith('Exif')) {
        // Exif\0\0 + TIFF；扫 TIFF 中的 ASCII/UNDEFINED 值，UserComment 也在这里
        const tiff = data.slice(6)
        if (tiff.length > 8) {
          const little = tiff[0] === 0x49 && tiff[1] === 0x49
          const u16 = (at: number) => (little ? tiff[at] | (tiff[at + 1] << 8) : (tiff[at] << 8) | tiff[at + 1])
          const u32 = (at: number) =>
            little
              ? tiff[at] | (tiff[at + 1] << 8) | (tiff[at + 2] << 16) | (tiff[at + 3] << 24)
              : (tiff[at] << 24) | (tiff[at + 1] << 16) | (tiff[at + 2] << 8) | tiff[at + 3]
          const ifd = u32(4)
          if (ifd > 0 && ifd + 2 < tiff.length) {
            const count = u16(ifd)
            for (let i = 0; i < count; i += 1) {
              const entry = ifd + 2 + i * 12
              if (entry + 12 > tiff.length) { break }
              const tag = u16(entry)
              const type = u16(entry + 2)
              const items = u32(entry + 4)
              const valueOffset = entry + 8
              const size = type === 3 ? 2 : type === 4 ? 4 : items
              const absolute = size <= 4 ? valueOffset : u32(valueOffset)
              const length = type === 3 ? items * 2 : type === 4 ? items * 4 : items
              if ((tag === 0x010e || tag === 0x9286) && absolute > 0 && absolute + length <= tiff.length) {
                const payload = tiff.slice(absolute, absolute + length)
                let decoded = new TextDecoder('utf-8').decode(payload).split('\u0000').join('')
                // EXIF UserComment 前 8 字节是字符集标记
                if (tag === 0x9286 && decoded.startsWith('UNICODE')) {
                  decoded = new TextDecoder('utf-16be').decode(payload.slice(8))
                } else if (tag === 0x9286 && decoded.startsWith('ASCII')) {
                  decoded = decoded.slice(8)
                }
                texts.push(decoded)
              }
            }
          }
        }
      } else {
        texts.push(new TextDecoder().decode(data))
      }
    } else if (marker === 0xe2) {
      // APP2 里偶尔有 ICC/XMP 以外的文本，保留尝试
      texts.push(new TextDecoder().decode(data))
    }
    offset += 2 + length
  }
  for (const text of texts) {
    const json = jsonFromMetadataText(text)
    if (json) {
      return { json, avatar: await toAvatar(new Blob([bytes], { type: 'image/jpeg' })) }
    }
  }
  throw new Error('JPG 里没有可读的角色卡数据（EXIF / XMP / 注释）；请让作者导出 PNG/JSON 卡')
}

export const readAvatarFile = (file: File): Promise<string | null> => toAvatar(file)

const toAvatar = (file: Blob): Promise<string | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 256
        canvas.height = 256
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        const side = Math.min(image.width, image.height)
        ctx.drawImage(
          image,
          (image.width - side) / 2,
          (image.height - side) / 2,
          side,
          side,
          0,
          0,
          256,
          256
        )
        resolve(canvas.toDataURL('image/png'))
      } catch {
        resolve(null)
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    image.src = url
  })

/** extensions.yejian.profile → 本地详细档案 */
const readProfile = (yejian: Record<string, unknown>): CharacterProfile | undefined => {
  const profile = yejian.profile
  if (!isRecord(profile)) {
    return undefined
  }
  const raw = profile
  const fields: Partial<Record<ProfileField, string>> = {}
  for (const key of PROFILE_FIELDS) {
    const value = isRecord(raw.fields) ? raw.fields[key] : raw[key]
    if (typeof value === 'string' && value.trim()) {
      fields[key] = value.trim()
    }
  }
  const enabledFields = Array.isArray(raw.enabledFields)
    ? raw.enabledFields.filter((key): key is ProfileField =>
        PROFILE_FIELDS.includes(key as ProfileField)
      )
    : PROFILE_FIELDS.filter((key) => Boolean(fields[key]))
  return { enabled: raw.enabled === true, enabledFields, fields }
}

/** data.extensions.yejian 里夜笺自己的字段（其他应用的扩展在 extensions 里原样保留） */
const readYeJianExtension = (parsed: ParsedCard) => {
  const yejian = isRecord(parsed.extensions.yejian) ? parsed.extensions.yejian : {}
  return {
    style: typeof yejian.style === 'string' ? yejian.style : '',
    rules: typeof yejian.rules === 'string' ? yejian.rules : '',
    behavior: typeof yejian.behavior === 'string' ? yejian.behavior : '',
    profile: readProfile(yejian),
  }
}

/**
 * 任意卡 JSON（V1 / V2 / V3，PNG 里解出来的对象）→ 本地角色卡。
 * 未识别的标准字段进 extraData / extraRoot / extensions，导出时原样写回，
 * 保证「从社区摸来的卡 → 夜笺 → 再导出」不会丢别人卡里的东西。
 */
const fromJson = (json: unknown): CharacterCard => {
  const parsed = parseCard(json)
  const ext = readYeJianExtension(parsed)
  const foreignExtensions = { ...parsed.extensions }
  // 夜笺专有字段单独读走，不再当作未知扩展重复导出
  Reflect.deleteProperty(foreignExtensions, 'yejian')
  const extraData: Record<string, unknown> = { ...parsed.extra }
  // 旧版夜笺把 style / rules / behavior 写在 data 顶层；读走后不再当作未知字段重复导出
  for (const key of ['style', 'rules', 'behavior']) {
    Reflect.deleteProperty(extraData, key)
  }
  const legacy = (key: string) =>
    typeof parsed.extra[key] === 'string' ? (parsed.extra[key] as string) : ''
  return {
    id: uid(),
    name: parsed.name,
    description: parsed.description,
    personality: parsed.personality,
    style: ext.style || legacy('style'),
    rules: ext.rules || legacy('rules'),
    behavior: ext.behavior || legacy('behavior'),
    scenario: parsed.scenario,
    firstMessage: parsed.firstMessage,
    exampleDialogue: parsed.exampleDialogue,
    systemPrompt: parsed.systemPrompt,
    postHistory: parsed.postHistory,
    alternateGreetings: parsed.alternateGreetings,
    groupOnlyGreetings: parsed.groupOnlyGreetings,
    creatorNotes: parsed.creatorNotes,
    tags: parsed.tags,
    creator: parsed.creator,
    characterVersion: parsed.characterVersion,
    nickname: parsed.nickname,
    extensions: foreignExtensions,
    extraData,
    extraRoot: parsed.extraRoot,
    characterBook: parsed.characterBook,
    profile: ext.profile,
    avatar: null,
    createdAt: Date.now(),
  }
}

const fromDocument = (name: string, text: string): CharacterCard => {
  const displayName = name.replace(/\.[^.]+$/, '')
  const chunks = splitSettingText(text, displayName)
  return {
    ...emptyCard(),
    id: uid(),
    name: displayName,
    description: text.slice(0, 1800).trim(),
    systemPrompt: '请优先依据角色设定书保持角色与世界观一致。',
    characterBook: chunks.map((chunk, index) => ({
      name: chunk.title || `设定 ${index + 1}`,
      keys: chunk.keys,
      secondaryKeys: [],
      content: chunk.content,
      enabled: true,
      constant: false,
      order: index + 1,
      priority: 50,
    })),
    createdAt: Date.now(),
  }
}

/** Word 模板里的角色字段直接落成一张卡；没填的字段沿用空卡默认值 */
const fromDocxFields = (fileName: string, fields: CardDocxFields): CharacterCard => {
  const fallbackName = fileName.replace(/\.[^.]+$/, '').trim()
  const filled = Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined && value !== '')
  )
  return {
    ...emptyCard(),
    ...filled,
    id: uid(),
    name: (fields.name ?? '').trim() || fallbackName || '未命名角色',
    createdAt: Date.now(),
  }
}

/** 支持酒馆 PNG（chara/ccv3）和裸 JSON 卡 */
/**
 * 导入任意卡文件。按文件头判断真实类型，不只看扩展名：
 * - PNG（v1/v2/v3 卡）→ 读 tEXt/iTXt 的 ccv3 / chara
 * - zip（CHARX）→ card.json + assets
 * - JSON（v1 扁平 / v2 / v3）
 * - DOCX → 先按「标签：内容」读角色卡模板，没有标签再按标题拆设定
 * - TXT / MD → 按标题拆成「角色设定书」
 */
export const parseCardFile = async (file: File): Promise<CharacterCard> => {
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  const lower = file.name.toLowerCase()
  let card: CharacterCard | null = null
  let avatar: string | null = null
  if (isJpeg(bytes) || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    const result = await readJpegCard(buffer)
    card = fromJson(result.json)
    avatar = result.avatar
  } else if (isPng(bytes) || lower.endsWith('.png')) {
    const texts = await readPngText(buffer)
    const raw = texts.get('ccv3') ?? texts.get('chara')
    if (!raw) {
      throw new Error('PNG 里没有角色卡数据（chara / ccv3）')
    }
    card = fromJson(decodeCardPayload(raw))
    avatar = await toAvatar(file)
  } else if (lower.endsWith('.docx')) {
    const text = extractDocxText(buffer)
    // 先按「标签：内容」读 Word 角色卡模板；没有标签就退回旧的按标题拆条目
    const parsed = parseCardDocxText(text, file.name.replace(/\.[^.]+$/, ''))
    card = parsed.matched ? fromDocxFields(file.name, parsed.fields) : fromDocument(file.name, text)
  } else if (lower.endsWith('.byaf')) {
    const result = await readByaf(buffer)
    card = fromJson(result.json)
    avatar = result.avatar
  } else if (isZip(bytes) || lower.endsWith('.charx')) {
    const result = lower.endsWith('.byaf')
      ? await readByaf(buffer)
      : await readCharx(buffer).catch(async (error) => {
          // 有些 BYAF 卡不写扩展名，但 zip 里有 manifest.json
          if (lower.endsWith('.zip')) {
            return readByaf(buffer)
          }
          throw error
        })
    card = fromJson(result.json)
    avatar = result.avatar
  } else if (lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    card = fromJson(parseYamlCard(new TextDecoder().decode(buffer).replace(/^\uFEFF/, '')))
  } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.markdown')) {
    card = fromDocument(file.name, new TextDecoder().decode(buffer).replace(/^\uFEFF/, ''))
  } else if (lower.endsWith('.json')) {
    const text = new TextDecoder().decode(buffer).replace(/^\uFEFF/, '')
    card = fromJson(JSON.parse(text))
  } else if (lower.endsWith('.gpg')) {
    throw new Error('GPG 是加密文件，不是人物卡格式；请让作者导出 PNG / JSON / YAML / CHARX 卡')
  } else {
    throw new Error('只支持 PNG / JPG / CHARX / BYAF / YAML / JSON / DOCX / TXT / MD')
  }
  return { ...card, avatar: avatar ?? card.avatar }
}

/** 直接解析粘贴的 JSON 卡（酒馆 V2/V3 或裸字段） */
export const parseCardJson = (text: string): CharacterCard =>
  fromJson(JSON.parse(text.replace(/^\uFEFF/, '')))

export const emptyCard = (): CharacterCard => ({
  id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
  name: '',
  description: '',
  personality: '',
  style: '',
  rules: '',
  behavior: '',
  scenario: '',
  firstMessage: '',
  exampleDialogue: '',
  systemPrompt: '',
  postHistory: '',
  alternateGreetings: [],
  groupOnlyGreetings: [],
  creatorNotes: '',
  tags: [],
  creator: '',
  characterVersion: '',
  characterBook: [],
  profile: emptyProfile(),
  avatar: null,
  createdAt: Date.now(),
})

const replacePlaceholders = (text: string, char: string, user: string) =>
  text
    .replaceAll('{{char}}', char)
    .replaceAll('{{Char}}', char)
    .replaceAll('{{CHAR}}', char)
    .replaceAll('{{user}}', user)
    .replaceAll('{{User}}', user)
    .replaceAll('{{USER}}', user)

/**
 * 角色扮演的硬约束：限制模型把角色对话写成分析、总结、计划或 AI 味散文。
 * 参考 SillyTavern 的 Main Prompt / anti-slop 思路，但只保留对手机端最有效的几条。
 */
export const buildCardPrompt = (
  card: CharacterCard,
  userName: string,
  storyteller = false
): string => {
  const user = userName.trim() || '我'
  const char = card.name.trim() || '角色'
  const lines = [
    storyteller
      ? `你现在是「${char}」——这段故事的叙述者/导演，不是故事里的角色。读者扮演的是「${user}」，你负责描写世界、剧情和所有 NPC。`
      : `你现在正在扮演「${char}」，对话的另一方是「${user}」。`,
  ]
  const fields: [string, string][] = [
    ['系统设定', card.systemPrompt],
    ['角色设定', card.description],
    ['性格', card.personality],
    ['说话风格', card.style],
    ['行为准则', card.rules],
    ['互动模式', card.behavior],
    ['场景', card.scenario],
    ['对话示例', card.exampleDialogue],
  ]
  for (const [title, raw] of fields) {
    const value = replacePlaceholders(raw, char, user).trim()
    if (value) {
      lines.push(`【${title}】\n${value}`)
    }
  }
  if (card.profile?.enabled) {
    for (const [key, label] of PROFILE_LABELS) {
      if (!card.profile.enabledFields.includes(key)) {
        continue
      }
      const value = replacePlaceholders(card.profile.fields[key] ?? '', char, user).trim()
      if (value) {
        lines.push(`【详细档案 · ${label}】\n${value}`)
      }
    }
  }
  lines.push(storyteller ? '请保持叙述者视角，不要出戏。' : '请不要出戏。')
  const first = replacePlaceholders(card.firstMessage, char, user).trim()
  if (first) {
    lines.push(`【开场白】对话已经从你的一句话开始：「${first}」`)
  }
  return lines.join('\n\n')
}

/** 角色卡的最后指令：放在 prompt 末尾，比中段更有效 */
export const buildCardPostHistory = (card: CharacterCard, userName: string): string => {
  const user = userName.trim() || '我'
  const char = card.name.trim() || '角色'
  return replacePlaceholders(card.postHistory, char, user).trim()
}

/** 本地角色卡 → 酒馆标准字段；夜笺专有字段统一放 extensions.yejian，不占用标准字段 */
const toWriteCard = (card: CharacterCard) => ({
  name: card.name,
  description: card.description,
  personality: card.personality,
  scenario: card.scenario,
  firstMessage: card.firstMessage,
  exampleDialogue: card.exampleDialogue,
  systemPrompt: card.systemPrompt,
  postHistory: card.postHistory,
  creatorNotes: card.creatorNotes ?? '',
  alternateGreetings: card.alternateGreetings ?? [],
  groupOnlyGreetings: card.groupOnlyGreetings ?? [],
  nickname: card.nickname ?? '',
  tags: card.tags ?? [],
  creator: card.creator ?? '',
  characterVersion: card.characterVersion ?? '',
  characterBook: card.characterBook,
  extensions: {
    ...(card.extensions ?? {}),
    yejian: {
      style: card.style,
      rules: card.rules,
      behavior: card.behavior,
      ...(card.profile ? { profile: card.profile } : {}),
    },
  },
  extra: card.extraData ?? {},
  extraRoot: card.extraRoot ?? {},
})

/** 导出成酒馆 V2 卡（兼容面最广） */
export const cardToJson = (card: CharacterCard) => buildCard(toWriteCard(card), 'v2')

/** 导出成酒馆 V3 卡（V2 超集；带 nickname / group_only_greetings） */
export const cardToJsonV3 = (card: CharacterCard) => buildCard(toWriteCard(card), 'v3')
