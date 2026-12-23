import { create } from 'zustand'
import type { ModeId } from '../core/modes/types.js'
import type { WorldStoryFocus } from '../core/world/types.js'
export type { ModeId }
import type { TtsVoice } from './api/speech.js'
import type { ChatModel } from './api/types.js'
import type { HistoryImportMode } from './chat/history/importMerge.js'
import { normalizeLocation, type UserLocation } from './location.js'
import { DEFAULT_PERSONA_ID } from './personas.js'
import { inferPresetId } from './api/providerPresets.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

export type BubbleBorder = 'none' | 'solid' | 'dashed'

/** 对方（AI）气泡描边：比「我的气泡」少一个虚线选项 */
export type AssistantBubbleBorder = 'none' | 'solid'

export type NarrationStyle = 'concise' | 'balanced' | 'cinematic'
export type InnerThoughts = 'low' | 'normal' | 'high'

export type RoleplayMode = 'roleplay' | 'storyteller'

export type WorldOutputStyle = 'narrative' | 'system' | 'hybrid'
export type WorldLength = 'short' | 'medium' | 'long'
export type WorldSettings = {
  outputStyle: WorldOutputStyle
  length: WorldLength
  /** 叙事重心：生活优先（默认）/ 平衡 / 主线优先 */
  storyFocus: WorldStoryFocus
}

export type WriteSettings = {
  defaultTargetChars: number
}

export type Roleplay = {
  activeCardId: string | null
  activePersonaId: string | null
  personaName: string
  personaText: string
  memoryNote: string
  narration: NarrationStyle
  innerThoughts: InnerThoughts
  /** 角色扮演：AI 只演一个角色；故事叙述：AI 当旁白/导演，控制世界和所有 NPC */
  mode: RoleplayMode
  /**
   * 不使用角色卡时的默认行为：
   * - memory：记忆续演（按过往记忆与对话保持人设）
   * - plain：纯聊天（通用助手）
   */
  noCardMode: NoCardMode
}

export type NoCardMode = 'memory' | 'plain'

const DEFAULT_ROLEPLAY: Roleplay = {
  activeCardId: null,
  noCardMode: 'memory',
  activePersonaId: null,
  personaName: '',
  personaText: '',
  memoryNote: '',
  narration: 'balanced',
  innerThoughts: 'normal',
  mode: 'roleplay',
}
export type ChatBackground = 'default' | 'custom'
export type ThinkingEffort = 'low' | 'high' | 'max'
export type SafetyLevel = 'none' | 'low' | 'high'
export type ApiProvider = 'deepseek' | 'siliconflow' | 'openrouter' | 'custom'

/** API 站点卡片：每张卡 = 地址/路径/Key/已选模型 */
/** 站点协议：Anthropic Messages（官方/部分中转）或 OpenAI chat/completions（多数第三方） */
/** 站点协议；auto = 发送前探测（只探不改配置） */
export type ApiProtocol = 'anthropic' | 'openai'
export type ApiProtocolChoice = ApiProtocol | 'auto'

export type ApiCard = {
  id: string
  name: string
  origin: string
  path: string
  provider: ApiProvider
  /** 缺省视为 anthropic，兼容旧数据 */
  protocol?: ApiProtocolChoice
  apiKey: string
  enabled: boolean
  /** 用户勾选“我的模型” */
  models: string[]
  /** 供应商目录 preset id；null 表示自定义 */
  presetId?: string | null
  /** 最近一次拉取到的全量模型 */
  availableModels?: string[]
  modelsAt?: number
}
export const DEFAULT_API_PATH = '/anthropic/v1'

/** 外观设置：只影响本机显示，不进入请求上下文 */
export type SkinId = 'original' | 'border' | 'nord' | 'twilight' | 'github' | 'forest'

/** 头像来源：跟随角色卡/人设卡，或用自定义图 */
export type AvatarSource = 'sync' | 'custom'

