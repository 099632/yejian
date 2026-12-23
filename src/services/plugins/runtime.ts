import type { AssistantMessage, Session } from '../chat/types.js'
import { replyContentChars } from '../chat/replyTarget.js'
import { applyCardRegex, type CardRegexRule } from './cardRegex.js'
import type { PluginId } from './registry.js'
import { usePluginStore } from './store.js'

/** 会话级绑定优先，其次全局开关；默认全关。 */
export const isPluginActive = (session: Session | undefined, id: PluginId) => {
  const bound = session?.pluginBindings?.[id]
  if (bound !== undefined) {
    return bound
  }
  return usePluginStore.getState().enabled[id] === true
}

const stripFence = (raw: string) =>
  raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```$/i, '')
    .trim()

/**
 * 从回复里提取 <UpdateVariable>{...}</UpdateVariable>，并返回去掉这些块的正文。
 * 解析失败时保留原块，避免静默吞掉内容。
 */
export const parseVariableUpdates = (text: string) => {
  const updates: Record<string, string | number | boolean> = {}
  let clean = text
  const re = /<UpdateVariable>\s*([\s\S]*?)\s*<\/UpdateVariable>/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    try {
      const parsed: unknown = JSON.parse(stripFence(match[1]))
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        continue
      }
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
          updates[key] = value
        }
      }
      clean = clean.replace(match[0], '')
    } catch {
      // 解析失败：保留原块，交给用户/调试面板看
    }
  }
  return { clean: clean.replace(/\n{3,}/g, '\n\n').trim(), updates }
}

/** 变量/正则在回复落盘前做后处理；不改状态，状态由调用方写回。 */
export const cleanReplyWithPlugins = (
  session: Session | undefined,
  reply: AssistantMessage,
  cardRegex: CardRegexRule[] = [],
  prefix?: AssistantMessage
) => {
  const variables = isPluginActive(session, 'variables')
  const regex = isPluginActive(session, 'regex')
  if (!variables && !regex) {
    return { reply, updates: {} as Record<string, string | number | boolean> }
  }
  const updates: Record<string, string | number | boolean> = {}
  const blocks = reply.blocks.map((block, index) => {
    if (block.type !== 'text' || block.isTemplate) {
      return block
    }
    const previous = prefix?.blocks[index]
    // 续写时只处理新增部分，避免把已替换过的正文再替换一遍
    const continuation =
      previous?.type === 'text' && block.text.startsWith(previous.text)
    let text = continuation ? block.text.slice(previous.text.length) : block.text
    if (variables) {
      const parsed = parseVariableUpdates(text)
      text = parsed.clean
      Object.assign(updates, parsed.updates)
    }
    if (regex) {
      // 卡自带正则优先，再做内置清理
      text = applyCardRegex(text, cardRegex, 'ai-output')
      text = applyCardRegex(text, cardRegex, 'display')
      text = text
        .replace(/<StatusPlaceHolder[^>]*>/gi, '')
        .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, '')
    }
    const nextText = continuation ? `${previous.text}${text}` : text
    return nextText === block.text ? block : { ...block, text: nextText }
  })
  return { reply: { ...reply, blocks }, updates }
}

/** 发送前把 {{getvar::key}} 换成当前会话变量；没开变量插件时原样保留。 */
export const applyUserMacros = (
  session: Session | undefined,
  text: string,
  cardRegex: CardRegexRule[] = []
) => {
  let result = text
  if (isPluginActive(session, 'variables')) {
    const variables = session?.variables ?? {}
    result = result.replace(/\{\{getvar::([^}:]+)\}\}/gi, (whole, key: string) => {
      const value = variables[key.trim()]
      return value === undefined ? whole : String(value)
    })
  }
  if (isPluginActive(session, 'regex')) {
    result = applyCardRegex(result, cardRegex, 'user-input')
  }
  return result
}

/** 只统计正文文本块，用于长文目标判断（口径与提示词一致：不含标点/空格）。 */
export const replyCharCount = (reply: AssistantMessage) => replyContentChars(reply)
