import type { ModeDefinition, ModeId } from './types.js'

/**
 * 模式注册表：所有入口（侧栏、设置、记忆库 scope、导入导出）都从这里取模式，
 * 不允许在 UI 里散落 `if (mode === 'world')`。
 */
const registry = new Map<ModeId, ModeDefinition>()

export const registerMode = (mode: ModeDefinition) => {
  registry.set(mode.id, mode)
}

export const getMode = (id: ModeId): ModeDefinition | undefined => registry.get(id)

export const listModes = (): ModeDefinition[] => [...registry.values()]

/** 已接运行时的模式；UI 只显示这些 */
export const availableModes = (): ModeDefinition[] =>
  listModes().filter((mode) => mode.available)

export const DEFAULT_MODE: ModeId = 'chat'

/** 模式与存储命名空间的映射：按模式找它该读写哪张表 */
export const storageOf = (id: ModeId) => getMode(id)?.storage

// 三个模式先全部登记：world / write 还没接运行时，available=false 只占位。
// 接运行时只需要改 available 并补各自的 runtime，不用改 UI 的取数方式。

registerMode({
  id: 'chat',
  labelKey: 'modeChat',
  scopeKind: 'chat',
  capabilities: {
    input: 'chat',
    advancesTime: false,
    hasDirector: false,
    longForm: 'none',
    truth: 'messages',
  },
  storage: 'sessions',
  settingsNamespace: 'chat',
  available: true,
})

registerMode({
  id: 'world',
  labelKey: 'modeWorld',
  scopeKind: 'world',
  capabilities: {
    input: 'action',
    advancesTime: true,
    hasDirector: true,
    longForm: 'scene',
    truth: 'worldState',
  },
  storage: 'worldSaves',
  settingsNamespace: 'world',
  available: true,
})

registerMode({
  id: 'write',
  labelKey: 'modeWrite',
  scopeKind: 'project',
  capabilities: {
    input: 'outline',
    advancesTime: false,
    hasDirector: false,
    longForm: 'chapter',
    truth: 'manuscript',
  },
  storage: 'projects',
  settingsNamespace: 'write',
  available: true,
})