export type Appearance = {
  /** 配色皮肤；只改颜色 tokens，不改布局 */
  skin: SkinId
  accentColor: string
  showAvatars: boolean
  /** 我的头像：跟随当前人设卡，或用自定义图 */
  userAvatarSource: AvatarSource
  /** 对方头像：跟随每条消息的角色卡，或用自定义图 */
  assistantAvatarSource: AvatarSource
  /** 自定义头像 data URL；来源为 sync 时也保留，方便切回 */
  userAvatar: string | null
  assistantAvatar: string | null
  chatBackground: ChatBackground
  chatBackgroundImage: string | null
  /** 0–60，背景遮罩百分比 */
  chatBackgroundDim: number
  bubbleRadius: number
  bubbleBorder: BubbleBorder
  bubbleBorderColor: string
  messageFontSize: number
  /** 消息字间距，px */
  messageLetterSpacing: number
  /** 消息行高倍数 */
  messageLineHeight: number
  /** 相邻消息的垂直间距，px */
  messageGap: number
  /** 消息气泡左右内边距，px */
  messagePaddingX: number
  /** 聊天页内容最大宽度，px（大屏生效，小屏仍按视口收缩） */
  messageMaxWidth: number
  /** 设置页辨识度：无/细边框/强调边框/彩色花纹 */
  uiEmphasis: 'original' | 'soft' | 'strong' | 'pattern'
  /** 设置一级标签旁显示小月亮；默认关闭 */
  navMoon: boolean
  /** 在助手回复底部显示 token/缓存/费用明细；默认关闭 */
  showMessageUsage: boolean
  /** 在助手回复底部单独显示字数；默认关闭（以前和用量明细绑在一起、且默认开，等于常驻） */
  showMessageChars: boolean
  /** 在每条消息下方显示发送时间；默认开启 */
  showMessageTime: boolean
  /** 消息页悬浮球：开启后可拖动、点开快速导出当前对话/备份；默认关闭 */
  floatingBall: boolean
  /** 悬浮球几秒不动是否贴边收起（关掉就一直完整显示） */
  floatingBallTuck: boolean
  /** 悬浮球图案 */
  floatingBallIcon: 'logo' | 'char' | 'dot'
  /** 点击悬浮球的行为：单击显示 / 双击显示 / 只拖拽不显示 */
  floatingBallAction: 'single' | 'double' | 'none'
  /** 悬浮球动效：完整 / 轻微 / 关闭 */
  floatingBallMotion: 'full' | 'subtle' | 'off'
  /** 侧栏置顶对话超过 3 条时是否折叠（默认开）；关闭则全部展开 */
  pinCollapse: boolean
  /** 对方（AI）消息是否包气泡；关闭时保持原有的纯文本排版 */
  assistantBubble: boolean
  /** 对方气泡圆角，px */
  assistantBubbleRadius: number
  /** 对方气泡描边 */
  assistantBubbleBorder: AssistantBubbleBorder
  assistantBubbleBorderColor: string
  /** 对方气泡背景色；空字符串表示跟随主题（浅色底） */
  assistantBubbleBackground: string
}

const DEFAULT_APPEARANCE: Appearance = {
  skin: 'original',
  accentColor: '#4d6bfe',
  showAvatars: true,
  userAvatarSource: 'sync',
  assistantAvatarSource: 'sync',
  userAvatar: null,
  assistantAvatar: null,
  chatBackground: 'default',
  chatBackgroundImage: null,
  chatBackgroundDim: 0,
  bubbleRadius: 22,
  bubbleBorder: 'none',
  bubbleBorderColor: '#d0d5dd',
  messageFontSize: 16,
  messageLetterSpacing: 0,
  messageLineHeight: 1.5,
  messageGap: 0,
  messagePaddingX: 16,
  messageMaxWidth: 840,
  uiEmphasis: 'original',
  navMoon: false,
  showMessageUsage: true,
  showMessageChars: false,
  showMessageTime: false,
  floatingBall: false,
  floatingBallTuck: true,
  floatingBallIcon: 'logo',
  floatingBallAction: 'single',
  floatingBallMotion: 'full',
  pinCollapse: true,
  // 对方气泡独立于「我的气泡」：默认关闭，旧用户升级后排版不变
  assistantBubble: false,
  assistantBubbleRadius: 18,
  assistantBubbleBorder: 'none',
  assistantBubbleBorderColor: '#d0d5dd',
  assistantBubbleBackground: '',
}

export const DEFAULT_ACCENT = DEFAULT_APPEARANCE.accentColor

/** 本机设置，存 localStorage：API Key、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
export type HistoryImageMode = 'latest' | 'recent' | 'all'

/**
 * 提示词框架：
 * - new：当前版本（契约合并 + 编译器去重，1.1.x 起）
 * - legacy：0.21.68 经典规则段（style / output-rules / no-ooc / length-min 独立成段）
 *
 * 两套只切换「输出规则与篇幅策略」，数据段（卡/人设/世界书/名册/记忆）和
 * 段落位置修复（PHI 归位）都保留，所以切到 legacy 不会丢 1.5.x 的功能修复。
 */
export type PromptFramework = 'new' | 'legacy'

