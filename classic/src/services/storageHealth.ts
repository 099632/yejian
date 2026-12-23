/** 存储持久化：降低系统因为空间紧张自动清理 IndexedDB 的概率。 */
export type PersistState = 'granted' | 'denied' | 'unsupported'

const read = async (): Promise<PersistState> => {
  try {
    const storage = navigator.storage
    if (!storage?.persist) {
      return 'unsupported'
    }
    return (await storage.persisted?.()) ? 'granted' : 'denied'
  } catch {
    return 'unsupported'
  }
}

/** 启动时申请一次；已持久化则直接返回。 */
export const ensurePersistentStorage = async (): Promise<PersistState> => {
  const current = await read()
  if (current === 'granted' || current === 'unsupported') {
    return current
  }
  try {
    const granted = await navigator.storage.persist()
    return granted ? 'granted' : 'denied'
  } catch {
    return 'unsupported'
  }
}

export const readPersistState = (): Promise<PersistState> => read()
