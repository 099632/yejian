import { loadCards, type CharacterCard } from './cards.js'
import { loadPersonas, type UserPersona } from './personas.js'
import { loadWorldbook, type WorldbookEntry } from './worldbook.js'
import {
  setApiOrigin,
  setApiPath,
  setApiProvider,
  setAppearance,
  setAutoMemory,
  setLocale,
  setLocation,
  setModel,
  setRoleplay,
  setSafety,
  setSearch,
  setSendClockTime,
  setTwoStepSearch,
  setSiderCollapsed,
  setThemePreference,
  setThinking,
  setThinkingEffort,
  setUtilityModel,
  setTtsVoice,
  setWorldbookChip,
  setWorldbookEnabled,
  setWorldbookMaxChars,
  setDefaultMode,
  setContextWindowOverride,
  setWorldSettings,
  setWriteSettings,
  useSettings,
  type Appearance,
  type Roleplay,
  type SafetyLevel,
  type ThemePreference,
  type ThinkingEffort,
} from './settings.js'
import { setCards } from '../components/cards/cardsStore.js'
import { setPersonas } from '../components/personas/personasStore.js'
import { setWorldbook } from '../components/worldbook/worldbookStore.js'

type Snapshot = {
  format: 'yejian-settings'
  version: 1
  exportedAt: string
  settings: {
    locale: string
    themePreference: ThemePreference
    ttsVoice: string
    model: string
    utilityModel?: string
    thinking: boolean
    thinkingEffort: ThinkingEffort
    safety: SafetyLevel
    search: boolean
    twoStepSearch?: boolean
    sendClockTime?: boolean
    autoMemory: boolean
    worldbookMaxChars?: number
    defaultMode?: string
    contextWindowOverride?: number
    world?: { outputStyle?: string; length?: string }
    write?: { defaultTargetChars?: number }
    siderCollapsed: boolean
    apiOrigin: string
    apiProvider: string
    apiPath: string
    worldbookChip: boolean
    worldbookEnabled: boolean
    appearance: Appearance
    roleplay: Roleplay
    location: unknown
  }
  cards: CharacterCard[]
  personas: UserPersona[]
  worldbook: WorldbookEntry[]
}

export const buildSettingsSnapshot = (): Snapshot => {
  const state = useSettings.getState()
  return {
    format: 'yejian-settings',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      locale: state.locale,
      themePreference: state.themePreference,
      ttsVoice: state.ttsVoice,
      model: state.model,
      utilityModel: state.utilityModel,
      thinking: state.thinking,
      thinkingEffort: state.thinkingEffort,
      safety: state.safety,
      search: state.search,
      twoStepSearch: state.twoStepSearch,
      sendClockTime: state.sendClockTime,
      autoMemory: state.autoMemory,
      worldbookMaxChars: state.worldbookMaxChars,
      defaultMode: state.defaultMode,
      contextWindowOverride: state.contextWindowOverride,
      world: state.world,
      write: state.write,
      siderCollapsed: state.siderCollapsed,
      apiOrigin: state.apiOrigin,
      apiProvider: state.apiProvider,
      apiPath: state.apiPath,
      worldbookChip: state.worldbookChip,
      worldbookEnabled: state.worldbookEnabled,
      appearance: state.appearance,
      roleplay: state.roleplay,
      location: state.location,
    },
    cards: loadCards(),
    personas: loadPersonas(),
    worldbook: loadWorldbook(),
  }
}

