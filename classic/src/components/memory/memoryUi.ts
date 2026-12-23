import { create } from 'zustand'
type MemoryUiState = {
  open: boolean
}

export const useMemoryUi = create<MemoryUiState>(() => ({ open: false }))

export const openMemoryPanel = () => useMemoryUi.setState({ open: true })
export const closeMemoryPanel = () => useMemoryUi.setState({ open: false })
