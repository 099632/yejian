import type { WorldLogEntry, WorldPack } from './types.js'

export type ChatSeed = {
  role: 'user' | 'assistant'
  content: string
}

/**
 * 把对戏消息压成文游日志：
 * - user → 玩家行动；
 * - assistant → NPC 叙述；
 * - 都放在第 1 天早上、世界包第一个地点，后续由玩家/导演推进。
 */
export const worldLogFromChat = (
  messages: ChatSeed[],
  locationId: string,
  maxEntries = 200
): WorldLogEntry[] => {
  const entries: WorldLogEntry[] = []
  for (const [index, message] of messages.entries()) {
    const text = message.content.trim()
    if (!text) {
      continue
    }
    entries.push({
      turn: index,
      day: 1,
      slot: 'morning',
      locationId,
      kind: message.role === 'user' ? 'player' : 'npc',
      text,
    })
  }
  return entries.slice(-Math.max(1, maxEntries))
}

/** 只用于展示：日志里最后一条文本 */
export const lastWorldLogText = (log: WorldLogEntry[]): string => log.at(-1)?.text ?? ''

/** 世界包第一个可用地点；空包返回空字符串 */
export const defaultLocationOf = (pack: WorldPack): string => pack.locations[0]?.id ?? ''