type Settings = {
  apiKey: string | null
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  model: ChatModel
  /** 记忆整理/分析等后台任务使用的模型；follow 表示跟随当前对话模型 */
  utilityModel: 'follow' | ChatModel
  /** 用户保存的自定义模型 ID 列表；选择只影响之后的消息 */
  customModels: string[]
  thinking: boolean
  thinkingEffort: ThinkingEffort
  safety: SafetyLevel
  /** 第三方 API 提供商 */
  apiProvider: ApiProvider
  /** 留空使用官方地址；第三方填基础地址 */
  apiOrigin: string
  /** Messages/Files 的路径前缀，例如 /anthropic/v1 或 /v1 */
  apiPath: string
  /** 多站点卡片（默认一张） */
  apiCards: ApiCard[]
  activeCardId: string
  /** 在聊天顶部显示世界书入口 */
  worldbookChip: boolean
  /** 角色卡列表 ⋯ 菜单是否显示「导出」选项；默认关闭，避免菜单太长 */
  cardExport: boolean
  /** 世界书自动注入总开关 */
  worldbookEnabled: boolean
  /** 新对话默认绑定的世界书；null 表示还没选（新会话不注入），选了之后像角色卡/人设一样记住 */
  newChatWorldbookBookIds: string[] | null
  search: boolean
  /** 长上下文联网：先小范围检索，再把摘要交给完整上下文回答；默认关闭 */
  twoStepSearch: boolean
  /** 是否把当前具体时刻（HH:mm）附在最后一条提问尾部，默认关闭 */
  sendClockTime: boolean
  /** 上下文到 58% 自动整理较早对话 */
  autoMemory: boolean
  /** APK 本机自动备份（files/backups），默认开启 */
  autoBackup: boolean
  /** 世界书每轮注入的字符上限（3000 / 6000 / 12000） */
  worldbookMaxChars: number
  /** 侧边栏会话行是否显示模式小胶囊 */
  showSessionMode: boolean
  /** 新建对话使用的模式；已有会话创建后不可改 */
  defaultMode: ModeId
  /** 开发者式解锁：true 才显示「漫游 / 执笔」两个新模式；默认关闭，只留对戏 */
  devModes: boolean
  /** 上下文窗口覆盖：0 = 自动按模型识别 */
  contextWindowOverride: number
  /** 每次请求带哪些历史图片：只发本轮 / 最近几张 / 全部（仍受安全上限约束） */
  historyImageMode: HistoryImageMode
  /** 漫游默认输出风格与篇幅 */
  world: WorldSettings
  /** 执笔默认目标字数 */
  write: WriteSettings
  /** 导入历史对话的默认方式：作为新对话 / 合并到同名对话；记住上次选择 */
  importMode: HistoryImportMode
  /** 提示词框架：new = 当前契约版；legacy = 0.21.68 经典规则段 */
  promptFramework: PromptFramework
  /** 检查点整理时附带最近几轮做只读参考（更准，但每次分段请求多约 2000 token） */
  memoryRecentReference: boolean
  /** 检查点摘要上限（字数）：默认 8000，可手动调到 16000 */
  memoryCheckpointChars: number
  siderCollapsed: boolean
  appearance: Appearance
  roleplay: Roleplay
}

const KEYS = {
  apiKey: 'yejian:api-key',
  locale: 'yejian:locale',
  location: 'yejian:location',
  themePreference: 'yejian:theme-preference',
  ttsVoice: 'yejian:tts-voice',
  model: 'yejian:model',
  utilityModel: 'yejian:utility-model',
  customModels: 'yejian:custom-models',
  thinkingEffort: 'yejian:thinking-effort',
  safety: 'yejian:safety',
  apiOrigin: 'yejian:api-origin',
  apiProvider: 'yejian:api-provider',
  apiPath: 'yejian:api-path',
  apiCards: 'yejian:api-cards',
  worldbookChip: 'yejian:worldbook-chip',
  cardExport: 'yejian:card-export',
  worldbookEnabled: 'yejian:worldbook-enabled',
  newChatWorldbook: 'yejian:new-chat-worldbook',
  autoMemory: 'yejian:auto-memory',
  worldbookMaxChars: 'yejian:worldbook-max-chars',
  showSessionMode: 'yejian:show-session-mode',
  defaultMode: 'yejian:default-mode',
  devModes: 'yejian:dev-modes',
  contextWindowOverride: 'yejian:context-window-override',
  historyImageMode: 'yejian:history-image-mode',
  world: 'yejian:world-settings',
  write: 'yejian:write-settings',
  autoBackup: 'yejian:auto-backup-enabled',
  importMode: 'yejian:import-mode',
  promptFramework: 'yejian:prompt-framework',
  memoryRecentReference: 'yejian:memory-recent-reference',
  memoryCheckpointChars: 'yejian:memory-checkpoint-chars',
  appearance: 'yejian:appearance',
  roleplay: 'yejian:roleplay',
  thinking: 'yejian:thinking',
  search: 'yejian:search',
  twoStepSearch: 'yejian:two-step-search',
  sendClockTime: 'yejian:send-clock-time',
  siderCollapsed: 'yejian:sider-collapsed',
} as const

