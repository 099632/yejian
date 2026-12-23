import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { WriteChapter, WriteProject } from '../../core/write/types.js'

/** 写文存储：独立 IndexedDB（`yejian-write`）；章节按项目索引 */
const DB_NAME = 'yejian-write'
const DB_VERSION = 1

interface WriteDB extends DBSchema {
  projects: { key: string; value: WriteProject; indexes: { byUpdated: number } }
  chapters: {
    key: string
    value: WriteChapter
    indexes: { byProject: string; byIndex: [string, number] }
  }
}

let dbPromise: Promise<IDBPDatabase<WriteDB>> | null = null

const getDb = () => {
  dbPromise ??= openDB<WriteDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('projects')) {
        const projects = db.createObjectStore('projects', { keyPath: 'id' })
        projects.createIndex('byUpdated', 'updatedAt')
      }
      if (!db.objectStoreNames.contains('chapters')) {
        const chapters = db.createObjectStore('chapters', { keyPath: 'id' })
        chapters.createIndex('byProject', 'projectId')
        chapters.createIndex('byIndex', ['projectId', 'index'])
      }
    },
  })
  return dbPromise
}

export const listProjects = async (): Promise<WriteProject[]> =>
  (await (await getDb()).getAll('projects')).sort((a, b) => b.updatedAt - a.updatedAt)

export const loadProject = async (id: string): Promise<WriteProject | undefined> =>
  (await (await getDb()).get('projects', id))

export const saveProject = async (project: WriteProject): Promise<void> => {
  const existing = await loadProject(project.id)
  await (await getDb()).put('projects', {
    ...project,
    createdAt: existing?.createdAt ?? project.createdAt,
    updatedAt: Date.now(),
  })
}

export const deleteProject = async (id: string): Promise<void> => {
  const db = await getDb()
  const tx = db.transaction(['projects', 'chapters'], 'readwrite')
  await tx.objectStore('projects').delete(id)
  const keys = await tx.objectStore('chapters').index('byProject').getAllKeys(id)
  for (const key of keys) {
    await tx.objectStore('chapters').delete(key)
  }
  await tx.done
}

export const listChapters = async (projectId: string): Promise<WriteChapter[]> => {
  const chapters = await (await getDb()).getAllFromIndex('chapters', 'byProject', projectId)
  return chapters.sort((a, b) => a.index - b.index)
}

export const saveChapter = async (chapter: WriteChapter): Promise<void> => {
  await (await getDb()).put('chapters', { ...chapter, updatedAt: Date.now() })
}

export const deleteChapter = async (id: string): Promise<void> => {
  await (await getDb()).delete('chapters', id)
}
