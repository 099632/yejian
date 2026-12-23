import type { StoryScope } from '../modes/types.js'

/**
 * 世界包（WorldPack）：文游的静态输入。
 * 与 docs/worlds/world.schema.json 对齐；cast/locations 等复杂条目先留占位，
 * 等文游运行时接入时再按 schema 展开。
 */
export type WorldModuleId = 'affinity' | 'schedule' | 'economy'

/** 通用模组 = 能力开关（好感 / 日程 / 经济），不是一大段文本设定 */
export type WorldModules = Record<WorldModuleId, boolean>

/** 世界包里的 NPC；persona 结构按 world.schema.json 的 castMember */
export type WorldCastMember = {
  id: string
  name: string
  /** 是否在这个世界启用；导入的角色卡可单独关掉 */
  enabled?: boolean
  role: 'companion' | 'resident' | 'npc' | 'antagonist'
  persona: {
    public: string
    private?: string
    speech: string
    boundaries?: string[]
  }
  home?: string
  schedule?: Array<{ at: TimeSlot; locationId: string; activity?: string }>
  relations?: Record<string, number>
  knowledge?: string[]
  portrait?: string
}

export type WorldLocation = {
  id: string
  name: string
  description?: string
}

export type WorldHookTrigger = {
  minWeek?: number
  maxWeek?: number
  week?: number
  slot?: TimeSlot
  location?: string
  /** flag 名；存在且为真才触发 */
  flag?: string
  affinity?: { castId: string; gte: number }
  /** 0–1，掷骰 */
  chance?: number
}

export type WorldHookEffect = {
  op: 'add' | 'set' | 'flag' | 'unflag'
  key: string
  value?: string | number | boolean
}

export type WorldHookNarrative = {
  brief: string
  staticText?: string
  llmBrief?: string
}

export type WorldHook = {
  id: string
  title: string
  trigger: WorldHookTrigger
  participants?: string[]
  once?: boolean
  effects: WorldHookEffect[]
  narrative: WorldHookNarrative
  quickActions?: { id: string; label: string }[]
  visibility?: 'public' | 'private' | 'secret'
}

export type WorldPackRules = {
  timeUnit: 'slot' | 'day'
  modules: WorldModules
  taboos?: string[]
  opening?: string
}

export type WorldPackMeta = {
  tags?: string[]
  license?: string
  source?: string
  /** 上一学年的世界包 id；用于「从上一学年继承」 */
  continuationOf?: string
}

/** 可检索的世界设定条目：背景知识按关键词进 prompt，不需要全量塞进去 */
export type WorldLoreEntry = {
  id: string
  title: string
  content: string
  tags?: string[]
}

export type WorldActivity = {
  id: string
  title: string
  location?: string
  duration?: 'slot' | 'day'
  participants?: { min?: number; max?: number }
  effects?: WorldHookEffect[]
  narrative?: { brief?: string; staticText?: string; llmBrief?: string }
}

export type WorldPack = {
  schemaVersion: 1
  id: string
  title: string
  version?: string
  genre?: string
  tone?: string
  description?: string
  /** 大段世界观正文：只在 prompt 里截取一部分，避免撑爆上下文 */
  background?: string
  /** 结构化设定：按关键词检索后进 prompt */
  lore?: WorldLoreEntry[]
  author?: string
  rules: WorldPackRules
  playerRoles?: ('protagonist' | 'observer')[]
  defaultRole?: 'protagonist' | 'observer'
  cast: WorldCastMember[]
  locations: WorldLocation[]
  activities?: WorldActivity[]
  hooks?: WorldHook[]
  meta?: WorldPackMeta
}

/**
 * 这一局的叙事重心：
 * - life：生活优先。课程、吃饭、朋友、闲逛就是内容；主线不自动推进，只在玩家主动靠近时出现。
 * - balanced：生活为主、主线为辅。主线节点最多跟着玩家走到的地方触发，不整年自动跑。
 * - mainline：主线优先。按时间/flag 自动推进主线（旧行为）。
 */
export type WorldStoryFocus = 'life' | 'balanced' | 'mainline'

/** 这一局自己的输出设置：存在存档上，跟着这本书走，不写全局默认 */
export type WorldSaveSettings = {
  outputStyle?: 'narrative' | 'system' | 'hybrid'
  length?: 'short' | 'medium' | 'long'
  /** 每拍是否自动推进时间；false = 由玩家用「推进」按钮控制 */
  autoAdvance?: boolean
  /** 叙事重心；未设置时用全局默认（life） */
  storyFocus?: WorldStoryFocus
}

/** 世界存档：一局文游的运行时状态 */
export type WorldSave = {
  id: string
  packId: string
  title: string
  scope: StoryScope
  state: WorldState
  settings?: WorldSaveSettings
  createdAt: number
  updatedAt: number
}

/**
 * 设定条目（世界设定 / 长文设定共用）。
 * 用户可能一次塞几百上千条，先只保留分类/标签/启用位，筛选 UI 后面再做。
 */
export type LoreKind = 'world' | 'longform' | 'module' | 'note'

export type LoreEntry = {
  id: string
  kind: LoreKind
  title: string
  content: string
  /** 先不写死：自动分类后面再补，这里先留自由字符串 */
  category?: string
  tags: string[]
  source?: string
  enabled: boolean
  order: number
  updatedAt: number
}

export type LoreFilter = {
  query?: string
  kinds?: LoreKind[]
  categories?: string[]
  tags?: string[]
  enabledOnly?: boolean
  limit?: number
}

/** 一天内的时段；文游按 slot 推进时间 */
export type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'night'

export const TIME_SLOTS: TimeSlot[] = ['morning', 'afternoon', 'evening', 'night']

export type WorldLogEntry = {
  turn: number
  day: number
  slot: TimeSlot
  locationId: string
  kind: 'player' | 'npc' | 'system'
  text: string
}

/**
 * 一局文游的运行时状态（真相）。
 * 导演用代码改这里；LLM 只读它来叙述，不写它。
 */
/** 每拍结束时的状态快照：只存标量 + 日志长度，用来回档/开 IF 线 */
export type WorldCheckpoint = {
  turn: number
  day: number
  slot: TimeSlot
  locationId: string
  present: string[]
  affinity: Record<string, number>
  relations: Record<string, number>
  flags: Record<string, string | number | boolean>
  logLength: number
  historyLength: number
}

export type WorldState = {
  version: 1
  scope: StoryScope
  packId: string
  /** 玩家身份：主角 / 旁观者；缺省按 protagonist 兼容旧存档 */
  role?: 'protagonist' | 'observer'
  turn: number
  day: number
  slot: TimeSlot
  locationId: string
  /** 当前在场的 NPC id */
  present: string[]
  /** 好感度（开关关闭时不使用） */
  affinity: Record<string, number>
  /** 有向关系：`a|b` → 数值 */
  relations: Record<string, number>
  flags: Record<string, string | number | boolean>
  log: WorldLogEntry[]
  /** 离屏发生的事（LOD 产出，只留摘要） */
  offscreenLog: string[]
  /** 世界级滚动摘要 */
  digest: string
  /** 玩家输入历史（给叙述者和调试用，不直接全进上下文） */
  history: Array<{ turn: number; input: string }>
  /** 最近一次钩子给出的快捷行动建议；只做 UI，不参与判定 */
  quickActions?: { id: string; label: string }[]
  /** 每拍状态快照（最多保留最近若干拍），给回档和 IF 线用 */
  checkpoints?: WorldCheckpoint[]
}
