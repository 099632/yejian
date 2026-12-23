import { create } from 'zustand'
import {
  loadWorldbook,
  saveWorldbook,
  withBookAvatar,
  type WorldbookEntry,
} from '../../services/worldbook.js'

export const useWorldbook = create<{ entries: WorldbookEntry[] }>(() => ({
  entries: loadWorldbook(),
}))

export const setWorldbook = (entries: WorldbookEntry[]) => {
  saveWorldbook(entries)
  useWorldbook.setState({ entries })
}

/** 设置/移除某本世界书的头像（同一本书的所有条目共用） */
export const setWorldbookBookAvatar = (bookId: string, avatar: string | null) => {
  setWorldbook(withBookAvatar(useWorldbook.getState().entries, bookId, avatar))
}
