import { create } from 'zustand'
import type { MessageParam } from '../api/types.js'
import type { WorldbookMatch } from '../worldbook.js'

export type PromptSnapshot = {
  sessionId: string
  /** 最终 system（含群聊反应等临时段） */
  system: string
  segments: { id: string; order: number; text: string; tokens: number }[]
  messages: MessageParam[]
  latestReminder?: string
  worldbook: string
  worldbookMatches: WorldbookMatch[]
  worldbookUsedChars: number
  worldbookSkipped: number
  foldedRounds: number
  activeRounds: number
  at: number
}

type PromptDebugState = {
  bySession: Record<string, PromptSnapshot | undefined>
  open: boolean
  save: (snapshot: PromptSnapshot) => void
  clear: (sessionId: string) => void
  openPanel: () => void
  closePanel: () => void
}

/** 最近一次真实请求的快照；预览和真实请求同源，避免“预览一套、发送另一套”。 */
export const usePromptDebug = create<PromptDebugState>((set) => ({
  bySession: {},
  open: false,
  save: (snapshot) =>
    set((state) => ({ bySession: { ...state.bySession, [snapshot.sessionId]: snapshot } })),
  clear: (sessionId) =>
    set((state) => ({ bySession: { ...state.bySession, [sessionId]: undefined } })),
  openPanel: () => set({ open: true }),
  closePanel: () => set({ open: false }),
}))

export const openPromptPanel = () => usePromptDebug.setState({ open: true })
export const closePromptPanel = () => usePromptDebug.setState({ open: false })
