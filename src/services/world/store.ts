import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { WorldPack, WorldSave } from '../../core/world/types.js'

/**
 * 文游存储：独立 IndexedDB（`yejian-world`），不写聊天库。
 * - packs：导入的世界包（静态）
 * - saves：一局存档（WorldState 落库）
 */

const DB_NAME = 'yejian-world'
const DB_VERSION = 1

export type StoredWorldPack = {
  id: string
  pack: WorldPack
  importedAt: number
  updatedAt: number
}

interface WorldDB extends DBSchema {
  packs: { key: string; value: StoredWorldPack }
  saves: { key: string; value: WorldSave; indexes: { byPack: string; byUpdated: number } }
}

let dbPromise: Promise<IDBPDatabase<WorldDB>> | null = null

const getDb = () => {
  dbPromise ??= openDB<WorldDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('packs')) {
        db.createObjectStore('packs', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('saves')) {
        const saves = db.createObjectStore('saves', { keyPath: 'id' })
        saves.createIndex('byPack', 'packId')
        saves.createIndex('byUpdated', 'updatedAt')
      }
    },
  })
  return dbPromise
}

export const listPacks = async (): Promise<StoredWorldPack[]> =>
  (await (await getDb()).getAll('packs')).sort((a, b) => b.updatedAt - a.updatedAt)

export const loadPack = async (id: string): Promise<WorldPack | undefined> =>
  (await (await getDb()).get('packs', id))?.pack

export const savePack = async (pack: WorldPack): Promise<void> => {
  const db = await getDb()
  const existing = await db.get('packs', pack.id)
  await db.put('packs', {
    id: pack.id,
    pack,
    importedAt: existing?.importedAt ?? Date.now(),
    updatedAt: Date.now(),
  })
}

export const deletePack = async (id: string): Promise<void> => {
  const db = await getDb()
  const tx = db.transaction(['packs', 'saves'], 'readwrite')
  await tx.objectStore('packs').delete(id)
  const saveKeys = await tx.objectStore('saves').index('byPack').getAllKeys(id)
  for (const key of saveKeys) {
    await tx.objectStore('saves').delete(key)
  }
  await tx.done
}

export const listSaves = async (packId?: string): Promise<WorldSave[]> => {
  const db = await getDb()
  const saves = packId
    ? await db.getAllFromIndex('saves', 'byPack', packId)
    : await db.getAll('saves')
  return saves.sort((a, b) => b.updatedAt - a.updatedAt)
}

export const loadSave = async (id: string): Promise<WorldSave | undefined> =>
  (await (await getDb()).get('saves', id))

export const saveSave = async (save: WorldSave): Promise<void> => {
  await (await getDb()).put('saves', { ...save, updatedAt: Date.now() })
}

export const deleteSave = async (id: string): Promise<void> => {
  await (await getDb()).delete('saves', id)
}