const read = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const write = (key: string, value: string | null) => {
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

const initialAppearance = (): Appearance => {
  try {
    const saved = JSON.parse(read(KEYS.appearance) ?? 'null') as
      | (Partial<Appearance> & { uiScale?: unknown })
      | null
    // 旧版本把「界面缩放」存进外观设置；现在只保留字体大小，读到后直接丢掉。
    if (saved) {
      delete saved.uiScale
    }
    const merged = { ...DEFAULT_APPEARANCE, ...(saved ?? {}) }
    // 1.5.6 之前上传过的自定义头像：字段还在就保留为自定义图，但来源仍默认 sync，
    // 这样升级后的观感与 1.5.8 一致，用户想用旧图时切到「自定义」即可。
    if (saved?.userAvatar && saved.userAvatarSource === undefined) {
      merged.userAvatar = saved.userAvatar
      merged.userAvatarSource = 'sync'
    }
    if (saved?.assistantAvatar && saved.assistantAvatarSource === undefined) {
      merged.assistantAvatar = saved.assistantAvatar
      merged.assistantAvatarSource = 'sync'
    }
    // 旧数据/手改 JSON 可能带非法来源，统一回 sync。
    if (merged.userAvatarSource !== 'custom') {
      merged.userAvatarSource = 'sync'
    }
    if (merged.assistantAvatarSource !== 'custom') {
      merged.assistantAvatarSource = 'sync'
    }
    // 1.0.56 短暂把「无边框」当默认；恢复为原版边框
    if ((merged.uiEmphasis as string) === 'none') {
      merged.uiEmphasis = 'original'
    }
    // 旧版「纸纹 / 暗夜」已移除；有自定义图就保留图，否则回默认。
    if (merged.chatBackground !== 'custom') {
      merged.chatBackground = 'default'
      merged.chatBackgroundImage = null
    }
    return merged
  } catch {
    return { ...DEFAULT_APPEARANCE }
  }
}

const initialRoleplay = (): Roleplay => {
  try {
    const saved = JSON.parse(read(KEYS.roleplay) ?? 'null') as Partial<Roleplay> | null
    const merged = { ...DEFAULT_ROLEPLAY, ...(saved ?? {}) }
    if (saved?.activePersonaId === undefined) {
      merged.activePersonaId = DEFAULT_PERSONA_ID
    }
    return merged
  } catch {
    return { ...DEFAULT_ROLEPLAY }
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 默认模型：flash 便宜、快，且支持图片与深度思考 */
const DEFAULT_MODEL = 'deepseek-flash'

const OFFICIAL_MODEL_IDS = ['deepseek-flash', 'deepseek-v4-pro']

const initialCustomModels = (): string[] => {
  let list: string[] = []
  try {
    const parsed = JSON.parse(read(KEYS.customModels) ?? '[]')
    if (Array.isArray(parsed)) {
      list = parsed.filter((item): item is string => typeof item === 'string')
    }
  } catch {
    list = []
  }
  list = [...new Set(list.map((item) => item.trim()).filter(Boolean))]
    .filter((item) => !OFFICIAL_MODEL_IDS.includes(item))
    .slice(0, 30)
  // 旧版本可能只存了当前自定义模型；迁移时把它补进列表。
  const current = initialModel()
  if (!OFFICIAL_MODEL_IDS.includes(current) && !list.includes(current)) {
    list.unshift(current)
  }
  return list
}

const initialModel = (): ChatModel => {
  const saved = read(KEYS.model)?.trim()
  return saved || DEFAULT_MODEL
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

const apiCardId = () => `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`

const providerLabel = (provider: ApiProvider) =>
  provider === 'deepseek'
    ? 'DeepSeek 官方'
    : provider === 'siliconflow'
      ? '硅基流动'
      : provider === 'openrouter'
        ? 'OpenRouter'
        : '自定义中转'

const parseApiCards = (): ApiCard[] => {
  try {
    const parsed: unknown = JSON.parse(read(KEYS.apiCards) ?? 'null')
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return []
      }
      const row = item as Record<string, unknown>
      if (typeof row.id !== 'string' || typeof row.name !== 'string') {
        return []
      }
      const provider =
        row.provider === 'siliconflow' || row.provider === 'openrouter' || row.provider === 'custom'
          ? row.provider
          : 'deepseek'
      return [
        {
          id: row.id,
          name: row.name,
          origin: typeof row.origin === 'string' ? row.origin : '',
          path: typeof row.path === 'string' ? row.path : DEFAULT_API_PATH,
          provider: provider as ApiProvider,
          presetId:
            typeof row.presetId === 'string' || row.presetId === null
              ? row.presetId
              : inferPresetId(
                  typeof row.origin === 'string' ? row.origin : '',
                  typeof row.path === 'string' ? row.path : DEFAULT_API_PATH
                ),
          protocol:
            row.protocol === 'openai' || row.protocol === 'auto' || row.protocol === 'anthropic'
              ? row.protocol
              : provider === 'siliconflow' || provider === 'openrouter'
                ? 'openai'
                : provider === 'custom'
                  ? 'auto'
                  : 'anthropic',
          apiKey: typeof row.apiKey === 'string' ? row.apiKey : '',
          enabled: row.enabled !== false,
          models: Array.isArray(row.models)
            ? row.models.filter((id): id is string => typeof id === 'string')
            : [],
          ...(Array.isArray(row.availableModels)
            ? {
                availableModels: row.availableModels.filter(
                  (id): id is string => typeof id === 'string'
                ),
              }
            : {}),
          ...(typeof row.modelsAt === 'number' ? { modelsAt: row.modelsAt } : {}),
        },
      ]
    })
  } catch {
    return []
  }
}

/** 首次启动/升级：把旧的单站点配置迁移成第一张卡 */
const initialApiState = (): { cards: ApiCard[]; activeId: string; active: ApiCard } => {
  const saved = parseApiCards()
  if (saved.length > 0) {
    const storedActive = read('yejian:active-api-card') ?? ''
    const active = saved.find((card) => card.id === storedActive) ?? saved[0]
    // 旧版本的全局自定义模型可能还没进入任何卡片：补进当前卡，避免它从所有模型列表消失。
    const currentModel = initialModel()
    if (active.models.length === 0) {
      active.models = [currentModel]
    } else if (
      !saved.some((card) => card.models.includes(currentModel)) &&
      !active.models.includes(currentModel)
    ) {
      active.models = [...active.models, currentModel]
    }
    return { cards: saved, activeId: active.id, active }
  }
  const providerRaw = read(KEYS.apiProvider)
  const provider: ApiProvider =
    providerRaw === 'siliconflow' || providerRaw === 'openrouter' || providerRaw === 'custom'
      ? providerRaw
      : read(KEYS.apiOrigin)
        ? 'custom'
        : 'deepseek'
  const origin = read(KEYS.apiOrigin)?.trim().replace(/\/+$/, '') ?? ''
  const path = read(KEYS.apiPath)?.trim() || DEFAULT_API_PATH
  const model = initialModel()
  const card: ApiCard = {
    id: apiCardId(),
    name: providerLabel(provider),
    origin,
    path,
    provider,
    protocol:
      provider === 'siliconflow' || provider === 'openrouter'
        ? 'openai'
        : provider === 'custom'
          ? 'auto'
          : 'anthropic',
    apiKey: read(KEYS.apiKey) ?? '',
    enabled: true,
    models: [model],
  }
  write(KEYS.apiCards, JSON.stringify([card]))
  write('yejian:active-api-card', card.id)
  return { cards: [card], activeId: card.id, active: card }
}

const INITIAL_API = initialApiState()

const syncCardToLegacy = (card: ApiCard) => {
  write(KEYS.apiKey, card.apiKey || null)
  write(KEYS.apiOrigin, card.origin)
  write(KEYS.apiProvider, card.provider)
  write(KEYS.apiPath, card.path)
  write('yejian:active-api-card', card.id)
  useSettings.setState({
    apiKey: card.apiKey || null,
    apiOrigin: card.origin,
    apiProvider: card.provider,
    apiPath: card.path,
    activeCardId: card.id,
  })
}

export const saveApiCards = (cards: ApiCard[]) => {
  write(KEYS.apiCards, JSON.stringify(cards))
  useSettings.setState({ apiCards: cards })
}

export const getActiveApiCard = (): ApiCard => {
  const state = useSettings.getState()
  return state.apiCards.find((card) => card.id === state.activeCardId) ?? state.apiCards[0]
}

/** 当前站点使用的协议；旧卡片没有该字段时按 Anthropic 处理 */
export const getActiveProtocol = (): ApiProtocolChoice =>
  getActiveApiCard()?.protocol ?? 'anthropic'

/** 更新当前卡（地址/路径/Key 等的统一入口），并同步到旧字段供请求层使用 */
const updateActiveCard = (patch: Partial<ApiCard>) => {
  const state = useSettings.getState()
  const cards = state.apiCards.map((card) =>
    card.id === state.activeCardId ? { ...card, ...patch } : card
  )
  saveApiCards(cards)
  const active = cards.find((card) => card.id === state.activeCardId) ?? cards[0]
  if (active) {
    syncCardToLegacy(active)
  }
}

/** 卡片切换/我的模型变更后，让全局对话模型始终落在该卡已勾选的模型里 */
const syncModelWithCard = (card: ApiCard) => {
  if (card.models.length === 0) {
    return
  }
  const currentModel = useSettings.getState().model
  if (!card.models.includes(currentModel)) {
    setModel(card.models[0])
  }
}

export const setActiveApiCard = (id: string) => {
  const card = useSettings.getState().apiCards.find((item) => item.id === id)
  if (!card) {
    return
  }
  syncCardToLegacy(card)
  useSettings.setState({ activeCardId: card.id })
  syncModelWithCard(card)
}

export const addApiCard = (input: {
  name: string
  origin: string
  path: string
  provider: ApiProvider
  protocol?: ApiProtocolChoice
  presetId?: string | null
  models?: string[]
}): ApiCard => {
  const card: ApiCard = {
    id: apiCardId(),
    name: input.name.trim() || providerLabel(input.provider),
    origin: input.origin.trim().replace(/\/+$/, ''),
    path: input.path.trim() || DEFAULT_API_PATH,
    provider: input.provider,
    ...(input.protocol === 'openai' || input.protocol === 'auto'
      ? { protocol: input.protocol }
      : {}),
    presetId: input.presetId ?? inferPresetId(input.origin, input.path),
    apiKey: '',
    enabled: true,
    models: input.models ?? [],
  }
  const cards = [...useSettings.getState().apiCards, card]
  saveApiCards(cards)
  syncCardToLegacy(card)
  useSettings.setState({ activeCardId: card.id })
  return card
}

export const updateApiCard = (id: string, patch: Partial<ApiCard>) => {
  const cards = useSettings
    .getState()
    .apiCards.map((card) => (card.id === id ? { ...card, ...patch } : card))
  saveApiCards(cards)
  if (useSettings.getState().activeCardId === id) {
    const active = cards.find((card) => card.id === id)
    if (active) {
      syncCardToLegacy(active)
      if (patch.models) {
        syncModelWithCard(active)
      }
    }
  }
}

export const removeApiCard = (id: string) => {
  const state = useSettings.getState()
  if (state.apiCards.length <= 1) {
    return false
  }
  const cards = state.apiCards.filter((card) => card.id !== id)
  saveApiCards(cards)
  if (state.activeCardId === id) {
    const next = cards.find((card) => card.enabled) ?? cards[0]
    if (next) {
      useSettings.setState({ activeCardId: next.id })
      syncCardToLegacy(next)
      syncModelWithCard(next)
    }
  }
  return true
}

export const setApiCardEnabled = (id: string, enabled: boolean) => updateApiCard(id, { enabled })

export const setApiCardModels = (id: string, models: string[]) =>
  updateApiCard(id, { models: [...new Set(models.map((item) => item.trim()).filter(Boolean))] })

export const setApiCardAvailableModels = (id: string, availableModels: string[]) =>
  updateApiCard(id, { availableModels, modelsAt: Date.now() })

/** 新对话的默认世界书选择；只保留字符串，坏数据当没选 */
const initialNewChatWorldbook = (): string[] | null => {
  try {
    const parsed: unknown = JSON.parse(read(KEYS.newChatWorldbook) ?? 'null')
    if (!Array.isArray(parsed)) {
      return null
    }
    const ids = parsed.filter(
      (item): item is string => typeof item === 'string' && Boolean(item.trim())
    )
    return ids.length > 0 ? [...new Set(ids)] : null
  } catch {
    return null
  }
}

const initialWorldSettings = (): WorldSettings => {
  try {
    const saved = JSON.parse(read(KEYS.world) ?? 'null') as Partial<WorldSettings> | null
    return {
      outputStyle:
        saved?.outputStyle === 'narrative' || saved?.outputStyle === 'system'
          ? saved.outputStyle
          : 'hybrid',
      // 默认偏短：文游的节奏是「一拍接一拍」，600–1200 字的长叙述会把生活感冲掉
      length: saved?.length === 'medium' || saved?.length === 'long' ? saved.length : 'short',
      storyFocus:
        saved?.storyFocus === 'balanced' || saved?.storyFocus === 'mainline'
          ? saved.storyFocus
          : 'life',
    }
  } catch {
    return { outputStyle: 'hybrid', length: 'short', storyFocus: 'life' }
  }
}

const initialWriteSettings = (): WriteSettings => {
  try {
    const saved = JSON.parse(read(KEYS.write) ?? 'null') as Partial<WriteSettings> | null
    const target = Number(saved?.defaultTargetChars)
    return {
      defaultTargetChars:
        Number.isFinite(target) && target >= 500 && target <= 10000 ? target : 2000,
    }
  } catch {
    return { defaultTargetChars: 2000 }
  }
}

export const useSettings = create<Settings>(() => ({
  apiKey: INITIAL_API.active.apiKey || null,
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  model: initialModel(),
  utilityModel: (read(KEYS.utilityModel)?.trim() || 'follow') as 'follow' | ChatModel,
  customModels: initialCustomModels(),
  appearance: initialAppearance(),
  roleplay: initialRoleplay(),
  thinking: read(KEYS.thinking) === 'true',
  thinkingEffort: (() => {
    const value = read(KEYS.thinkingEffort)
    return value === 'low' || value === 'high' || value === 'max' ? value : 'low'
  })(),
  // 默认低：与官方默认安全检查一致；误拦多再切高。
  safety: read(KEYS.safety) === 'none' ? 'none' : read(KEYS.safety) === 'high' ? 'high' : 'low',
  apiOrigin: INITIAL_API.active.origin,
  apiProvider: INITIAL_API.active.provider,
  apiPath: INITIAL_API.active.path,
  apiCards: INITIAL_API.cards,
  activeCardId: INITIAL_API.activeId,
  // 默认显示对话顶部的世界书入口：世界书按对话绑定，需要入口才能选书
  worldbookChip: read(KEYS.worldbookChip) !== 'false',
  cardExport: read(KEYS.cardExport) === 'true',
  worldbookEnabled: read(KEYS.worldbookEnabled) !== 'false',
  newChatWorldbookBookIds: initialNewChatWorldbook(),
  search: read(KEYS.search) === 'true',
  // 默认关闭：开启后长上下文联网会多一次请求，交给用户自己选
  twoStepSearch: read(KEYS.twoStepSearch) === 'true',
  // 默认关闭：模型不知道时间也能演，开了反而容易每轮报时
  sendClockTime: read(KEYS.sendClockTime) === 'true',
  // 默认开启：长对话到 58% 自动整理，用户可在记忆面板里关掉
  autoMemory: read(KEYS.autoMemory) !== 'false',
  worldbookMaxChars: [3000, 6000, 12000].includes(Number(read(KEYS.worldbookMaxChars)))
    ? Number(read(KEYS.worldbookMaxChars))
    : 6000,
  showSessionMode: read(KEYS.showSessionMode) !== '0',
  devModes: read(KEYS.devModes) === 'true',
  defaultMode:
    read(KEYS.defaultMode) === 'world' || read(KEYS.defaultMode) === 'write'
      ? (read(KEYS.defaultMode) as ModeId)
      : 'chat',
  historyImageMode:
    read(KEYS.historyImageMode) === 'recent'
      ? 'recent'
      : read(KEYS.historyImageMode) === 'all'
        ? 'all'
        : 'latest',
  contextWindowOverride: [0, 1_000_000, 128_000, 64_000, 32_000].includes(
    Number(read(KEYS.contextWindowOverride))
  )
    ? Number(read(KEYS.contextWindowOverride))
    : 0,
  world: initialWorldSettings(),
  write: initialWriteSettings(),
  autoBackup: read(KEYS.autoBackup) !== 'false',
  // 默认作为独立新对话导入：重导同一个 ZIP 时不会看起来「成功但找不到」，也不覆盖本机
  importMode: read(KEYS.importMode) === 'merge' ? 'merge' : 'new',
  // 默认新框架（契约+编译器）；觉得旧版顺手可在设置里切到 legacy
  promptFramework: read(KEYS.promptFramework) === 'legacy' ? 'legacy' : 'new',
  // 默认开启：整理旧剧情时带最近几轮参考，能纠正过时说法；介意 token 成本的可以关掉
  memoryRecentReference: read(KEYS.memoryRecentReference) !== 'false',
  memoryCheckpointChars: [4000, 8000, 12000, 16000].includes(
    Number(read(KEYS.memoryCheckpointChars))
  )
    ? Number(read(KEYS.memoryCheckpointChars))
    : 8000,
  siderCollapsed: read(KEYS.siderCollapsed) === 'true',
}))

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setAutoMemory = (autoMemory: boolean) => {
  write(KEYS.autoMemory, String(autoMemory))
  useSettings.setState({ autoMemory })
}

export const setWorldbookMaxChars = (worldbookMaxChars: number) => {
  write(KEYS.worldbookMaxChars, String(worldbookMaxChars))
  useSettings.setState({ worldbookMaxChars })
}

export const setWorldSettings = (patch: Partial<WorldSettings>) => {
  const next = { ...useSettings.getState().world, ...patch }
  write(KEYS.world, JSON.stringify(next))
  useSettings.setState({ world: next })
}

export const setWriteSettings = (patch: Partial<WriteSettings>) => {
  const next = { ...useSettings.getState().write, ...patch }
  write(KEYS.write, JSON.stringify(next))
  useSettings.setState({ write: next })
}

export const setContextWindowOverride = (contextWindowOverride: number) => {
  write(KEYS.contextWindowOverride, String(contextWindowOverride))
  useSettings.setState({ contextWindowOverride })
}

export const setHistoryImageMode = (historyImageMode: HistoryImageMode) => {
  write(KEYS.historyImageMode, historyImageMode)
  useSettings.setState({ historyImageMode })
}

export const setShowSessionMode = (showSessionMode: boolean) => {
  write(KEYS.showSessionMode, showSessionMode ? '1' : '0')
  useSettings.setState({ showSessionMode })
}

/** 只影响之后新建的对话；已有会话的模式不可改 */
/** 开发者式开关：关闭时把新对话默认模式也拉回「对戏」 */
export const setDevModes = (devModes: boolean) => {
  write(KEYS.devModes, devModes ? 'true' : 'false')
  if (!devModes) {
    write(KEYS.defaultMode, 'chat')
    useSettings.setState({ devModes, defaultMode: 'chat' })
    return
  }
  useSettings.setState({ devModes })
}

export const setDefaultMode = (defaultMode: ModeId) => {
  write(KEYS.defaultMode, defaultMode)
  useSettings.setState({ defaultMode })
}

export const setAutoBackup = (autoBackup: boolean) => {
  write(KEYS.autoBackup, String(autoBackup))
  useSettings.setState({ autoBackup })
}

/** 记住导入历史对话的选择：新对话（默认）/ 合并到同名对话 */
export const setImportMode = (importMode: HistoryImportMode) => {
  write(KEYS.importMode, importMode)
  useSettings.setState({ importMode })
}

/** 切换提示词框架：new（当前契约版）/ legacy（0.21.68 经典规则段）；下一次请求即生效 */
export const setPromptFramework = (promptFramework: PromptFramework) => {
  write(KEYS.promptFramework, promptFramework)
  useSettings.setState({ promptFramework })
}

export const setMemoryRecentReference = (memoryRecentReference: boolean) => {
  write(KEYS.memoryRecentReference, String(memoryRecentReference))
  useSettings.setState({ memoryRecentReference })
}

export const setMemoryCheckpointChars = (memoryCheckpointChars: number) => {
  const value = [4000, 8000, 12000, 16000].includes(memoryCheckpointChars)
    ? memoryCheckpointChars
    : 8000
  write(KEYS.memoryCheckpointChars, String(value))
  useSettings.setState({ memoryCheckpointChars: value })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setApiKey = (apiKey: string | null) => {
  write(KEYS.apiKey, apiKey)
  useSettings.setState({ apiKey })
  updateActiveCard({ apiKey: apiKey ?? '' })
}

export const setAppearance = (patch: Partial<Appearance>) => {
  const next = { ...useSettings.getState().appearance, ...patch }
  write(KEYS.appearance, JSON.stringify(next))
  useSettings.setState({ appearance: next })
}

export const resetAppearance = () => setAppearance({ ...DEFAULT_APPEARANCE })

/** 只重置字号与间距，保留强调色、头像、聊天背景等个人化设置。 */
export const resetMessageTypography = () =>
  setAppearance({
    messageFontSize: DEFAULT_APPEARANCE.messageFontSize,
    messageLetterSpacing: DEFAULT_APPEARANCE.messageLetterSpacing,
    messageLineHeight: DEFAULT_APPEARANCE.messageLineHeight,
    messageGap: DEFAULT_APPEARANCE.messageGap,
    messagePaddingX: DEFAULT_APPEARANCE.messagePaddingX,
  })

export const setRoleplay = (patch: Partial<Roleplay>) => {
  const next = { ...useSettings.getState().roleplay, ...patch }
  write(KEYS.roleplay, JSON.stringify(next))
  useSettings.setState({ roleplay: next })
}

export const setWorldbookChip = (worldbookChip: boolean) => {
  write(KEYS.worldbookChip, String(worldbookChip))
  useSettings.setState({ worldbookChip })
}

export const setCardExport = (cardExport: boolean) => {
  write(KEYS.cardExport, String(cardExport))
  useSettings.setState({ cardExport })
}

export const setWorldbookEnabled = (worldbookEnabled: boolean) => {
  write(KEYS.worldbookEnabled, String(worldbookEnabled))
  useSettings.setState({ worldbookEnabled })
}

/** 新对话默认世界书：选择会记住，下个新对话沿用；传 null 清空 */
export const setNewChatWorldbookBooks = (ids: string[] | null) => {
  const next = ids ? [...new Set(ids.filter((id) => Boolean(id.trim())))] : null
  write(KEYS.newChatWorldbook, next && next.length > 0 ? JSON.stringify(next) : null)
  useSettings.setState({ newChatWorldbookBookIds: next && next.length > 0 ? next : null })
}

export const setApiProvider = (apiProvider: ApiProvider) => {
  write(KEYS.apiProvider, apiProvider)
  useSettings.setState({ apiProvider })
  updateActiveCard({ provider: apiProvider })
}

export const setApiPath = (apiPath: string) => {
  const value = apiPath.trim() || DEFAULT_API_PATH
  write(KEYS.apiPath, value)
  useSettings.setState({ apiPath: value })
  updateActiveCard({ path: value })
}

export const setApiOrigin = (apiOrigin: string) => {
  const value = apiOrigin.trim().replace(/\/+$/, '')
  write(KEYS.apiOrigin, value)
  useSettings.setState({ apiOrigin: value })
  updateActiveCard({ origin: value })
}

export const setSafety = (safety: SafetyLevel) => {
  write(KEYS.safety, safety)
  useSettings.setState({ safety })
}

export const setThinkingEffort = (thinkingEffort: ThinkingEffort) => {
  write(KEYS.thinkingEffort, thinkingEffort)
  useSettings.setState({ thinkingEffort })
}

/** 是否还在用官方地址：只有官方才允许发 DeepSeek 扩展字段（safety_check / title / deepseek_* 工具） */
export const isOfficialEndpoint = () => !useSettings.getState().apiOrigin

export const setModel = (model: ChatModel) => {
  const value = model.trim() || DEFAULT_MODEL
  write(KEYS.model, value)
  useSettings.setState({ model: value })
}

export const setUtilityModel = (utilityModel: 'follow' | ChatModel) => {
  const value = utilityModel.trim() || 'follow'
  write(KEYS.utilityModel, value)
  useSettings.setState({ utilityModel: value })
}

export const addCustomModel = (model: string) => {
  const value = model.trim()
  if (!value || OFFICIAL_MODEL_IDS.includes(value)) {
    return
  }
  const current = useSettings.getState().customModels
  const next = [value, ...current.filter((item) => item !== value)].slice(0, 30)
  write(KEYS.customModels, JSON.stringify(next))
  useSettings.setState({ customModels: next })
}

export const removeCustomModel = (model: string) => {
  const next = useSettings.getState().customModels.filter((item) => item !== model)
  write(KEYS.customModels, JSON.stringify(next))
  useSettings.setState({ customModels: next })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSendClockTime = (sendClockTime: boolean) => {
  write(KEYS.sendClockTime, String(sendClockTime))
  useSettings.setState({ sendClockTime })
}

export const setTwoStepSearch = (twoStepSearch: boolean) => {
  write(KEYS.twoStepSearch, String(twoStepSearch))
  useSettings.setState({ twoStepSearch })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
