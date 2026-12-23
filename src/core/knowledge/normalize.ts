import type { StoryScope } from '../modes/types.js'
import {
  emptyKnowledgeSnapshot,
  knowledgeScopeKey,
  type KnowledgeAnchor,
  type KnowledgeAnchorType,
  type KnowledgeEvent,
  type KnowledgeFact,
  type KnowledgeSnapshot,
} from './types.js'

/**
 * 结构化记忆块：和检查点摘要同一次调用输出，代码解析后入库。
 * 解析失败只丢这一块，摘要照常写——不能因为结构化失败卡住整理。
 */
export type StructuredKnowledge = {
  facts: KnowledgeFact[]
  events: KnowledgeEvent[]
  anchors: KnowledgeAnchor[]
}

/** 单次整理最多接收的条目数；超出的直接丢，避免模型一次吐一大坨 */
const MAX_FACTS = 30
const MAX_EVENTS = 10
const MAX_ANCHORS = 10
const MAX_TEXT = 300
const MAX_NAME = 60

const clampText = (value: unknown, limit = MAX_TEXT): string => {
  if (typeof value !== 'string') {
    return ''
  }
  const text = value.trim()
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const idOf = (prefix: string, index: number, now: number) =>
  `${prefix}-${now.toString(36)}-${index}`

const recallId = (value: unknown): string | undefined => {
  const text = clampText(value, MAX_NAME)
  return text || undefined
}

const parseFact = (raw: unknown, scope: StoryScope, now: number, index: number): KnowledgeFact | null => {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const item = raw as Record<string, unknown>
  const subjectName = clampText(item.subjectName ?? item.subject, MAX_NAME)
  const predicate = clampText(item.predicate, MAX_NAME)
  const objectName = clampText(item.objectName ?? item.object, MAX_TEXT)
  if (!subjectName || !predicate || !objectName) {
    return null
  }
  return {
    id: idOf('fact', index, now),
    scope,
    subjectName,
    predicate,
    objectName,
    ...(clampText(item.validFrom, MAX_NAME) ? { validFrom: clampText(item.validFrom, MAX_NAME) } : {}),
    ...(clampText(item.validTo, MAX_NAME) ? { validTo: clampText(item.validTo, MAX_NAME) } : {}),
    ...(recallId(item.sourceRef) ? { sourceRef: recallId(item.sourceRef) } : {}),
    ...(Array.isArray(item.knownBy)
      ? {
          knownBy: item.knownBy
            .map((name) => clampText(name, MAX_NAME))
            .filter(Boolean)
            .slice(0, 12),
        }
      : {}),
    ...(typeof item.confidence === 'number' && Number.isFinite(item.confidence)
      ? { confidence: Math.min(1, Math.max(0, item.confidence)) }
      : {}),
    createdAt: now,
    updatedAt: now,
  }
}

const parseEvent = (raw: unknown, scope: StoryScope, now: number, index: number): KnowledgeEvent | null => {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const item = raw as Record<string, unknown>
  const summary = clampText(item.summary)
  if (!summary) {
    return null
  }
  const importance = item.importance === 3 ? 3 : item.importance === 2 ? 2 : 1
  return {
    id: idOf('event', index, now),
    scope,
    at: clampText(item.at, MAX_NAME) || '',
    participants: asArray(item.participants)
      .map((name) => clampText(name, MAX_NAME))
      .filter(Boolean)
      .slice(0, 12),
    witnesses: asArray(item.witnesses)
      .map((name) => clampText(name, MAX_NAME))
      .filter(Boolean)
      .slice(0, 12),
    summary,
    importance,
    ...(recallId(item.sourceRef) ? { sourceRef: recallId(item.sourceRef) } : {}),
    createdAt: now,
  }
}

const ANCHOR_TYPES: KnowledgeAnchorType[] = ['promise', 'secret', 'turning', 'foreshadow', 'pin']

const parseAnchor = (
  raw: unknown,
  scope: StoryScope,
  now: number,
  index: number
): KnowledgeAnchor | null => {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const item = raw as Record<string, unknown>
  const text = clampText(item.text)
  if (!text) {
    return null
  }
  const type = ANCHOR_TYPES.includes(item.type as KnowledgeAnchorType)
    ? (item.type as KnowledgeAnchorType)
    : 'pin'
  return {
    id: idOf('anchor', index, now),
    scope,
    type,
    text,
    pinned: item.pinned === true,
    resolved: item.resolved === true,
    createdAt: now,
    updatedAt: now,
  }
}

/** 从模型输出里拆出结构化块：支持 <knowledge>…</knowledge> 和 ```json 围栏 */
export const extractKnowledgeBlock = (
  text: string,
  scope?: StoryScope
): { cleaned: string; payload: StructuredKnowledge | null } => {
  const tagMatch = /<knowledge>([\s\S]*?)<\/knowledge>/i.exec(text)
  const fenceMatch = /```(?:json)?\s*\n?([\s\S]*?)```/i.exec(text)
  const match = tagMatch ?? fenceMatch
  if (!match) {
    return { cleaned: text, payload: null }
  }
  const cleaned = `${text.slice(0, match.index)}${text.slice(match.index + match[0].length)}`
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(match[1].trim())
  } catch {
    return { cleaned, payload: null }
  }
  if (!parsed || typeof parsed !== 'object') {
    return { cleaned, payload: null }
  }
  return {
    cleaned,
    payload: normalizeStructuredKnowledge(parsed as Record<string, unknown>, scope),
  }
}

