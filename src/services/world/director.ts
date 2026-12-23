import { endTurn, moveToLocation, setPresent } from '../../core/world/state.js'
import type { WorldHook, WorldPack, WorldState, WorldStoryFocus } from '../../core/world/types.js'
import { evaluateHooks, isMainlineHook } from '../../core/world/hooks.js'
import {
  mergeOffscreenLog,
  offscreenLines,
  presentAtLocation,
  scheduleLocationOf,
} from '../../core/world/schedule.js'

/**
 * 导演（代码判定）：MVP 先做确定性部分——识别“去某地/上课/找人”的移动、把在场换成本地点的 NPC、
 * 推进时间、记录日志。数值结算、钩子触发、离屏 LOD 后续在这个文件里补，绝不交给 LLM。
 */

export type DirectorResult = {
  state: WorldState
  /** 给叙述者看的代码判定结果 */
  notes: string[]
  /** 本拍触发的钩子（代码判定，不靠 LLM） */
  hooks: WorldHook[]
}

export type DirectorOptions = {
  advance?: boolean
  /** 叙事重心：life 不自动跑主线，balanced 只跑「玩家走到那」的主线，mainline 保持旧行为 */
  focus?: WorldStoryFocus
  /** 单拍最多触发几个钩子；不传按重心默认值 */
  maxHooks?: number
}

const MOVE_PATTERN = /(?:去|前往|走到|进入|回到|离开到|来)([^\s，。！？,.!?]{1,20})/

/** 地点名去掉通用后缀后的「核心名」，用来吃下「去上魔咒课」这类说法 */
const LOCATION_SUFFIXES = [
  '教室',
  '地下室',
  '温室',
  '塔',
  '球场',
  '湖畔',
  '边缘',
  '走廊',
  '小屋',
  '棚屋',
  '更衣室',
  '浴室',
  '办公室',
  '储藏室',
  '陈列室',
]

const coreLocationName = (name: string): string | undefined => {
  for (const suffix of LOCATION_SUFFIXES) {
    if (name.endsWith(suffix) && name.length - suffix.length >= 2) {
      return name.slice(0, -suffix.length)
    }
  }
  return undefined
}

/** 「魔咒课教室」→「魔咒课」；用来识别「这节上什么课」 */
const courseOfLocation = (name: string): string | undefined => /^(.{2,8}课)/.exec(name)?.[1]

/** 活动名去掉动词前缀：「上魔咒课」→「魔咒课」 */
const coreActivityName = (title: string): string | undefined =>
  /^(?:去|上|参加|加入|练|打|看|听)(.{2,20})$/.exec(title)?.[1]

export const matchLocation = (
  pack: WorldPack,
  input: string,
  state?: Pick<WorldState, 'slot'>
): string | undefined => {
  // 1. 地点全名直接出现
  const direct = pack.locations.find((location) => input.includes(location.name))
  if (direct) {
    return direct.id
  }
  // 2. 说「去上课」：按课程名匹配教室（魔咒课 / 魔药课）
  const course = pack.locations.find((location) => {
    const subject = courseOfLocation(location.name)
    return Boolean(subject && input.includes(subject))
  })
  if (course) {
    return course.id
  }
  // 3. 世界包里的活动（「上魔咒课」「去图书馆复习」「夜宵」）
  const activity = (pack.activities ?? []).find((item) => {
    if (!item.location) {
      return false
    }
    if (input.includes(item.title)) {
      return true
    }
    const core = coreActivityName(item.title)
    return Boolean(core && core.length >= 2 && input.includes(core))
  })
  if (activity?.location) {
    return activity.location
  }
  // 4. 「去找诺拉」：按 NPC 当前时段的排班地点移动
  if (state) {
    const wantsPerson = /(找|见|去和|去跟|去找|去拜访|拜访|陪|跟着)/.test(input)
    if (wantsPerson) {
      const member = pack.cast.find((item) => {
        if (item.enabled === false) {
          return false
        }
        // 全名可能带「·」：玩家通常只叫「诺拉」「林赛」
        const names = [item.name, ...item.name.split(/[·・]/)].filter((name) => name.length >= 2)
        return names.some((name) => input.includes(name))
      })
      const target = member ? (scheduleLocationOf(member, state.slot) ?? member.home) : undefined
      if (target) {
        return target
      }
    }
  }
  // 5. 核心名（「魔咒课教室」→「魔咒课」）：取最长命中，同长视为歧义不移动
  let best: { id: string; length: number } | undefined
  let tie = false
  for (const location of pack.locations) {
    const core = coreLocationName(location.name)
    if (!core || !input.includes(core)) {
      continue
    }
    if (!best || core.length > best.length) {
      best = { id: location.id, length: core.length }
      tie = false
    } else if (core.length === best.length && location.id !== best.id) {
      tie = true
    }
  }
  if (best && !tie) {
    return best.id
  }
  // 6. 最后的模糊匹配：「去 X」且 X 是地名的一部分
  const move = MOVE_PATTERN.exec(input)
  if (!move) {
    return undefined
  }
  const target = move[1]
  const fuzzy = pack.locations.find(
    (location) => location.name.includes(target) || target.includes(location.name)
  )
  return fuzzy?.id
}

export const directTurn = (
  state: WorldState,
  pack: WorldPack,
  input: string,
  options: DirectorOptions = {}
): DirectorResult => {
  const notes: string[] = []
  let next = state
  const locationId = matchLocation(pack, input, state)
  if (locationId && locationId !== next.locationId) {
    const place = pack.locations.find((location) => location.id === locationId)?.name ?? locationId
    next = moveToLocation(next, locationId)
    next = setPresent(next, presentAtLocation(pack, next, locationId))
    notes.push(`玩家移动到：${place}`)
  }
  next = endTurn(next, pack, input, { advance: options.advance })
  // 时间推进后按新时段重算在场（换时段会换班）
  next = setPresent(next, presentAtLocation(pack, next, next.locationId))
  next = mergeOffscreenLog(next, offscreenLines(pack, next))
  const evaluated = evaluateHooks(next, pack, {
    focus: options.focus ?? 'life',
    ...(options.maxHooks !== undefined ? { maxTriggers: options.maxHooks } : {}),
  })
  for (const hook of evaluated.triggered) {
    notes.push(`触发${isMainlineHook(hook) ? '主线' : '事件'}：${hook.title}`)
  }
  return { state: evaluated.state, notes, hooks: evaluated.triggered }
}
