import { create } from 'zustand'
import {
  loadWorldbook,
  saveWorldbook,
  type WorldbookEntry,
} from '../../services/worldbook.js'

export const useWorldbook = create<{ entries: WorldbookEntry[] }>(() => ({
  entries: loadWorldbook(),
}))

export const setWorldbook = (entries: WorldbookEntry[]) => {
  saveWorldbook(entries)
  useWorldbook.setState({ entries })
}
