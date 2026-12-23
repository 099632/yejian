import { create } from 'zustand'
import type { HistoryImageMode } from './chat/imageBudget.js'
import type { TtsVoice } from './api/speech.js'
import type { ChatModel } from './api/types.js'
import { normalizeLocation, type UserLocation } from './location.js'
import { DEFAULT_PERSONA_ID } from './personas.js'

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

export type BubbleBorder = 'none' | 'solid' | 'dashed'

export type NarrationStyle = 'concise' | 'balanced' | 'cinematic'
export type InnerThoughts = 'low' | 'normal' | 'high'

export type RoleplayMode = 'roleplay' | 'storyteller'

export type ReplyLength = 'short' | 'medium' | 'long'

export type Roleplay = {
  activeCardId: string | null
  activePersonaId: string | null
  personaName: string
  personaText: string
  memoryNote: string
  narration: NarrationStyle
  innerThoughts: InnerThoughts
  /** 回复篇幅：简短 / 适中 / 充足 */
  replyLength: ReplyLength
  /** 角色扮演：AI 只演一个角色；故事叙述：AI 当旁白/导演，控制世界和所有 NPC */
  mode: RoleplayMode
}

const DEFAULT_ROLEPLAY: Roleplay = {
  activeCardId: null,
  activePersonaId: null,
  personaName: '',
  personaText: '',
  memoryNote: '',
  narration: 'balanced',
  innerThoughts: 'normal',
  // 默认给足篇幅：对比官方 App 之前的反馈是“偏短”
  replyLength: 'long',
  mode: 'roleplay',
}
export type ChatBackground =
  | 'default'
  | 'custom'
  | 'sand'
  | 'mist'
  | 'mint'
  | 'rose'
  | 'dusk'
  | 'night'
export type AvatarSource = 'sync' | 'custom'
export type ThinkingEffort = 'low' | 'high' | 'max'
export type SafetyLevel = 'low' | 'high'
export type ApiProvider = 'deepseek' | 'siliconflow' | 'openrouter' | 'custom'
export const DEFAULT_API_PATH = '/anthropic/v1'

export type ApiProfile = {
  id: string
  name: string
  apiProvider: ApiProvider
  apiOrigin: string
  apiPath: string
  apiKey: string | null
  fileScope: string
  /** 这张配置启用后使用的对话模型 */
  model: ChatModel
  /** 用户勾选、显示在聊天模型选择里的模型 */
  models: string[]
  /** 最近一次从供应商拉取到的全量模型 */
  availableModels: string[]
  modelsAt: number
  utilityModel: 'follow' | ChatModel
}

type ApiProfileInput = Pick<ApiProfile, 'name' | 'apiProvider' | 'apiOrigin' | 'apiPath'> & {
  id?: string
  apiKey?: string | null
  /** 可选：这张配置启用后使用的对话模型；留空沿用原值或默认模型。 */
  model?: string
  /** 可选：用户勾选要显示在聊天选择里的模型；留空沿用原值。 */
  models?: string[]
  /** 可选：最近拉取到的全量模型；留空沿用原值。 */
  availableModels?: string[]
  modelsAt?: number
}

type ImportedApiSettings = Partial<
  Pick<ApiProfile, 'apiProvider' | 'apiOrigin' | 'apiPath' | 'model' | 'utilityModel'>
>

/** 外观设置：只影响本机显示，不进入请求上下文 */
export type Appearance = {
  accentColor: string
  showAvatars: boolean
  /** 未选来源时保留旧版头像优先级。 */
  userAvatarSource?: AvatarSource
  assistantAvatarSource?: AvatarSource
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
  /** 在助手回复底部显示 token/缓存/费用明细；默认关闭 */
  showMessageUsage: boolean
  /** 在回复底部显示字数 */
  showMessageLength: boolean
  /** 侧栏置顶对话超过 3 条时是否折叠（默认开）；关闭则全部展开 */
  pinCollapse: boolean
  showMessageTime: boolean
}

const DEFAULT_APPEARANCE: Appearance = {
  accentColor: '#4d6bfe',
  showAvatars: true,
  userAvatarSource: undefined,
  assistantAvatarSource: undefined,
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
  showMessageUsage: false,
  showMessageLength: false,
  showMessageTime: false,
  pinCollapse: true,
}

