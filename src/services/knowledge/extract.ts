import type { StoryScope } from '../../core/modes/types.js'
import { mergeKnowledgeExtraction, type KnowledgeExtraction } from '../../core/knowledge/merge.js'
import { loadKnowledgeSnapshot, saveKnowledgeSnapshot } from '../../core/knowledge/store.js'
import { runStreamText } from '../ai/streamText.js'

const SYSTEM = `你是故事记忆整理器。从给定文本里抽取三类可长期使用的信息，只输出 JSON，不要解释、不要 markdown 代码块：
{
  "facts": [{ "subject": "谁/什么", "predicate": "关系或状态", "object": "对象", "confidence": 0.0-1.0 }],
  "anchors": [{ "type": "promise|secret|turning|foreshadow|pin", "text": "一句话" }],
  "events": [{ "summary": "一句话事件", "participants": ["名字"], "importance": 1|2|3 }]
}
规则：
- 只抽文本里明确写出、或极强暗示的事实；不要编造，不要把推测写成事实。
- facts 最多 8 条，anchors 最多 5 条，events 最多 5 条。
- 人物用文本里的名字；没有名字就用身份代称。
- 没有可抽的就返回空数组。`

const parse = (reply: string): KnowledgeExtraction | null => {
  const start = reply.indexOf('{')
  const end = reply.lastIndexOf('}')
  if (start === -1 || end <= start) {
    return null
  }
  try {
    return JSON.parse(reply.slice(start, end + 1)) as KnowledgeExtraction
  } catch {
    return null
  }
}

/** 从世界叙述/章节正文里自动抽 facts/anchors/events，写进对应 scope 的知识库 */
export const extractKnowledgeFromText = async ({
  scope,
  text,
  sourceRef,
}: {
  scope: StoryScope
  text: string
  sourceRef: string
}): Promise<number> => {
  const input = text.trim()
  if (input.length < 40) {
    return 0
  }
  try {
    const { text: reply } = await runStreamText({
      system: SYSTEM,
      user: `来源：${sourceRef}\n\n${input.slice(-8000)}`,
      maxTokens: 1200,
    })
    const extraction = parse(reply)
    if (!extraction) {
      return 0
    }
    const snapshot = await loadKnowledgeSnapshot(scope)
    const next = mergeKnowledgeExtraction(snapshot, extraction, scope, sourceRef)
    const added =
      next.facts.length -
      snapshot.facts.length +
      next.anchors.length -
      snapshot.anchors.length +
      next.events.length -
      snapshot.events.length
    if (added <= 0) {
      return 0
    }
    await saveKnowledgeSnapshot(next)
    return added
  } catch {
    return 0
  }
}
