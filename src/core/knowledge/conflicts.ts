import type { KnowledgeFact } from './types.js'

/**
 * 事实冲突：同一「主体 + 谓词」同时存在两个不同客体，且都还在有效期里。
 * 例：`真一郎 | 关系 | 旧识` 与 `真一郎 | 关系 | 决裂` 同时 active。
 *
 * 只做检测不做裁决：谁对由用户决定，或者调用方按 updatedAt 取最新。
 */
export type FactConflict = {
  key: string
  subjectName: string
  predicate: string
  facts: KnowledgeFact[]
  /** 按 updatedAt 从新到旧排序后的第一个（默认推荐保留的那个） */
  latestId: string
}

const active = (fact: KnowledgeFact) => !fact.validTo

export const findFactConflicts = (facts: KnowledgeFact[]): FactConflict[] => {
  const groups = new Map<string, KnowledgeFact[]>()
  for (const fact of facts) {
    if (!active(fact)) {
      continue
    }
    const key = `${fact.subjectName}\u0000${fact.predicate}`
    const list = groups.get(key)
    if (list) {
      list.push(fact)
    } else {
      groups.set(key, [fact])
    }
  }
  const conflicts: FactConflict[] = []
  for (const [key, list] of groups) {
    const objects = new Set(list.map((fact) => fact.objectName))
    if (objects.size <= 1) {
      continue
    }
    const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt)
    conflicts.push({
      key,
      subjectName: sorted[0].subjectName,
      predicate: sorted[0].predicate,
      facts: sorted,
      latestId: sorted[0].id,
    })
  }
  return conflicts.sort((a, b) => b.facts.length - a.facts.length)
}

/** 把冲突里除 keepId 之外的旧事实标为失效（写 validTo + invalidatedBy）。 */
export const invalidateConflict = (
  facts: KnowledgeFact[],
  conflict: FactConflict,
  keepId: string,
  now = Date.now()
): KnowledgeFact[] => {
  const keep = conflict.facts.find((fact) => fact.id === keepId)
  const targets = new Set(conflict.facts.filter((fact) => fact.id !== keepId).map((fact) => fact.id))
  return facts.map((fact) =>
    targets.has(fact.id)
      ? {
          ...fact,
          validTo: new Date(now).toISOString(),
          invalidatedBy: keep?.id ?? keepId,
          updatedAt: now,
        }
      : fact
  )
}

/** 手动把一条事实标为失效（用户说「这条记错了」）。 */
export const invalidateFact = (
  facts: KnowledgeFact[],
  factId: string,
  now = Date.now()
): KnowledgeFact[] =>
  facts.map((fact) =>
    fact.id === factId
      ? { ...fact, validTo: new Date(now).toISOString(), invalidatedBy: 'user', updatedAt: now }
      : fact
  )
