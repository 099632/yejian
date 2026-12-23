/**
 * 三层设置解析：应用默认 → 世界包/项目默认 → 本局覆盖。
 * 纯函数，不读写 localStorage，方便单测和「预览最终设置」。
 *
 * 用法（以文游为例）：
 *   resolveScopedSettings(appWorldDefaults, { pack: pack.settings, run: save.settings })
 * 后一层只覆盖真正给出的键，`undefined` 不覆盖前一层。
 */

export type SettingLayer = Record<string, unknown>

export type ScopedSettingLayers = {
  /** 应用级默认（设置 → 文游/写文） */
  app?: SettingLayer
  /** 世界包或写作项目自带的默认 */
  pack?: SettingLayer
  /** 本局保存里的临时覆盖 */
  run?: SettingLayer
}

const isPlainObject = (value: unknown): value is SettingLayer =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

/** 逐层浅合并：后层覆盖前层；undefined / 非对象跳过 */
export const mergeSettingLayers = (...layers: (SettingLayer | undefined)[]): SettingLayer => {
  const merged: SettingLayer = {}
  for (const layer of layers) {
    if (!isPlainObject(layer)) {
      continue
    }
    for (const [key, value] of Object.entries(layer)) {
      if (value !== undefined) {
        merged[key] = value
      }
    }
  }
  return merged
}

/** 以一份完整默认值为底，按三层合并出最终设置 */
export const resolveScopedSettings = <T extends SettingLayer>(
  defaults: T,
  layers: ScopedSettingLayers
): T => ({ ...defaults, ...mergeSettingLayers(layers.app, layers.pack, layers.run) })

/** 设置归属判断：本局里实际被覆盖过的键（用于「本局已改」标记） */
export const overriddenKeys = (layers: ScopedSettingLayers): string[] => {
  const keys = new Set<string>()
  for (const layer of [layers.pack, layers.run]) {
    if (!isPlainObject(layer)) {
      continue
    }
    for (const [key, value] of Object.entries(layer)) {
      if (value !== undefined) {
        keys.add(key)
      }
    }
  }
  return [...keys]
}