/** 使用当前头像来源；旧设置中对方头像是角色卡后备图，我的头像是自定义图。 */
export const resolveAppearanceAvatar = (
  appearance: Appearance,
  role: 'user' | 'assistant',
  syncImage?: string | null
) => {
  const user = role === 'user'
  const stored = user ? appearance.userAvatar : appearance.assistantAvatar
  const custom = typeof stored === 'string' && stored.length > 0 ? stored : null
  const preference = user ? appearance.userAvatarSource : appearance.assistantAvatarSource
  const explicit = preference === 'sync' || preference === 'custom'
  const source: AvatarSource = explicit ? preference : user && custom ? 'custom' : 'sync'
  const candidates = source === 'custom' ? [custom, syncImage] : [syncImage, explicit ? null : custom]
  const images = [...new Set(
    candidates.filter((image): image is string => typeof image === 'string' && image.length > 0)
  )]
  return { source, custom, images }
}

export const DEFAULT_ACCENT = DEFAULT_APPEARANCE.accentColor

/** 本机设置，存 localStorage：API Key、语言、主题、位置、朗读音色、深度思考与智能搜索开关、侧边栏收起状态 */
type Settings = {
  apiProfiles: ApiProfile[]
  activeApiProfileId: string
  apiConnectionRevision: number
  apiFileScope: string
  apiKey: string | null
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  model: ChatModel
  /** 记忆整理/分析等后台任务使用的模型；follow 表示跟随当前对话模型 */
  utilityModel: 'follow' | ChatModel
  thinking: boolean
  thinkingEffort: ThinkingEffort
  safety: SafetyLevel
  /** 第三方 API 提供商 */
  apiProvider: ApiProvider
  /** 留空使用官方地址；第三方填基础地址 */
  apiOrigin: string
  /** Messages/Files 的路径前缀，例如 /anthropic/v1 或 /v1 */
  apiPath: string
  /** 在聊天顶部显示世界书入口 */
  worldbookChip: boolean
  /** 世界书自动注入总开关 */
  worldbookEnabled: boolean
  search: boolean
  /** 上下文到 45% 自动整理较早对话 */
  autoMemory: boolean
  /** 每次请求带哪些历史图片：只发本轮 / 最近几张 / 全部（仍受安全上限约束） */
  historyImageMode: HistoryImageMode
  /** 检查点整理时附带最近几轮做只读参考（更准，但每次分段请求多约 2000 token） */
  memoryRecentReference: boolean
  /** 检查点摘要上限（字数）：默认 8000，可手动调到 16000 */
  memoryCheckpointChars: number
  siderCollapsed: boolean
  appearance: Appearance
  roleplay: Roleplay
}

