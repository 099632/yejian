import { create } from 'zustand'
import type { MessageParam } from '../api/types.js'
import type { WorldbookMatch, WorldbookSkip } from '../worldbook.js'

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
  worldbookSkippedDetails?: WorldbookSkip[]
  foldedRounds: number
  activeRounds: number
  at: number
}

type PromptDebugState = {
  bySession: Record<string, PromptSnapshot | undefined>
  save: (snapshot: PromptSnapshot) => void
  clear: (sessionId: string) => void
}

/** 最近一次真实请求的快照，仅供诊断信息使用，不向用户展示。 */
export const usePromptDebug = create<PromptDebugState>((set) => ({
  bySession: {},
  save: (snapshot) =>
    set((state) => ({ bySession: { ...state.bySession, [snapshot.sessionId]: snapshot } })),
  clear: (sessionId) =>
    set((state) => ({ bySession: { ...state.bySession, [sessionId]: undefined } })),
}))
