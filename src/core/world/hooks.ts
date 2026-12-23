import type { WorldHook, WorldHookEffect, WorldPack, WorldState, WorldStoryFocus } from './types.js'

/**
 * 钩子引擎（纯函数）：按时间/时段/地点/flag/好感/概率判定是否触发，
 * 触发后应用确定性效果，并把结果交给叙述者。LLM 不参与判定。
 */

export const weekOf = (state: WorldState): number => Math.ceil(state.day / 7)

/**
 * 主线钩子：节点 id 以 main- 开头，或效果里写了 main.* flag。
 * 主线钩子是「剧情推进」，和日常事件分开判定——生活模式下不让它按日历自动跑。
 */
export const isMainlineHook = (hook: WorldHook): boolean =>
  hook.id.startsWith('main-') ||
  hook.effects.some((effect) => effect.op === 'flag' && effect.key.startsWith('main.'))

const matchTrigger = (state: WorldState, hook: WorldHook): boolean => {
  const trigger = hook.trigger
  const week = weekOf(state)
  if (trigger.week !== undefined && trigger.week !== week) {
    return false
  }
  if (trigger.minWeek !== undefined && week < trigger.minWeek) {
    return false
  }
  if (trigger.maxWeek !== undefined && week > trigger.maxWeek) {
    return false
  }
  if (trigger.slot !== undefined && trigger.slot !== state.slot) {
    return false
  }
  if (trigger.location !== undefined && trigger.location !== state.locationId) {
    return false
  }
  if (trigger.flag !== undefined && !state.flags[trigger.flag]) {
    return false
  }
  if (trigger.affinity) {
    const value = state.affinity[trigger.affinity.castId] ?? 0
    if (value < trigger.affinity.gte) {
      return false
    }
  }
  return true
}

const relationKey = (key: string) => key.replace(/^relations?\./, '')

export const applyEffect = (state: WorldState, effect: WorldHookEffect): WorldState => {
  const { op, key, value } = effect
  if (op === 'flag') {
    return { ...state, flags: { ...state.flags, [key]: true } }
  }
  if (op === 'unflag') {
    const flags = { ...state.flags }
    Reflect.deleteProperty(flags, key)
    return { ...state, flags }
  }
  if (key.startsWith('relation.')) {
    const id = relationKey(key)
    if (op === 'add' && typeof value === 'number') {
      return {
        ...state,
        relations: { ...state.relations, [id]: (state.relations[id] ?? 0) + value },
      }
    }
    if (op === 'set' && typeof value === 'number') {
      return {
        ...state,
        relations: { ...state.relations, [id]: value },
      }
    }
    return state
  }
  if (key.startsWith('affinity.')) {
    const id = key.slice('affinity.'.length)
    if (op === 'add' && typeof value === 'number') {
      return {
        ...state,
        affinity: { ...state.affinity, [id]: (state.affinity[id] ?? 0) + value },
      }
    }
    if (op === 'set' && typeof value === 'number') {
      return {
        ...state,
        affinity: { ...state.affinity, [id]: value },
      }
    }
    return state
  }
  if (op === 'add' && typeof value === 'number') {
    const current = state.flags[key]
    const base = typeof current === 'number' ? current : 0
    return { ...state, flags: { ...state.flags, [key]: base + value } }
  }
  if (op === 'set' && value !== undefined) {
    return { ...state, flags: { ...state.flags, [key]: value } }
  }
  return state
}

export type EvaluateHooksOptions = {
  random?: () => number
  /**
   * 叙事重心；不传 = 旧行为（全部钩子按条件触发）。
   * life：跳过主线钩子；balanced：主线最多 1 个/拍；mainline：按条件全部触发（上限 4）。
   */
  focus?: WorldStoryFocus
  /** 单拍最多结算几个钩子；不传 = 不限（旧行为） */
  maxTriggers?: number
}

const focusOptions: Record<
  WorldStoryFocus,
  { includeMainline: boolean; maxTriggers: number; maxMainline: number }
> = {
  // 生活优先：只留日常/课程/随机小事，主线不按日历自己跑
  life: { includeMainline: false, maxTriggers: 1, maxMainline: 0 },
  // 平衡：主线可以推进，但单拍最多 1 个主线节点 + 1 个日常事件
  balanced: { includeMainline: true, maxTriggers: 2, maxMainline: 1 },
  // 主线优先：保持旧行为，但也不让一拍堆超过 4 个事件
  mainline: { includeMainline: true, maxTriggers: 4, maxMainline: 4 },
}

/** 结算一轮钩子：返回触发列表与更新后的状态；once 钩子记 flag 防重复 */
export const evaluateHooks = (
  state: WorldState,
  pack: WorldPack,
  options: EvaluateHooksOptions | (() => number) = {}
): { state: WorldState; triggered: WorldHook[] } => {
  const normalized: EvaluateHooksOptions =
    typeof options === 'function' ? { random: options } : options
  const random = normalized.random ?? Math.random
  const focus = normalized.focus
  const focusRule = focus ? focusOptions[focus] : undefined
  const maxTriggers = normalized.maxTriggers ?? focusRule?.maxTriggers ?? Number.POSITIVE_INFINITY
  let next = state
  const triggered: WorldHook[] = []
  let mainlineCount = 0
  for (const hook of pack.hooks ?? []) {
    if (triggered.length >= maxTriggers) {
      break
    }
    if (hook.once && next.flags[`hook.${hook.id}`]) {
      continue
    }
    const mainline = isMainlineHook(hook)
    if (focusRule && mainline) {
      if (!focusRule.includeMainline || mainlineCount >= focusRule.maxMainline) {
        continue
      }
    }
    if (!matchTrigger(next, hook)) {
      continue
    }
    if (hook.trigger.chance !== undefined && random() >= hook.trigger.chance) {
      continue
    }
    triggered.push(hook)
    if (mainline) {
      mainlineCount += 1
    }
    for (const effect of hook.effects) {
      next = applyEffect(next, effect)
    }
    if (hook.once) {
      next = { ...next, flags: { ...next.flags, [`hook.${hook.id}`]: true } }
    }
  }
  return { state: next, triggered }
}

/** 给叙述 prompt 用：把本拍触发的钩子整理成一段文字 */
export const formatTriggeredHooks = (hooks: WorldHook[]): string =>
  hooks
    .map((hook) => {
      const text = hook.narrative.llmBrief ?? hook.narrative.brief
      return `- ${hook.title}：${text}`
    })
    .join('\n')
