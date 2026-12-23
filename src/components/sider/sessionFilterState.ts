import { create } from 'zustand'
import type { ModeId } from '../../core/modes/types.js'

export type SessionFilter = 'all' | ModeId

const STORAGE_KEY = 'yejian:session-filter'

const isValid = (value: unknown): value is SessionFilter =>
  value === 'all' || value === 'chat' || value === 'world' || value === 'write'

const load = (): SessionFilter => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (isValid(raw)) {
      return raw
    }
  } catch {
    // 隐私模式/受限 WebView：读不到就用全部
  }
  return 'all'
}

/** 侧边栏「全部/对戏/漫游/执笔」筛选：关掉抽屉、重开应用都保持上次的选择 */
export const useSessionFilter = create<{
  filter: SessionFilter
  setFilter: (filter: SessionFilter) => void
}>((set) => ({
  filter: load(),
  setFilter: (filter) => {
    try {
      localStorage.setItem(STORAGE_KEY, filter)
    } catch {
      // 存不了就只在本会话里记住
    }
    set({ filter })
  },
}))
