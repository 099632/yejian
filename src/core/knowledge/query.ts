import {
  type KnowledgeEvent,
  type KnowledgeFact,
  type KnowledgeQuery,
  type KnowledgeSnapshot,
} from './types.js'

/**
 * 知识库检索：先把 scope 内的条目按关键词打分，再按「锚点 > 重要事件 > 事实」调权。
 * 不依赖向量模型；中文用 bigram，英文用单词，够覆盖日常剧情检索。
 */

export type KnowledgeHitKind = 'fact' | 'event' | 'anchor' | 'summary' | 'entity'

export type KnowledgeHit = {
  kind: KnowledgeHitKind
  id: string
  /** 拼给 prompt 的一行文本 */
  text: string
  score: number
  /** 命中条目的原对象，做面板/调试时用 */
  item: KnowledgeFact | KnowledgeEvent | KnowledgeSnapshot['anchors'][number] | KnowledgeSnapshot['summaries'][number] | KnowledgeSnapshot['entities'][number]
}

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/
const LATIN = /[a-z0-9]+/gi

/** 关键词切分：中文相邻两字成 bigram，英文/数字按词 */
export const tokenize = (text: string): string[] => {
  const tokens = new Set<string>()
  const normalized = text.toLowerCase()
  for (const match of normalized.matchAll(LATIN)) {
    if (match[0].length >= 2) {
      tokens.add(match[0])
    }
  }
  const chars = [...normalized.replace(/[^\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g, ' ')]
  for (let i = 0; i < chars.length - 1; i += 1) {
    const pair = `${chars[i]}${chars[i + 1]}`
    if (CJK.test(chars[i]) && CJK.test(chars[i + 1]) && !pair.includes(' ')) {
      tokens.add(pair)
    }
  }
  return [...tokens]
}

const factText = (fact: KnowledgeFact) =>
  `${fact.subjectName} ${fact.predicate} ${fact.objectName}`

const eventText = (event: KnowledgeEvent) =>
  `${event.at} ${event.participants.join(' ')} ${event.summary}`

const countMatches = (tokens: string[], haystack: string): number => {
  if (tokens.length === 0) {
    return 0
  }
  const lower = haystack.toLowerCase()
  let hits = 0
  for (const token of tokens) {
    if (lower.includes(token)) {
      hits += 1
    }
  }
  return hits
}

/**
 * 检索：query.text 为空时按“活动事实 + 锚点 + 重要事件”返回，供组装上下文兜底。
 * 结果按分数降序，同分按时间新到旧。
 */
export const searchKnowledge = (
  snapshot: KnowledgeSnapshot,
  query: KnowledgeQuery
): KnowledgeHit[] => {
  const tokens = query.text ? tokenize(query.text) : []
  const entityNames = new Set(
    (query.entityIds ?? [])
      .map((id) => snapshot.entities.find((entity) => entity.id === id)?.name)
      .filter((name): name is string => Boolean(name))
      .map((name) => name.toLowerCase())
  )
  const hits: KnowledgeHit[] = []

  for (const fact of snapshot.facts) {
    if (query.activeOnly && fact.validTo) {
      continue
    }
    if (entityNames.size > 0) {
      const related =
        entityNames.has(fact.subjectName.toLowerCase()) ||
        entityNames.has(fact.objectName.toLowerCase())
      if (!related) {
        continue
      }
    }
    const matches = tokens.length > 0 ? countMatches(tokens, factText(fact)) : 0
    if (tokens.length > 0 && matches === 0) {
      continue
    }
    hits.push({
      kind: 'fact',
      id: fact.id,
      text: `${fact.subjectName}｜${fact.predicate}｜${fact.objectName}`,
      score: matches * 2 + (fact.confidence ?? 0.8) + 1,
      item: fact,
    })
  }

  for (const anchor of snapshot.anchors) {
    if (anchor.resolved) {
      continue
    }
    const matches = tokens.length > 0 ? countMatches(tokens, anchor.text) : 0
    if (tokens.length > 0 && matches === 0) {
      continue
    }
    hits.push({
      kind: 'anchor',
      id: anchor.id,
      text: `${anchor.type}｜${anchor.text}`,
      score: matches * 2 + (anchor.pinned ? 3 : 1.5) + 2,
      item: anchor,
    })
  }

  for (const event of snapshot.events) {
    const matches = tokens.length > 0 ? countMatches(tokens, eventText(event)) : 0
    if (tokens.length > 0 && matches === 0) {
      continue
    }
    hits.push({
      kind: 'event',
      id: event.id,
      text: `${event.at ? `${event.at}｜` : ''}${event.summary}`,
      score: matches * 2 + event.importance * 1.2 + 1,
      item: event,
    })
  }

  for (const summary of snapshot.summaries) {
    const matches = tokens.length > 0 ? countMatches(tokens, summary.text) : 0
    if (tokens.length > 0 && matches === 0) {
      continue
    }
    hits.push({
      kind: 'summary',
      id: summary.id,
      text: summary.text,
      score: matches * 2 + Math.min(3, summary.heat) + 1,
      item: summary,
    })
  }

  for (const entity of snapshot.entities) {
    const haystack = `${entity.name} ${entity.aliases.join(' ')}`
    const matches = tokens.length > 0 ? countMatches(tokens, haystack) : 0
    if (tokens.length > 0 && matches === 0) {
      continue
    }
    hits.push({
      kind: 'entity',
      id: entity.id,
      text: entity.description ? `${entity.name}｜${entity.description}` : entity.name,
      score: matches * 2 + 1,
      item: entity,
    })
  }

  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, query.limit ?? 12)
}

/** 给 prompt 组装用：按预算拼成一段文本，超出条数/字数就截断 */
export const formatKnowledgeHits = (hits: KnowledgeHit[], maxChars = 1200): string => {
  const lines: string[] = []
  let used = 0
  for (const hit of hits) {
    const line = `- ${hit.text}`
    if (used + line.length > maxChars) {
      break
    }
    lines.push(line)
    used += line.length
  }
  return lines.join('\n')
}
