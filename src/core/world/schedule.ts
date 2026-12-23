import type { WorldCastMember, WorldPack, WorldState } from './types.js'

/**
 * 日程/在场结算（纯函数）：按 NPC 的 schedule 判断某个时段它应该在哪。
 * 玩家到达某地时，在场 = 该时段排班在这的 NPC；离屏 NPC 只产出一行摘要（LOD），不烧 LLM。
 */

export const scheduleLocationOf = (
  member: WorldCastMember,
  slot: WorldState['slot']
): string | undefined => member.schedule?.find((entry) => entry.at === slot)?.locationId

/** 某个地点在当前时段的在场 NPC id */
export const presentAtLocation = (
  pack: WorldPack,
  state: WorldState,
  locationId: string
): string[] =>
  pack.cast
    .filter((member) => member.enabled !== false)
    .filter((member) => {
      const scheduled = scheduleLocationOf(member, state.slot)
      if (scheduled) {
        return scheduled === locationId
      }
      return member.home === locationId
    })
    .map((member) => member.id)

/** 离屏 LOD：不在玩家所在地的 NPC，给一行「谁在哪」——不调用 LLM */
export const offscreenLines = (pack: WorldPack, state: WorldState): string[] =>
  pack.cast
    .filter((member) => member.enabled !== false)
    .filter((member) => !state.present.includes(member.id))
    .map((member) => {
      const locationId = scheduleLocationOf(member, state.slot) ?? member.home
      if (!locationId) {
        return ''
      }
      const name = pack.locations.find((location) => location.id === locationId)?.name ?? locationId
      return `${member.name} 在 ${name}`
    })
    .filter(Boolean)
    .slice(0, 20)

/** 把离屏摘要并入状态：去重、只留最近 100 行 */
export const mergeOffscreenLog = (state: WorldState, lines: string[]): WorldState => {
  if (lines.length === 0) {
    return state
  }
  return { ...state, offscreenLog: [...state.offscreenLog, ...lines].slice(-100) }
}
