import type { Locale } from '../settings.js'

/** 内置插件的能力标识；声明式插件以后可复用这些能力名。 */
export type PluginId = 'variables' | 'status-bar' | 'regex'

export type PluginPermission =
  | 'variables:read'
  | 'variables:write'
  | 'chat:read'
  | 'generate'
  | 'ui:slot'

export type PluginManifest = {
  id: PluginId
  version: string
  name: Record<Locale, string>
  description: Record<Locale, string>
  permissions: PluginPermission[]
  /** 默认关闭：用户显式打开，或导入卡声明需要时由用户确认开启 */
  defaultEnabled: boolean
}

/**
 * 内置能力：只列真正有实现的。世界书/记忆/作者注是基础功能，不再重复挂成「插件」。
 * 全部默认关（朗读除外），后续声明式插件包按同一套 id/权限挂进来。
 */
export const BUILTIN_PLUGINS: PluginManifest[] = [
  {
    id: 'variables',
    version: '1.0.0',
    name: { 'zh-CN': '变量 / MVU', 'en-US': 'Variables / MVU' },
    description: {
      'zh-CN': '解析回复里的 <UpdateVariable> 或 {{getvar}}，维护当前会话的变量。',
      'en-US': 'Parses <UpdateVariable> or {{getvar}} in replies and keeps per-session variables.',
    },
    permissions: ['variables:read', 'variables:write', 'chat:read'],
    defaultEnabled: false,
  },
  {
    id: 'status-bar',
    version: '1.0.0',
    name: { 'zh-CN': '状态栏', 'en-US': 'Status bar' },
    description: {
      'zh-CN': '把变量渲染成消息下方的状态栏（安全 HTML 子集，不执行脚本）。',
      'en-US': 'Renders variables as a status bar under messages (safe HTML subset, no scripts).',
    },
    permissions: ['variables:read', 'ui:slot'],
    defaultEnabled: false,
  },
  {
    id: 'regex',
    version: '1.0.0',
    name: { 'zh-CN': '正则脚本', 'en-US': 'Regex scripts' },
    description: {
      'zh-CN': '在发送前、显示前对文本做正则替换；带超时保护。',
      'en-US': 'Applies regex replacements before sending or displaying; guarded by timeouts.',
    },
    permissions: ['chat:read'],
    defaultEnabled: false,
  },

]

export const pluginById = (id: PluginId) => BUILTIN_PLUGINS.find((plugin) => plugin.id === id)
