import { create } from 'zustand'
import { useSettings } from '../../services/settings.js'

/** 设置弹窗的分组：通用 / 外观 / 关于 / 数据 */
export type SettingsSection =
  | 'general'
  | 'appearance'
  | 'language'
  | 'palette'
  | 'fonts'
  | 'beautify'
  | 'effects'
  | 'format'
  | 'packs'
  | 'floating'
  | 'memory'
  | 'cards'
  | 'persona'
  | 'world'
  | 'about'
  | 'api'
  | 'usage'
  | 'data'
  | 'trash'
  | 'importData'
  | 'storage'
  | 'guide'

/** 设置弹窗：侧边栏底部、没有 API Key 时的操作与 401 提示都可以打开；section 为打开时选中的分组 */
export const useSettingsDialog = create(() => ({
  open: false,
  request: 0,
  section: 'general' as SettingsSection,
}))

export const openSettings = (section: SettingsSection) =>
  useSettingsDialog.setState((state) => ({ open: true, section, request: state.request + 1 }))

export const closeSettings = () => useSettingsDialog.setState({ open: false })

/** 没有 API Key 时打开设置并选中 API Key 所在的「API 与供应商」，返回是否已有 Key */
export const ensureApiKey = () => {
  if (useSettings.getState().apiKey) {
    return true
  }
  openSettings('api')
  return false
}
