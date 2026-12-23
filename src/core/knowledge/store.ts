import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { StoryScope } from '../modes/types.js'
import { mergeKnowledge, trimKnowledgeSnapshot, type StructuredKnowledge } from './normalize.js'
import {
  emptyKnowledgeSnapshot,
  knowledgeScopeKey,
  type KnowledgeAnchor,
  type KnowledgeEntity,
  type KnowledgeEpisode,
  type KnowledgeEvent,
  type KnowledgeFact,
  type KnowledgeSnapshot,
  type KnowledgeSummary,
} from './types.js'

/**
 * 知识库存储：独立 IndexedDB（`yejian-knowledge`），不动聊天库的 DB_VERSION。
 * 每个 scope 一份完整快照；写入走「读整份 → 合并 → 截断 → 整份写回」，
 * 量级在万条以内够用，也方便导入导出与回滚。
 *
 * 所有读取都强制带 scope，避免跨会话/跨模式串数据。
 */

const DB_NAME = 'yejian-knowledge'
const DB_VERSION = 1

type Scoped<T> = T & { scopeKey: string }

type ScopeMeta = {
  key: string
  kind: StoryScope['kind']
  id: string
  title?: string
  updatedAt: number
}

interface KnowledgeDB extends DBSchema {
  scopes: { key: string; value: ScopeMeta }
  entities: { key: string; value: Scoped<KnowledgeEntity>; indexes: { byScope: string } }
  facts: { key: string; value: Scoped<KnowledgeFact>; indexes: { byScope: string } }
  events: { key: string; value: Scoped<KnowledgeEvent>; indexes: { byScope: string } }
  anchors: { key: string; value: Scoped<KnowledgeAnchor>; indexes: { byScope: string } }
  summaries: { key: string; value: Scoped<KnowledgeSummary>; indexes: { byScope: string } }
  episodes: { key: string; value: Scoped<KnowledgeEpisode>; indexes: { byScope: string } }
}

const TABLES = ['entities', 'facts', 'events', 'anchors', 'summaries', 'episodes'] as const
const ALL_STORES = [...TABLES, 'scopes'] as const
type Table = (typeof TABLES)[number]

let dbPromise: Promise<IDBPDatabase<KnowledgeDB>> | null = null

const getDb = () => {
  dbPromise ??= openDB<KnowledgeDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('scopes')) {
        db.createObjectStore('scopes', { keyPath: 'key' })
      }
      for (const table of TABLES) {
        if (!db.objectStoreNames.contains(table)) {
          const store = db.createObjectStore(table, { keyPath: 'id' })
          store.createIndex('byScope', 'scopeKey')
        }
      }
    },
  })
  return dbPromise
}

const withScopeKey = <T extends { id: string }>(item: T, scopeKey: string): Scoped<T> => ({
  ...item,
  scopeKey,
})

const stripScopeKey = <T>(item: T & { scopeKey?: string }): T => {
  const rest = { ...item }
  delete rest.scopeKey
  return rest
}

const loadTable = async <T extends { id: string }>(
  table: Table,
  scopeKey: string
): Promise<T[]> => {
  const db = await getDb()
  const rows = await db.getAllFromIndex(table, 'byScope', scopeKey)
  return (rows as unknown as (T & { scopeKey: string })[]).map((row) => stripScopeKey<T>(row))
}

/** 读一个 scope 的完整快照；没有数据时返回空快照（不报错） */
export const loadKnowledgeSnapshot = async (scope: StoryScope): Promise<KnowledgeSnapshot> => {
  const scopeKey = knowledgeScopeKey(scope)
  const [entities, facts, events, anchors, summaries, episodes] = await Promise.all([
    loadTable<KnowledgeEntity>('entities', scopeKey),
    loadTable<KnowledgeFact>('facts', scopeKey),
    loadTable<KnowledgeEvent>('events', scopeKey),
    loadTable<KnowledgeAnchor>('anchors', scopeKey),
    loadTable<KnowledgeSummary>('summaries', scopeKey),
    loadTable<KnowledgeEpisode>('episodes', scopeKey),
  ])
  return {
    ...emptyKnowledgeSnapshot(scope),
    entities,
    facts,
    events,
    anchors,
    summaries,
    episodes,
    updatedAt: Date.now(),
  }
}

/** 整份覆盖写入；原 scope 的旧数据先清掉 */
export const saveKnowledgeSnapshot = async (snapshot: KnowledgeSnapshot): Promise<void> => {
  const db = await getDb()
  const scopeKey = knowledgeScopeKey(snapshot.scope)
  const store: Record<Table, { id: string }[]> = {
    facts: snapshot.facts,
    events: snapshot.events,
    anchors: snapshot.anchors,
    summaries: snapshot.summaries,
    entities: snapshot.entities,
    episodes: snapshot.episodes,
  }
  const tx = db.transaction(ALL_STORES, 'readwrite')
  for (const table of TABLES) {
    const keys = await tx.objectStore(table).index('byScope').getAllKeys(scopeKey)
    for (const key of keys) {
      await tx.objectStore(table).delete(key)
    }
  }
  for (const table of TABLES) {
    for (const item of store[table]) {
      await tx.objectStore(table).put(withScopeKey(item, scopeKey) as never)
    }
  }
  await tx.objectStore('scopes').put({
    key: scopeKey,
    kind: snapshot.scope.kind,
    id: snapshot.scope.id,
    updatedAt: snapshot.updatedAt,
  })
  await tx.done
}

/** 合并一批结构化记忆：读 → 合并 → 截断 → 写回 */
export const addKnowledgeMemory = async (
  scope: StoryScope,
  payload: StructuredKnowledge
): Promise<KnowledgeSnapshot> => {
  const snapshot = await loadKnowledgeSnapshot(scope)
  const merged = trimKnowledgeSnapshot(mergeKnowledge(snapshot, payload))
  await saveKnowledgeSnapshot(merged)
  return merged
}

export const deleteKnowledgeScope = async (scope: StoryScope): Promise<void> => {
  const db = await getDb()
  const scopeKey = knowledgeScopeKey(scope)
  const tx = db.transaction(ALL_STORES, 'readwrite')
  for (const table of TABLES) {
    const keys = await tx.objectStore(table).index('byScope').getAllKeys(scopeKey)
    for (const key of keys) {
      await tx.objectStore(table).delete(key)
    }
  }
  await tx.objectStore('scopes').delete(scopeKey)
  await tx.done
}

export const listKnowledgeScopes = async (): Promise<ScopeMeta[]> => {
  const db = await getDb()
  return (await db.getAll('scopes')).sort((a, b) => b.updatedAt - a.updatedAt)
}

export const knowledgeCount = async (
  scope: StoryScope
): Promise<{ facts: number; events: number; anchors: number }> => {
  const snapshot = await loadKnowledgeSnapshot(scope)
  return {
    facts: snapshot.facts.length,
    events: snapshot.events.length,
    anchors: snapshot.anchors.length,
  }
}

/** 会话删除时级联清理；世界/项目删除同理 */
export const knowledgeScopeOfSession = (sessionId: string): StoryScope => ({
  kind: 'chat',
  id: sessionId,
})
