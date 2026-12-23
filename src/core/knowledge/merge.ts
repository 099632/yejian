import type {
  KnowledgeAnchor,
  KnowledgeAnchorType,
  KnowledgeEvent,
  KnowledgeFact,
  KnowledgeSnapshot,
} from './types.js'
import type { StoryScope } from '../modes/types.js'

/** 模型抽取的结构；字段都可空，方便容错 */
export type KnowledgeExtraction = {
  facts?: Array<{
    subject?: string
    predicate?: string
    object?: string
    confidence?: number
  }>
  anchors?: Array<{ type?: string; text?: string }>
  events?: Array<{ summary?: string; participants?: string[]; importance?: number }>
}

const ANCHOR_TYPES: KnowledgeAnchorType[] = ['promise', 'secret', 'turning', 'foreshadow', 'pin']

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const uid = (prefix: string, index: number) =>
  `${prefix}-${Date.now().toString(36)}-${index.toString(36)}`

/** 合并抽取结果：同主谓宾/同锚点文本/同事件摘要不重复写入 */
export const mergeKnowledgeExtraction = (
  snapshot: KnowledgeSnapshot,
  extraction: KnowledgeExtraction,
  scope: StoryScope,
  sourceRef: string,
  now = Date.now()
): KnowledgeSnapshot => {
  const facts: KnowledgeFact[] = [...snapshot.facts]
  const anchors: KnowledgeAnchor[] = [...snapshot.anchors]
  const events: KnowledgeEvent[] = [...snapshot.events]

  const factKeys = new Set(
    facts.map((item) => `${item.subjectName}|${item.predicate}|${item.objectName}`)
  )
  for (const [index, item] of (extraction.facts ?? []).entries()) {
    const subject = text(item.subject)
    const predicate = text(item.predicate)
    const object = text(item.object)
    if (!subject || !predicate || !object) {
      continue
    }
    const key = `${subject}|${predicate}|${object}`
    if (factKeys.has(key)) {
      continue
    }
    factKeys.add(key)
    facts.push({
      id: uid('fact', index),
      scope,
      subjectName: subject,
      predicate,
      objectName: object,
      confidence:
        typeof item.confidence === 'number' ? Math.max(0, Math.min(1, item.confidence)) : 0.7,
      sourceRef,
      createdAt: now,
      updatedAt: now,
    })
  }

  const anchorTexts = new Set(anchors.map((item) => item.text))
  for (const [index, item] of (extraction.anchors ?? []).entries()) {
    const value = text(item.text)
    if (!value || anchorTexts.has(value)) {
      continue
    }
    anchorTexts.add(value)
    const type = ANCHOR_TYPES.includes(item.type as KnowledgeAnchorType)
      ? (item.type as KnowledgeAnchorType)
      : 'pin'
    anchors.push({
      id: uid('anchor', index),
      scope,
      type,
      text: value,
      pinned: type === 'promise' || type === 'secret',
      resolved: false,
      createdAt: now,
      updatedAt: now,
    })
  }

  const eventTexts = new Set(events.map((item) => item.summary))
  for (const [index, item] of (extraction.events ?? []).entries()) {
    const summary = text(item.summary)
    if (!summary || eventTexts.has(summary)) {
      continue
    }
    eventTexts.add(summary)
    events.push({
      id: uid('event', index),
      scope,
      at: '',
      participants: (item.participants ?? []).map(text).filter(Boolean),
      witnesses: [],
      summary,
      importance: item.importance === 1 || item.importance === 3 ? item.importance : 2,
      sourceRef,
      createdAt: now,
    })
  }

  return {
    ...snapshot,
    facts: facts.slice(-200),
    anchors: anchors.slice(-100),
    events: events.slice(-200),
    updatedAt: now,
  }
}
