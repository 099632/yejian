import { create } from 'zustand'
import type { Session } from '../../services/chat/types.js'

/** 撤销窗口：删除后顶部提示固定显示 10 秒 */
export const MESSAGE_UNDO_WINDOW_MS = 10_000

export type MessageDeleteUndo = {
  sessionId: string
  /** 删除前的整段会话快照（不可变对象，删除会生成新会话，不会改到它） */
  snapshot: Session
  count: number
}

/**
 * 批量删除的撤销快照放在组件外：切会话、组件重建（断点切换/抽屉开关）都不会丢，
 * 之前放在 MessageList 的 ref 里，一旦重建就点不动撤销。
 */
type MessageUndoState = {
  pending: MessageDeleteUndo | null
  /** 记下一次撤销窗口；到期自动释放快照 */
  arm: (pending: MessageDeleteUndo) => void
  clear: () => void
}

let timer = 0

export const useMessageUndo = create<MessageUndoState>((set) => ({
  pending: null,
  arm: (pending) => {
    window.clearTimeout(timer)
    set({ pending })
    timer = window.setTimeout(() => set({ pending: null }), MESSAGE_UNDO_WINDOW_MS)
  },
  clear: () => {
    window.clearTimeout(timer)
    set({ pending: null })
  },
}))