/** 导出设置、角色卡、我的人设、世界书；不含 API Key 和聊天记录 */
export const exportSettings = () => {
  const blob = new Blob([JSON.stringify(buildSettingsSnapshot(), null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `yejian-settings-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

/** 应用设置快照（设置迁移 JSON 与完整 ZIP 里的 yejian/settings.json 共用） */
export const applySettingsSnapshot = async (data: unknown) => {
  if (!isObject(data) || data.format !== 'yejian-settings' || data.version !== 1 || !isObject(data.settings)) {
    throw new Error('settings format')
  }
  const s = data.settings
  if (typeof s.locale === 'string') {
    setLocale(s.locale === 'en-US' ? 'en-US' : 'zh-CN')
  }
  if (s.themePreference === 'light' || s.themePreference === 'dark' || s.themePreference === 'system') {
    setThemePreference(s.themePreference)
  }
  if (s.ttsVoice === 'stella' || s.ttsVoice === 'tide') {
    setTtsVoice(s.ttsVoice)
  }
  if (typeof s.model === 'string' && s.model.trim()) {
    setModel(s.model)
  }
  if (typeof s.utilityModel === 'string' && s.utilityModel.trim()) {
    setUtilityModel(s.utilityModel)
  }
  if (typeof s.thinking === 'boolean') {
    setThinking(s.thinking)
  }
  if (s.thinkingEffort === 'low' || s.thinkingEffort === 'high' || s.thinkingEffort === 'max') {
    setThinkingEffort(s.thinkingEffort)
  }
  if (s.safety === 'low' || s.safety === 'high') {
    setSafety(s.safety)
  }
  if (typeof s.search === 'boolean') {
    setSearch(s.search)
  }
  if (typeof s.sendClockTime === 'boolean') {
    setSendClockTime(s.sendClockTime)
  }
  if (typeof s.twoStepSearch === 'boolean') {
    setTwoStepSearch(s.twoStepSearch)
  }
  if (typeof s.autoMemory === 'boolean') {
    setAutoMemory(s.autoMemory)
  }
  if (s.worldbookMaxChars === 3000 || s.worldbookMaxChars === 6000 || s.worldbookMaxChars === 12000) {
    setWorldbookMaxChars(s.worldbookMaxChars)
  }
  if (s.defaultMode === 'chat' || s.defaultMode === 'world' || s.defaultMode === 'write') {
    setDefaultMode(s.defaultMode)
  }
  if (typeof s.contextWindowOverride === 'number' && [0, 1_000_000, 128_000, 64_000, 32_000].includes(s.contextWindowOverride)) {
    setContextWindowOverride(s.contextWindowOverride)
  }
  if (isObject(s.world)) {
    setWorldSettings({
      ...(s.world.outputStyle === 'narrative' || s.world.outputStyle === 'system' || s.world.outputStyle === 'hybrid'
        ? { outputStyle: s.world.outputStyle }
        : {}),
      ...(s.world.length === 'short' || s.world.length === 'medium' || s.world.length === 'long'
        ? { length: s.world.length }
        : {}),
    })
  }
  if (isObject(s.write) && typeof s.write.defaultTargetChars === 'number') {
    setWriteSettings({ defaultTargetChars: s.write.defaultTargetChars })
  }
  if (typeof s.siderCollapsed === 'boolean') {
    setSiderCollapsed(s.siderCollapsed)
  }
  if (typeof s.apiOrigin === 'string') {
    setApiOrigin(s.apiOrigin)
  }
  if (s.apiProvider === 'deepseek' || s.apiProvider === 'siliconflow' || s.apiProvider === 'openrouter' || s.apiProvider === 'custom') {
    setApiProvider(s.apiProvider)
  }
  if (typeof s.apiPath === 'string') {
    setApiPath(s.apiPath)
  }
  if (typeof s.worldbookChip === 'boolean') {
    setWorldbookChip(s.worldbookChip)
  }
  if (typeof s.worldbookEnabled === 'boolean') {
    setWorldbookEnabled(s.worldbookEnabled)
  }
  if (isObject(s.appearance)) {
    setAppearance(s.appearance as Partial<Appearance>)
  }
  if (isObject(s.location)) {
    setLocation(s.location as never)
  } else {
    setLocation(null)
  }
  if (Array.isArray(data.cards)) {
    setCards(data.cards as CharacterCard[])
  }
  if (Array.isArray(data.personas)) {
    setPersonas(data.personas as UserPersona[])
  }
  if (Array.isArray(data.worldbook)) {
    setWorldbook(data.worldbook as WorldbookEntry[])
  }
  if (isObject(s.roleplay)) {
    setRoleplay(s.roleplay as Partial<Roleplay>)
  }
}

/** 导入设置；API Key 和聊天记录不动。调用方负责二次确认。 */
export const importSettings = async (file: File) => {
  await applySettingsSnapshot(JSON.parse(await file.text()))
}
