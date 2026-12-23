/**
 * 酒馆角色卡 V1 / V2 / V3 的纯函数读写层。
 *
 * 这一层只认标准字段（spec / data / character_book），不依赖 React、DOM 或 localStorage，
 * 也不认识夜笺自己的 style / rules / behavior / profile —— 那些放在 extensions.yejian 里，
 * 由 cards.ts 负责映射。
 *
 * 设计原则（对应用户「在外面写完再导进来」的诉求）：
 * - 规范要求「编辑器不得丢弃不认识的字段」，所以解析时把未识别字段收进 extra / extraRoot，
 *   导出时原样写回；只覆盖用户真正编辑过的标准字段。
 * - 导出时同一份数据可以写成 V2 或 V3；V3 = V2 超集。
 * - 模板（template）由本文件的序列化函数生成，保证「APP 能读的」和「发给用户的模板」是同一套。
 */

/** 卡规范版本；V1 = 没有 spec 的扁平 JSON（TavernAI 时代） */
export type CardSpec = 'v1' | 'v2' | 'v3'

/** character_book 里的一个条目（酒馆 V2/V3 规范字段 + 未识别字段透传） */
export type CardLoreEntry = {
  name: string
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  constant: boolean
  order: number
  priority: number
  /** 规范里本层不解释的字段（id / position / extensions / selective…），导出时原样写回 */
  extra?: Record<string, unknown>
}

/** 解析后的标准字段；spec / specVersion 只用于「这张卡原来是什么版本」 */
export type ParsedCard = {
  spec: CardSpec
  specVersion: string
  name: string
  description: string
  personality: string
  scenario: string
  firstMessage: string
  exampleDialogue: string
  systemPrompt: string
  postHistory: string
  creatorNotes: string
  alternateGreetings: string[]
  groupOnlyGreetings: string[]
  nickname: string
  tags: string[]
  creator: string
  characterVersion: string
  characterBook: CardLoreEntry[]
  /** data.extensions 原样保留（含别的应用的扩展） */
  extensions: Record<string, unknown>
  /** data 里本层没识别的字段，导出时原样写回 */
  extra: Record<string, unknown>
  /** V2/V3 根对象上除 spec / spec_version / data 之外的字段 */
  extraRoot: Record<string, unknown>
}

/** V2 / V3 的 data 里所有已知字段名；其余进 extra */
const KNOWN_DATA_KEYS = new Set([
  'name',
  'description',
  'personality',
  'scenario',
  'first_mes',
  'mes_example',
  'creator_notes',
  'system_prompt',
  'post_history_instructions',
  'alternate_greetings',
  'group_only_greetings',
  'character_book',
  'tags',
  'creator',
  'character_version',
  'extensions',
  'nickname',
  // V1 / 手写卡常见的驼峰别名，读走后不再当未知字段重复导出
  'firstMessage',
  'example_dialogue',
  'systemPrompt',
  'postHistoryInstructions',
  'creatorcomment',
])