const KEYS = {
  // 此项包含凭据，使用与设置备份的 yejian: 前缀不同的命名空间。
  apiProfiles: 'yejian-private:api-profiles-v1',
  apiKey: 'yejian:api-key',
  locale: 'yejian:locale',
  location: 'yejian:location',
  themePreference: 'yejian:theme-preference',
  ttsVoice: 'yejian:tts-voice',
  model: 'yejian:model',
  utilityModel: 'yejian:utility-model',
  thinkingEffort: 'yejian:thinking-effort',
  safety: 'yejian:safety',
  apiOrigin: 'yejian:api-origin',
  apiProvider: 'yejian:api-provider',
  apiPath: 'yejian:api-path',
  worldbookChip: 'yejian:worldbook-chip',
  worldbookEnabled: 'yejian:worldbook-enabled',
  autoMemory: 'yejian:auto-memory',
  historyImageMode: 'yejian:history-image-mode',
  memoryRecentReference: 'yejian:memory-recent-reference',
  memoryCheckpointChars: 'yejian:memory-checkpoint-chars',
  appearance: 'yejian:appearance',
  roleplay: 'yejian:roleplay',
  thinking: 'yejian:thinking',
  search: 'yejian:search',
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
    // 字号上限回到 30px：旧用户存过 40 的也在这里收回来。
    merged.messageFontSize = Math.min(30, Math.max(12, merged.messageFontSize))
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

const initialModel = (): ChatModel => {
  const saved = read(KEYS.model)?.trim()
  return saved || DEFAULT_MODEL
}

const profileNames: Record<ApiProvider, string> = {
  deepseek: 'DeepSeek',
  siliconflow: 'SiliconFlow',
  openrouter: 'OpenRouter',
  custom: '自定义',
}

const isApiProvider = (value: unknown): value is ApiProvider =>
  value === 'deepseek' || value === 'siliconflow' || value === 'openrouter' || value === 'custom'

const normalizeApiOrigin = (value: string) => value.trim().replace(/\/+$/, '')
const normalizeApiPath = (value: string) => value.trim() || DEFAULT_API_PATH
const newApiProfileId = () => `api-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

type StoredApiProfile = Omit<
  ApiProfile,
  'fileScope' | 'models' | 'availableModels' | 'modelsAt'
> & {
  fileScope?: string
  models?: string[]
  availableModels?: string[]
  modelsAt?: number
}

const uniqueModels = (values: unknown): string[] => {
  if (!Array.isArray(values)) {
    return []
  }
  return [
    ...new Set(
      values
        .filter((value): value is string => typeof value === 'string')
        .map((value) => value.trim())
        .filter(Boolean)
    ),
  ]
}

const isApiProfile = (value: unknown): value is StoredApiProfile => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const row = value as Record<string, unknown>
  return (
    typeof row.id === 'string' &&
    Boolean(row.id) &&
    typeof row.name === 'string' &&
    isApiProvider(row.apiProvider) &&
    typeof row.apiOrigin === 'string' &&
    typeof row.apiPath === 'string' &&
    (typeof row.apiKey === 'string' || row.apiKey === null) &&
    (typeof row.fileScope === 'string' || row.fileScope === undefined) &&
    typeof row.model === 'string' &&
    Boolean(row.model.trim()) &&
    typeof row.utilityModel === 'string' &&
    Boolean(row.utilityModel.trim())
  )
}

const readApiProfiles = (): { profiles: ApiProfile[]; active: ApiProfile } => {
  try {
    const saved = JSON.parse(read(KEYS.apiProfiles) ?? 'null') as {
      version?: unknown
      activeId?: unknown
      profiles?: unknown
    } | null
    if (saved?.version === 1 && Array.isArray(saved.profiles)) {
      const profiles = Array.from(
        new Map<string, ApiProfile>(
          saved.profiles.filter(isApiProfile).map((profile) => {
            const model = profile.model.trim()
            // 旧档案只有单模型：迁移成「已勾选」列表，聊天选择里仍能看到当前模型。
            const models = uniqueModels(profile.models)
            if (!models.includes(model)) {
              models.unshift(model)
            }
            const availableModels = uniqueModels(profile.availableModels)
            for (const item of models) {
              if (!availableModels.includes(item)) {
                availableModels.unshift(item)
              }
            }
            return [
              profile.id,
              {
                ...profile,
                fileScope:
                  profile.fileScope || (profile.id === 'api-default' ? 'legacy' : profile.id),
                models,
                availableModels,
                modelsAt: typeof profile.modelsAt === 'number' ? profile.modelsAt : 0,
              },
            ]
          })
        ).values()
      )
      if (profiles.length > 0) {
        return {
          profiles,
          active: profiles.find((profile) => profile.id === saved.activeId) ?? profiles[0],
        }
      }
    }
  } catch {
    // 存储损坏时回退到旧版单一连接。
  }
  const apiOrigin = normalizeApiOrigin(read(KEYS.apiOrigin) ?? '')
  const savedProvider = read(KEYS.apiProvider)
  const apiProvider =
    isApiProvider(savedProvider) && savedProvider !== 'deepseek'
      ? savedProvider
      : apiOrigin ? 'custom' : 'deepseek'
  const active: ApiProfile = {
    id: 'api-default',
    name: profileNames[apiProvider],
    apiProvider,
    apiOrigin,
    apiPath: normalizeApiPath(read(KEYS.apiPath) ?? ''),
    apiKey: read(KEYS.apiKey) || null,
    fileScope: 'legacy',
    model: initialModel(),
    models: [initialModel()],
    availableModels: [initialModel()],
    modelsAt: 0,
    utilityModel: read(KEYS.utilityModel)?.trim() || 'follow',
  }
  return { profiles: [active], active }
}

const persistApiProfiles = (profiles: ApiProfile[], active: ApiProfile) => {
  write(KEYS.apiProfiles, JSON.stringify({ version: 1, activeId: active.id, profiles }))
  // 旧包可继续读取当前档的镜像；新包启动以完整档案为准。
  write(KEYS.apiKey, active.apiKey)
  write(KEYS.apiOrigin, active.apiOrigin)
  write(KEYS.apiPath, active.apiPath)
  write(KEYS.apiProvider, active.apiProvider)
  write(KEYS.model, active.model)
  write(KEYS.utilityModel, active.utilityModel)
}

const activeApiFields = (profile: ApiProfile) => ({
  activeApiProfileId: profile.id,
  apiFileScope: profile.fileScope,
  apiKey: profile.apiKey,
  apiOrigin: profile.apiOrigin,
  apiPath: profile.apiPath,
  apiProvider: profile.apiProvider,
  model: profile.model,
  utilityModel: profile.utilityModel,
})

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

const initialApi = readApiProfiles()
persistApiProfiles(initialApi.profiles, initialApi.active)

export const useSettings = create<Settings>(() => ({
  ...activeApiFields(initialApi.active),
  apiProfiles: initialApi.profiles,
  apiConnectionRevision: 0,
  locale: initialLocale(),
  location: initialLocation(),
  themePreference: initialThemePreference(),
  ttsVoice: initialTtsVoice(),
  appearance: initialAppearance(),
  roleplay: initialRoleplay(),
  thinking: read(KEYS.thinking) === 'true',
  thinkingEffort: (() => {
    const value = read(KEYS.thinkingEffort)
    return value === 'low' || value === 'high' || value === 'max' ? value : 'low'
  })(),
  // 默认低：与官方默认安全检查一致；误拦多再切高。
  safety: read(KEYS.safety) === 'high' ? 'high' : 'low',
  // 默认显示对话顶部的世界书入口：世界书按对话绑定，需要入口才能选书
  worldbookChip: read(KEYS.worldbookChip) !== 'false',
  worldbookEnabled: read(KEYS.worldbookEnabled) !== 'false',
  search: read(KEYS.search) === 'true',
  // 默认开启：长对话到 45% 自动整理，用户可在记忆面板里关掉
  autoMemory: read(KEYS.autoMemory) !== 'false',
  historyImageMode: (() => {
    const value = read(KEYS.historyImageMode)
    return value === 'latest' || value === 'recent' || value === 'all' ? value : 'recent'
  })(),
  // 默认开启：整理旧剧情时带最近几轮参考，能纠正过时说法；介意 token 成本的可以关掉
  memoryRecentReference: read(KEYS.memoryRecentReference) !== 'false',
  memoryCheckpointChars: [4000, 8000, 12000, 16000].includes(Number(read(KEYS.memoryCheckpointChars)))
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

export const setHistoryImageMode = (historyImageMode: HistoryImageMode) => {
  write(KEYS.historyImageMode, historyImageMode)
  useSettings.setState({ historyImageMode })
}

export const setAutoMemory = (autoMemory: boolean) => {
  write(KEYS.autoMemory, String(autoMemory))
  useSettings.setState({ autoMemory })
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

const commitApiProfiles = (profiles: ApiProfile[], active: ApiProfile) => {
  const state = useSettings.getState()
  const changed =
    state.activeApiProfileId !== active.id ||
    state.apiOrigin !== active.apiOrigin ||
    state.apiPath !== active.apiPath ||
    state.apiKey !== active.apiKey
  persistApiProfiles(profiles, active)
  useSettings.setState({
    ...activeApiFields(active),
    apiProfiles: profiles,
    apiConnectionRevision: state.apiConnectionRevision + (changed ? 1 : 0),
  })
}

const putApiProfile = (profile: ApiProfile, activate = false) => {
  const { apiProfiles, activeApiProfileId } = useSettings.getState()
  const previous = apiProfiles.find((item) => item.id === profile.id)
  const connectionChanged =
    previous &&
    (previous.apiOrigin !== profile.apiOrigin ||
      previous.apiPath !== profile.apiPath ||
      previous.apiKey !== profile.apiKey)
  const next = connectionChanged ? { ...profile, fileScope: newApiProfileId() } : profile
  const profiles = previous
    ? apiProfiles.map((item) => (item.id === next.id ? next : item))
    : [...apiProfiles, next]
  const active = activate
    ? next
    : profiles.find((item) => item.id === activeApiProfileId) ?? profiles[0]
  commitApiProfiles(profiles, active)
}

const getActiveApiProfile = () => {
  const { apiProfiles, activeApiProfileId } = useSettings.getState()
  return apiProfiles.find((profile) => profile.id === activeApiProfileId) ?? apiProfiles[0]
}

const updateActiveApiProfile = (patch: Partial<Omit<ApiProfile, 'id' | 'fileScope'>>) =>
  putApiProfile({ ...getActiveApiProfile(), ...patch })

export const saveApiProfile = (input: ApiProfileInput): string => {
  const original = useSettings.getState().apiProfiles.find((profile) => profile.id === input.id)
  if (input.id && !original) {
    throw new Error('API profile no longer exists')
  }
  const apiOrigin = normalizeApiOrigin(input.apiOrigin)
  const apiPath = normalizeApiPath(input.apiPath)
  const keepsKey = original?.apiOrigin === apiOrigin && original.apiPath === apiPath
  const id = original?.id ?? newApiProfileId()
  const model = input.model?.trim() || original?.model || DEFAULT_MODEL
  const models = uniqueModels(input.models ?? original?.models)
  if (!models.includes(model)) {
    models.unshift(model)
  }
  const availableModels = uniqueModels(input.availableModels ?? original?.availableModels)
  for (const item of models) {
    if (!availableModels.includes(item)) {
      availableModels.unshift(item)
    }
  }
  const profile: ApiProfile = {
    id,
    name: input.name.trim() || profileNames[input.apiProvider],
    apiOrigin,
    apiPath,
    apiProvider: input.apiProvider,
    apiKey: input.apiKey === undefined ? (keepsKey ? original.apiKey : null) : input.apiKey,
    fileScope: original?.fileScope ?? id,
    model,
    models,
    availableModels,
    modelsAt: input.modelsAt ?? original?.modelsAt ?? 0,
    utilityModel: original?.utilityModel ?? 'follow',
  }
  putApiProfile(profile)
  return profile.id
}

export const activateApiProfile = (id: string) => {
  const { apiProfiles, activeApiProfileId } = useSettings.getState()
  const profile = apiProfiles.find((item) => item.id === id)
  if (profile && id !== activeApiProfileId) {
    commitApiProfiles(apiProfiles, profile)
  }
}

export const removeApiProfile = (id: string): boolean => {
  const { apiProfiles, activeApiProfileId } = useSettings.getState()
  if (apiProfiles.length <= 1 || id === activeApiProfileId) {
    return false
  }
  const remaining = apiProfiles.filter((item) => item.id !== id)
  if (remaining.length === apiProfiles.length) {
    return false
  }
  commitApiProfiles(remaining, getActiveApiProfile())
  return true
}

/** 设置备份无凭据。不同连接使用已有同地址档或新建空 Key 的档。 */
export const applyImportedApiSettings = (input: ImportedApiSettings) => {
  if (Object.values(input).every((value) => value === undefined)) {
    return
  }
  const active = getActiveApiProfile()
  const apiOrigin = normalizeApiOrigin(input.apiOrigin ?? active.apiOrigin)
  const apiPath = normalizeApiPath(input.apiPath ?? active.apiPath)
  const sameConnection = (profile: ApiProfile) =>
    profile.apiOrigin === apiOrigin && profile.apiPath === apiPath
  const matches = useSettings.getState().apiProfiles.filter(sameConnection)
  const target = sameConnection(active) ? active : matches.length === 1 ? matches[0] : undefined
  const apiProvider = input.apiProvider ?? target?.apiProvider ?? (apiOrigin ? 'custom' : 'deepseek')
  const id = target?.id ?? newApiProfileId()
  const model = input.model?.trim() || target?.model || active.model
  const models = [...(target?.models ?? [])]
  if (!models.includes(model)) {
    models.unshift(model)
  }
  const availableModels = [...(target?.availableModels ?? [])]
  for (const item of models) {
    if (!availableModels.includes(item)) {
      availableModels.unshift(item)
    }
  }
  putApiProfile(
    {
      id,
      name: target?.name ?? profileNames[apiProvider],
      apiOrigin,
      apiPath,
      apiProvider,
      apiKey: target?.apiKey ?? null,
      fileScope: target?.fileScope ?? id,
      model,
      models,
      availableModels,
      modelsAt: target?.modelsAt ?? 0,
      utilityModel: input.utilityModel?.trim() || target?.utilityModel || active.utilityModel,
    },
    true
  )
}

export const setApiKey = (apiKey: string | null) => updateActiveApiProfile({ apiKey })

export const setAppearance = (patch: Partial<Appearance>) => {
  const next = { ...useSettings.getState().appearance, ...patch }
  // 旧设置 JSON 仅有图片字段，仍按旧版优先级显示导入的图片。
  if ('userAvatar' in patch && !('userAvatarSource' in patch)) {
    next.userAvatarSource = undefined
  }
  if ('assistantAvatar' in patch && !('assistantAvatarSource' in patch)) {
    next.assistantAvatarSource = undefined
  }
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

export const setWorldbookEnabled = (worldbookEnabled: boolean) => {
  write(KEYS.worldbookEnabled, String(worldbookEnabled))
  useSettings.setState({ worldbookEnabled })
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
  const profile = getActiveApiProfile()
  const models = profile.models.includes(value) ? profile.models : [...profile.models, value]
  updateActiveApiProfile({ model: value, models })
}

export const setUtilityModel = (utilityModel: 'follow' | ChatModel) =>
  updateActiveApiProfile({ utilityModel: utilityModel.trim() || 'follow' })

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}
