import { create } from 'zustand'
import { BUILTIN_PLUGINS, type PluginId } from './registry.js'

const STORAGE_KEY = 'yejian:plugins'

type PluginState = {
  enabled: Record<string, boolean>
  toggle: (id: PluginId, enabled: boolean) => void
  enableMany: (ids: PluginId[]) => void
  disableAll: () => void
}

/** 清单里的默认值：只有明确 defaultEnabled 的（如朗读）默认开启，其余默认关 */
const defaults = (): Record<string, boolean> =>
  Object.fromEntries(
    BUILTIN_PLUGINS.filter((plugin) => plugin.defaultEnabled).map((plugin) => [plugin.id, true])
  )

const read = (): Record<string, boolean> => {
  const result = defaults()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return result
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return result
    }
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'boolean') {
        result[key] = value
      }
    }
    return result
  } catch {
    return result
  }
}

const write = (enabled: Record<string, boolean>) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(enabled))
  } catch {
    // 存储失败不阻塞使用；下次启动会回到默认（全关）
  }
}

/**
 * 插件开关：默认全关。只有用户手动打开，或导入卡声明需要、用户确认后才打开。
 * 后续会话级绑定会覆盖这里；当前先做全局开关。
 */
export const usePluginStore = create<PluginState>((set, get) => ({
  enabled: read(),
  toggle: (id, enabled) => {
    // 明确写 true/false：删 key 会回落到默认值，朗读这类默认开的就关不掉了
    const next = { ...get().enabled, [id]: enabled }
    write(next)
    set({ enabled: next })
  },
  enableMany: (ids) => {
    const next = { ...get().enabled }
    for (const id of ids) {
      next[id] = true
    }
    write(next)
    set({ enabled: next })
  },
  disableAll: () => {
    const next = Object.fromEntries(BUILTIN_PLUGINS.map((plugin) => [plugin.id, false]))
    write(next)
    set({ enabled: next })
  },
}))

export const isPluginEnabled = (id: PluginId) => usePluginStore.getState().enabled[id] === true