/** V3 独有的 data 字段：写成 V2 时要摘掉，避免旧工具误读 */
const V3_ONLY_DATA_KEYS = new Set([
  'group_only_greetings',
  'nickname',
  'assets',
  'creator_notes_multilingual',
  'source',
  'creation_date',
  'modification_date',
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** 有些导出器会把多行文本写成字符串数组，这里一并兼容 */
const textList = (value: unknown): string[] => {
  if (typeof value === 'string') {
    return value.trim() ? [value] : []
  }
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter((item): item is string => typeof item === 'string')
}

const stringArray = (value: unknown): string[] =>
  textList(value)
    .map((item) => item.trim())
    .filter(Boolean)

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

export const normalizeKeys = (value: unknown): string[] =>
  stringArray(value).filter((key, index, all) => all.indexOf(key) === index)

/** 判断一张卡是 V1 / V2 / V3；只看 spec，不猜字段 */
export const detectSpec = (
  root: Record<string, unknown>
): { spec: CardSpec; specVersion: string; data: Record<string, unknown> } => {
  const specValue = text(root.spec)
  const version = text(root.spec_version)
  const data = isRecord(root.data) ? root.data : null
  if (specValue === 'chara_card_v2' && data) {
    return { spec: 'v2', specVersion: version || '2.0', data }
  }
  if (specValue === 'chara_card_v3' && data) {
    return { spec: 'v3', specVersion: version || '3.0', data }
  }
  // 没有 spec 但有 data：常见于手写的卡；按 V2 处理
  if (data) {
    return { spec: 'v2', specVersion: version, data }
  }
  // 扁平字段 = V1
  return { spec: 'v1', specVersion: version, data: root }
}

const readBookEntries = (raw: unknown): CardLoreEntry[] => {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.entries)
      ? raw.entries
      : []
  return list.flatMap((item): CardLoreEntry[] => {
    if (!isRecord(item)) {
      return []
    }
    const keys = normalizeKeys(item.keys ?? item.key)
    const secondaryKeys = normalizeKeys(item.secondary_keys ?? item.secondaryKeys)
    const content = text(item.content)
    if (!content.trim()) {
      return []
    }
    const name = text(item.comment) || text(item.name) || text(item.title)
    const extra: Record<string, unknown> = { ...item }
    for (const key of [
      'keys',
      'key',
      'secondary_keys',
      'secondaryKeys',
      'content',
      'comment',
      'name',
      'title',
      'enabled',
      'disable',
      'constant',
      'insertion_order',
      'order',
      'priority',
    ]) {
      Reflect.deleteProperty(extra, key)
    }
    return [
      {
        name: name.trim() || keys[0] || '未命名条目',
        keys,
        secondaryKeys,
        content,
        enabled: item.enabled !== false && item.disable !== true,
        constant: item.constant === true,
        order: numberOr(item.insertion_order, numberOr(item.order, 100)),
        priority: numberOr(item.priority, 50),
        extra,
      },
    ]
  })
}

/** 把任意角色卡 JSON（V1/V2/V3、PNG 里解出来的对象）解析成标准字段 */
export const parseCard = (json: unknown): ParsedCard => {
  if (!isRecord(json)) {
    throw new Error('角色卡不是 JSON 对象')
  }
  const { spec, specVersion, data } = detectSpec(json)
  const name = text(data.name).trim()
  if (!name) {
    throw new Error('角色卡缺少 name 字段')
  }
  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data)) {
    if (!KNOWN_DATA_KEYS.has(key)) {
      extra[key] = value
    }
  }
  const extraRoot: Record<string, unknown> = { ...json }
  if (spec !== 'v1') {
    delete extraRoot.spec
    delete extraRoot.spec_version
    delete extraRoot.data
  } else {
    // V1 扁平卡：根的字段已经全部映射到 data，不再重复透传
    for (const key of KNOWN_DATA_KEYS) {
      Reflect.deleteProperty(extraRoot, key)
    }
  }
  return {
    spec,
    specVersion,
    name,
    description: text(data.description),
    personality: text(data.personality),
    scenario: text(data.scenario),
    firstMessage: text(data.first_mes) || text(data.firstMessage),
    exampleDialogue: text(data.mes_example) || text(data.example_dialogue),
    systemPrompt: text(data.system_prompt) || text(data.systemPrompt),
    postHistory: text(data.post_history_instructions) || text(data.postHistoryInstructions),
    creatorNotes: text(data.creator_notes) || text(data.creatorcomment),
    alternateGreetings: stringArray(data.alternate_greetings),
    groupOnlyGreetings: stringArray(data.group_only_greetings),
    nickname: text(data.nickname),
    tags: stringArray(data.tags),
    creator: text(data.creator),
    characterVersion: text(data.character_version),
    characterBook: readBookEntries(data.character_book),
    extensions: isRecord(data.extensions) ? data.extensions : {},
    extra,
    extraRoot,
  }
}

export type CardWriteEntry = {
  name: string
  keys: string[]
  secondaryKeys: string[]
  content: string
  enabled: boolean
  constant: boolean
  order: number
  priority: number
  extra?: Record<string, unknown>
}

/** 导出的数据模型：标准字段 + 透传字段；夜笺的 style/rules 放进 extensions.yejian */
export type CardWrite = {
  name: string
  description: string
  personality: string
  scenario: string
  firstMessage: string
  exampleDialogue: string
  systemPrompt: string
  postHistory: string
  creatorNotes?: string
  alternateGreetings?: string[]
  groupOnlyGreetings?: string[]
  nickname?: string
  tags?: string[]
  creator?: string
  characterVersion?: string
  characterBook?: CardWriteEntry[]
  extensions?: Record<string, unknown>
  extra?: Record<string, unknown>
  extraRoot?: Record<string, unknown>
}

const writeBookEntries = (entries: CardWriteEntry[] | undefined): unknown[] =>
  (entries ?? []).map((entry) => ({
    ...(entry.extra ?? {}),
    keys: entry.keys,
    secondary_keys: entry.secondaryKeys,
    content: entry.content,
    enabled: entry.enabled,
    constant: entry.constant,
    insertion_order: entry.order,
    priority: entry.priority,
    comment: entry.name,
    extensions: isRecord(entry.extra?.extensions) ? entry.extra.extensions : {},
  }))

