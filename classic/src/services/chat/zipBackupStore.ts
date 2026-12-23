/** 本机多份 ZIP 备份：独立 IndexedDB，网页版和 APK 都能用；不依赖原生桥。 */
export type ZipBackupInfo = {
  id: string
  name: string
  size: number
  createdAt: number
}

const DB_NAME = 'yejian-zip-backups'
const STORE = 'zips'
const MAX_KEEP = 3

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' })
        store.createIndex('createdAt', 'createdAt')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('zip-db'))
  })

const txDone = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('zip-tx'))
    transaction.onabort = () => reject(transaction.error ?? new Error('zip-abort'))
  })

export const listZipBackups = async (): Promise<ZipBackupInfo[]> => {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readonly')
    const rows = await new Promise<ZipBackupInfo[]>((resolve, reject) => {
      const request = tx.objectStore(STORE).getAll()
      request.onsuccess = () => resolve((request.result as ZipBackupInfo[]) ?? [])
      request.onerror = () => reject(request.error)
    })
    await txDone(tx)
    db.close()
    return rows.sort((left, right) => right.createdAt - left.createdAt)
  } catch {
    return []
  }
}

export const saveZipBackupBlob = async (
  name: string,
  blob: Blob
): Promise<{ info: ZipBackupInfo; removed: ZipBackupInfo[] }> => {
  const db = await openDb()
  const id = `zip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  const info: ZipBackupInfo = { id, name, size: blob.size, createdAt: Date.now() }
  const write = db.transaction(STORE, 'readwrite')
  write.objectStore(STORE).put({ ...info, blob })
  await txDone(write)

  const existing = await new Promise<ZipBackupInfo[]>((resolve, reject) => {
    const read = db.transaction(STORE, 'readonly')
    const request = read.objectStore(STORE).getAll()
    request.onsuccess = () => resolve((request.result as ZipBackupInfo[]) ?? [])
    request.onerror = () => reject(request.error)
  })
  const stale = existing.sort((left, right) => right.createdAt - left.createdAt).slice(MAX_KEEP)
  if (stale.length > 0) {
    const drop = db.transaction(STORE, 'readwrite')
    for (const item of stale) {
      drop.objectStore(STORE).delete(item.id)
    }
    await txDone(drop)
  }
  db.close()
  return { info, removed: stale }
}

export const readZipBackupBlob = async (id: string): Promise<Blob | null> => {
  try {
    const db = await openDb()
    const tx = db.transaction(STORE, 'readonly')
    const record = await new Promise<{ blob?: Blob } | undefined>((resolve, reject) => {
      const request = tx.objectStore(STORE).get(id)
      request.onsuccess = () => resolve(request.result as { blob?: Blob } | undefined)
      request.onerror = () => reject(request.error)
    })
    await txDone(tx)
    db.close()
    return record?.blob ?? null
  } catch {
    return null
  }
}

export const deleteZipBackup = async (id: string): Promise<void> => {
  const db = await openDb()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).delete(id)
  await txDone(tx)
  db.close()
}
