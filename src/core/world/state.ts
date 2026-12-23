import type { StoryScope } from '../modes/types.js'
import {
  TIME_SLOTS,
  type TimeSlot,
  type WorldCheckpoint,
  type WorldLogEntry,
  type WorldPack,
  type WorldState,
} from './types.js'

/**
 * 文游状态机（纯函数）：时间推进、移动、在场、日志。
 * 这些是代码判定，不经过 LLM；叙述器只读结果。
 */

export const createWorldState = (
  scope: StoryScope,
  pack: WorldPack,
  options: {
    locationId?: string
    present?: string[]
    now?: number
    role?: 'protagonist' | 'observer'
  } = {}
): WorldState => ({
  version: 1,
  scope,
  packId: pack.id,
  role: options.role ?? pack.defaultRole ?? 'protagonist',
  turn: 0,
  day: 1,
  slot: 'morning',
  locationId: options.locationId ?? '',
  present: options.present ?? [],
  affinity: {},
  relations: {},
  flags: {},
  log: [],
  offscreenLog: [],
  digest: '',
  history: [],
  checkpoints: [],
})

const nextSlot = (slot: TimeSlot): { slot: TimeSlot; dayDelta: 0 | 1 } => {
  const index = TIME_SLOTS.indexOf(slot)
  const next = index + 1
  if (next >= TIME_SLOTS.length) {
    return { slot: TIME_SLOTS[0], dayDelta: 1 }
  }
  return { slot: TIME_SLOTS[next], dayDelta: 0 }
}

/** 推进时间：按世界包 timeUnit，slot 走一个时段，day 走一天 */
export const advanceWorldTime = (state: WorldState, pack: WorldPack): WorldState => {
  if (pack.rules.timeUnit === 'day') {
    return { ...state, day: state.day + 1 }
  }
  const { slot, dayDelta } = nextSlot(state.slot)
  return { ...state, slot, day: state.day + dayDelta }
}

export const moveToLocation = (state: WorldState, locationId: string): WorldState => ({
  ...state,
  locationId,
})

export const setPresent = (state: WorldState, present: string[]): WorldState => ({
  ...state,
  present: [...new Set(present)],
})

export const appendWorldLog = (
  state: WorldState,
  entry: Omit<WorldLogEntry, 'turn' | 'day' | 'slot' | 'locationId'> &
    Partial<Pick<WorldLogEntry, 'turn' | 'day' | 'slot' | 'locationId'>>
): WorldState => ({
  ...state,
  log: [
    ...state.log,
    {
      turn: entry.turn ?? state.turn,
      day: entry.day ?? state.day,
      slot: entry.slot ?? state.slot,
      locationId: entry.locationId ?? state.locationId,
      kind: entry.kind,
      text: entry.text,
    },
  ].slice(-500),
})

/**
 * 一次完整回合：记输入 →（可选）推进时间 → 记日志；turn 自增。
 * advance=false 表示这一拍停在原时间（玩家想在一个时段里多待一会儿）。
 */
export const endTurn = (
  state: WorldState,
  pack: WorldPack,
  input: string,
  options: { advance?: boolean } = {}
): WorldState => {
  const logged = appendWorldLog(
    { ...state, history: [...state.history, { turn: state.turn + 1, input }].slice(-200) },
    { kind: 'player', text: input }
  )
  if (options.advance === false) {
    return { ...logged, turn: logged.turn + 1 }
  }
  const advanced = advanceWorldTime(logged, pack)
  return { ...advanced, turn: advanced.turn + 1 }
}

export const addRelation = (
  state: WorldState,
  aId: string,
  bId: string,
  delta: number
): WorldState => {
  const key = `${aId}|${bId}`
  return {
    ...state,
    relations: { ...state.relations, [key]: (state.relations[key] ?? 0) + delta },
  }
}

export const addAffinity = (state: WorldState, npcId: string, delta: number): WorldState => ({
  ...state,
  affinity: { ...state.affinity, [npcId]: (state.affinity[npcId] ?? 0) + delta },
})

const SLOT_LABEL: Record<TimeSlot, string> = {
  morning: '早上',
  afternoon: '下午',
  evening: '傍晚',
  night: '夜晚',
}

/** 给叙述 prompt 用的一行时钟：第 X 天 · 下午 · 地点 */
export const worldClockLabel = (
  state: WorldState,
  locationName?: (id: string) => string | undefined
): string => {
  const place = locationName?.(state.locationId) ?? state.locationId
  return `第 ${state.day} 天 · ${SLOT_LABEL[state.slot]}${place ? ` · ${place}` : ''}`
}

/** 状态快照：给存档/调试面板看，不直接塞 prompt */
export const summarizeWorldState = (state: WorldState): string =>
  [
    `回合 ${state.turn}`,
    worldClockLabel(state),
    state.present.length > 0 ? `在场：${state.present.join('、')}` : '在场：无人',
    Object.keys(state.flags).length > 0
      ? `状态：${Object.entries(state.flags)
          .map(([key, value]) => `${key}=${String(value)}`)
          .join('，')}`
      : '',
  ]
    .filter(Boolean)
    .join('｜')

/** 拍完时留一张快照：只存标量 + 日志/历史长度，回档时按长度截断 */
export const snapshotCheckpoint = (state: WorldState): WorldCheckpoint => ({
  turn: state.turn,
  day: state.day,
  slot: state.slot,
  locationId: state.locationId,
  present: [...state.present],
  affinity: { ...state.affinity },
  relations: { ...state.relations },
  flags: { ...state.flags },
  logLength: state.log.length,
  historyLength: state.history.length,
})

/** 回档到某一拍：状态字段还原，日志和历史按快照长度截断 */
export const restoreCheckpoint = (state: WorldState, checkpoint: WorldCheckpoint): WorldState => ({
  ...state,
  turn: checkpoint.turn,
  day: checkpoint.day,
  slot: checkpoint.slot,
  locationId: checkpoint.locationId,
  present: [...checkpoint.present],
  affinity: { ...checkpoint.affinity },
  relations: { ...checkpoint.relations },
  flags: { ...checkpoint.flags },
  log: state.log.slice(0, checkpoint.logLength),
  history: state.history.slice(0, checkpoint.historyLength),
  checkpoints: (state.checkpoints ?? []).filter((item) => item.turn <= checkpoint.turn),
})
