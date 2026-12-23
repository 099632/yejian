import { create } from 'zustand'

export type SearchJumpTarget = { sessionId: string; messageId: string; nonce: number }

type SearchJumpState = {
  target: SearchJumpTarget | null
  jump: (sessionId: string, messageId: string) => void
  clear: () => void
}

/** 搜索结果点「跳到消息」的临时目标；MessageList 消费后清空。 */
export const useSearchJump = create<SearchJumpState>((set) => ({
  target: null,
  jump: (sessionId, messageId) =>
    set({ target: { sessionId, messageId, nonce: Date.now() } }),
  clear: () => set({ target: null }),
}))
