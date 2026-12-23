import type { WorldHook, WorldPack } from '../../core/world/types.js'
import { validateWorldPack } from '../../core/world/pack.js'
import { runStreamText } from '../ai/streamText.js'

/** AI 编剧：按世界包现有设定生成一条 flag 串联的主线草案，不直接写库 */
import { buildMainlinePrompt } from '../../core/world/mainlinePrompt.js'

export { buildMainlinePrompt }

const parse = (reply: string): unknown => {
  const start = reply.indexOf('[')
  const end = reply.lastIndexOf(']')
  if (start === -1 || end <= start) {
    return null
  }
  try {
    return JSON.parse(reply.slice(start, end + 1))
  } catch {
    return null
  }
}

/** 生成并校验；校验失败不返回半成品 */
export const generateMainline = async (
  pack: WorldPack,
  count: number
): Promise<{ hooks: WorldHook[]; errors: string[] }> => {
  const prompt = buildMainlinePrompt(pack, count)
  const { text } = await runStreamText({
    system: prompt.system,
    user: prompt.user,
    maxTokens: 8192,
  })
  const raw = parse(text)
  if (!Array.isArray(raw)) {
    return { hooks: [], errors: ['AI 没有返回主线 JSON 数组'] }
  }
  const hooks = raw.filter(
    (item): item is WorldHook =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof (item as Record<string, unknown>).id === 'string' &&
      typeof (item as Record<string, unknown>).title === 'string'
  )
  if (hooks.length === 0) {
    return { hooks: [], errors: ['AI 返回的主线为空'] }
  }
  const result = validateWorldPack({
    ...pack,
    hooks: [...(pack.hooks ?? []), ...hooks],
  })
  if (!result.ok) {
    return { hooks: [], errors: result.errors }
  }
  return { hooks, errors: [] }
}