/** 把任意 JSON 收成合法结构；空数组 / 全不合法的返回 null */
export const normalizeStructuredKnowledge = (
  raw: Record<string, unknown>,
  scope?: StoryScope
): StructuredKnowledge | null => {
  const now = Date.now()
  const fakeScope: StoryScope = scope ?? { kind: 'chat', id: 'unknown' }
  const facts = asArray(raw.facts)
    .map((item, index) => parseFact(item, fakeScope, now, index))
    .filter((item): item is KnowledgeFact => Boolean(item))
    .slice(0, MAX_FACTS)
  const events = asArray(raw.events)
    .map((item, index) => parseEvent(item, fakeScope, now, index))
    .filter((item): item is KnowledgeEvent => Boolean(item))
    .slice(0, MAX_EVENTS)
  const anchors = asArray(raw.anchors)
    .map((item, index) => parseAnchor(item, fakeScope, now, index))
    .filter((item): item is KnowledgeAnchor => Boolean(item))
    .slice(0, MAX_ANCHORS)
  if (facts.length === 0 && events.length === 0 && anchors.length === 0) {
    return null
  }
  return { facts, events, anchors }
}

const factKey = (fact: KnowledgeFact) =>
  `${fact.subjectName}|${fact.predicate}|${fact.objectName}`.toLowerCase()

const sameSubjectPredicate = (a: KnowledgeFact, b: KnowledgeFact) =>
  a.subjectName.toLowerCase() === b.subjectName.toLowerCase() &&
  a.predicate.toLowerCase() === b.predicate.toLowerCase()

/**
 * 合并进快照：
 * - 同一主谓宾不重复写；
 * - 同一主语+谓语但换了宾语：旧事实置 validTo，并记 invalidatedBy，保留历史；
 * - 锚点按 text 去重；事件不按内容去重（连续事件可能相同）。
 */
export const mergeKnowledge = (
  snapshot: KnowledgeSnapshot,
  payload: StructuredKnowledge,
  now = Date.now()
): KnowledgeSnapshot => {
  const facts = [...snapshot.facts]
  const known = new Set(facts.map(factKey))
  for (const fact of payload.facts) {
    const key = factKey(fact)
    if (known.has(key)) {
      continue
    }
    const superseded = facts.filter(
      (item) => !item.validTo && item.id !== fact.id && sameSubjectPredicate(item, fact)
    )
    for (const old of superseded) {
      const index = facts.findIndex((item) => item.id === old.id)
      if (index >= 0) {
        facts[index] = {
          ...old,
          validTo: fact.validFrom ?? new Date(now).toISOString(),
          invalidatedBy: fact.id,
          updatedAt: now,
        }
      }
    }
    facts.push(fact)
    known.add(key)
  }

  const anchors = [...snapshot.anchors]
  const anchorTexts = new Set(anchors.map((anchor) => anchor.text))
  for (const anchor of payload.anchors) {
    if (!anchorTexts.has(anchor.text)) {
      anchors.push(anchor)
      anchorTexts.add(anchor.text)
    }
  }

  const events = [...snapshot.events, ...payload.events]
  return {
    ...snapshot,
    facts,
    anchors,
    events,
    updatedAt: now,
  }
}

/** 把快照限制在可接受规模：太老的摘要优先丢，锚点永远保留 */
export const trimKnowledgeSnapshot = (
  snapshot: KnowledgeSnapshot,
  limits = { facts: 400, events: 300, summaries: 60, anchors: 200 }
): KnowledgeSnapshot => ({
  ...snapshot,
  facts: snapshot.facts.slice(-limits.facts),
  events: snapshot.events.slice(-limits.events),
  summaries: snapshot.summaries.slice(-limits.summaries),
  anchors: snapshot.anchors.slice(-limits.anchors),
})

export const emptyStructuredKnowledge = (): StructuredKnowledge => ({
  facts: [],
  events: [],
  anchors: [],
})

/** 导出：给备份/迁移用的纯数据 */
export const knowledgeExportPayload = (snapshot: KnowledgeSnapshot) => ({
  app: 'yejian',
  kind: 'knowledge',
  version: 1,
  exportedAt: new Date().toISOString(),
  scopeKey: knowledgeScopeKey(snapshot.scope),
  snapshot,
})

/** 导入：校验形状，坏数据返回 null，不抛错 */
export const parseKnowledgeExport = (raw: unknown): KnowledgeSnapshot | null => {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const data = raw as Record<string, unknown>
  if (data.kind !== 'knowledge' || data.version !== 1 || !data.snapshot) {
    return null
  }
  const snapshot = data.snapshot as Record<string, unknown>
  const scope = snapshot.scope as StoryScope | undefined
  if (!scope || typeof scope.kind !== 'string' || typeof scope.id !== 'string') {
    return null
  }
  const base = emptyKnowledgeSnapshot(scope)
  const payload = normalizeStructuredKnowledge(
    {
      facts: snapshot.facts,
      events: snapshot.events,
      anchors: snapshot.anchors,
    },
    scope
  )
  return payload ? { ...base, ...mergeKnowledge(base, payload) } : base
}