/**
 * 序列化成 V2 或 V3 卡。
 * 顺序约定：先放透传字段，再放受控字段（用户编辑过的值赢）。
 */
export const buildCard = (card: CardWrite, spec: 'v2' | 'v3' = 'v2'): Record<string, unknown> => {
  const data: Record<string, unknown> = { ...(card.extra ?? {}) }
  if (spec === 'v2') {
    for (const key of V3_ONLY_DATA_KEYS) {
      Reflect.deleteProperty(data, key)
    }
  }
  data.name = card.name
  data.description = card.description
  data.personality = card.personality
  data.scenario = card.scenario
  data.first_mes = card.firstMessage
  data.mes_example = card.exampleDialogue
  data.system_prompt = card.systemPrompt
  data.post_history_instructions = card.postHistory
  data.creator_notes = card.creatorNotes ?? ''
  data.alternate_greetings = card.alternateGreetings ?? []
  data.tags = card.tags ?? []
  data.creator = card.creator ?? ''
  data.character_version = card.characterVersion ?? ''
  data.extensions = card.extensions ?? {}
  if (spec === 'v3') {
    data.group_only_greetings = card.groupOnlyGreetings ?? []
    if (card.nickname) {
      data.nickname = card.nickname
    }
  }
  const entries = card.characterBook ?? []
  // 没有条目就不写 character_book：酒馆会把空书显示成一本空世界书
  if (entries.length > 0) {
    data.character_book = {
      entries: writeBookEntries(entries),
    }
  } else {
    delete data.character_book
  }
  return {
    ...(card.extraRoot ?? {}),
    spec: spec === 'v3' ? 'chara_card_v3' : 'chara_card_v2',
    spec_version: spec === 'v3' ? '3.0' : '2.0',
    data,
  }
}

/** 版本提示文案：导入成功时告诉用户「这是什么卡」，避免导错格式没感知 */
export const describeCardSpec = (card: ParsedCard): string => {
  if (card.spec === 'v1') {
    return 'V1 旧版卡'
  }
  const version = card.specVersion || (card.spec === 'v2' ? '2.0' : '3.0')
  return `${card.spec.toUpperCase()} · ${version}`
}

/**
 * 生成给用户下载的空白模板（V3）。
 * 说明文字放在字段值里，因为 JSON 不支持注释；字段本身与 parseCard 一一对应，
 * 用户填完直接导入即可，不会出现「模板和 APP 不认」的情况。
 */
export const cardTemplateV3 = (): Record<string, unknown> =>
  buildCard(
    {
      name: '示例角色名',
      description:
        '角色设定正文（对应酒馆 description）。写外貌、身份、经历、与用户的关系；这里的内容每轮都会进上下文，控制在 500–1500 字。',
      personality: '性格关键词或短句，例如：外冷内热、嘴硬、对熟人话多。',
      scenario: '初始场景，例如：雨夜的旧书店，你是店主。',
      firstMessage:
        '开场白（对应 first_mes）。角色说的第一句话，可用 {{char}} 指代角色、{{user}} 指代用户。',
      exampleDialogue:
        '示例对话（对应 mes_example）。用 <START> 分隔每组示例；只放 1–2 组，太多会挤占上下文。',
      systemPrompt:
        '系统提示（对应 system_prompt）。留空表示使用酒馆/夜笺自己的默认提示；不要在这里重复角色设定。',
      postHistory:
        '最后指令（对应 post_history_instructions）。放在对话末尾的强约束，例如：保持第一人称、不复述设定。',
      creatorNotes:
        '作者备注（对应 creator_notes）。只给人看、不进上下文；导出到酒馆时显示在卡片信息里。',
      alternateGreetings: ['备选开场白 1（对应 alternate_greetings，可在聊天里切换）'],
      groupOnlyGreetings: [],
      tags: ['标签1', '标签2'],
      creator: '你的名字',
      characterVersion: '1.0',
      characterBook: [
        {
          name: '条目标题（对应 character_book.entries[].comment）',
          keys: ['关键词1', '关键词2'],
          secondaryKeys: [],
          content: '这条只在这个角色自己的世界观里生效；命中关键词才注入。',
          enabled: true,
          constant: false,
          order: 100,
          priority: 50,
        },
      ],
      extensions: {
        yejian: {
          style: '夜笺专有：说话风格（只在本 APP 生效，导出到酒馆时原样保留在 extensions.yejian）',
          rules: '夜笺专有：行为准则',
          behavior: '夜笺专有：互动模式 / 尺度',
        },
      },
      extra: {},
      extraRoot: {},
    },
    'v3'
  )
