import { loadCards, type CharacterCard } from './cards.js'
import { getClassicAppearance, normalizeClassicAppearance, setClassicAppearance, type ClassicAppearance } from './classicAppearance.js'
import { loadPersonas, type UserPersona } from './personas.js'
import { loadWorldbook, type WorldbookEntry } from './worldbook.js'
import {
  applyImportedApiSettings,
  setAppearance,
  setAutoMemory,
  setLocale,
  setLocation,
  setRoleplay,
  setSafety,
  setSearch,
  setSiderCollapsed,
  setThemePreference,
  setThinking,
  setThinkingEffort,
  setTtsVoice,
  setWorldbookChip,
  setWorldbookEnabled,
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
    autoMemory: boolean
    siderCollapsed: boolean
    apiOrigin: string
    apiProvider: string
    apiPath: string
    worldbookChip: boolean
    worldbookEnabled: boolean
    appearance: Appearance & { classicVisuals?: ClassicAppearance }
    roleplay: Roleplay
    location: unknown
  }
  cards: CharacterCard[]
  personas: UserPersona[]
  worldbook: WorldbookEntry[]
}

const snapshot = (): Snapshot => {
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
      autoMemory: state.autoMemory,
      siderCollapsed: state.siderCollapsed,
      apiOrigin: state.apiOrigin,
      apiProvider: state.apiProvider,
      apiPath: state.apiPath,
      worldbookChip: state.worldbookChip,
      worldbookEnabled: state.worldbookEnabled,
      appearance: { ...state.appearance, classicVisuals: getClassicAppearance() },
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
  const blob = new Blob([JSON.stringify(snapshot(), null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `yejian-settings-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

/** 导入设置；API Key 和聊天记录不动。调用方负责二次确认。 */
export const importSettings = async (file: File) => {
  const data: unknown = JSON.parse(await file.text())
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
  if (typeof s.autoMemory === 'boolean') {
    setAutoMemory(s.autoMemory)
  }
  if (typeof s.siderCollapsed === 'boolean') {
    setSiderCollapsed(s.siderCollapsed)
  }
  const provider = s.apiProvider
  applyImportedApiSettings({
    apiOrigin: typeof s.apiOrigin === 'string' ? s.apiOrigin : undefined,
    apiPath: typeof s.apiPath === 'string' ? s.apiPath : undefined,
    apiProvider: provider === 'deepseek' || provider === 'siliconflow' || provider === 'openrouter' || provider === 'custom'
      ? provider
      : undefined,
    model: typeof s.model === 'string' && s.model.trim() ? s.model : undefined,
    utilityModel: typeof s.utilityModel === 'string' && s.utilityModel.trim() ? s.utilityModel : undefined,
  })
  if (typeof s.worldbookChip === 'boolean') {
    setWorldbookChip(s.worldbookChip)
  }
  if (typeof s.worldbookEnabled === 'boolean') {
    setWorldbookEnabled(s.worldbookEnabled)
  }
  if (isObject(s.appearance)) {
    const { classicVisuals, ...appearance } = s.appearance
    setAppearance(appearance as Partial<Appearance>)
    if (isObject(classicVisuals)) {
      setClassicAppearance(normalizeClassicAppearance(classicVisuals))
    }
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
