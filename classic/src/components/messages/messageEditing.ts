import { create } from 'zustand'

type MessageEditingState = {
  ids: Set<string>
  begin: (id: string) => void
  end: (id: string) => void
}

/** 正在原地编辑哪条消息；编辑时隐藏底部输入框，避免键盘把两个输入区一起顶起来。 */
export const useMessageEditing = create<MessageEditingState>((set) => ({
  ids: new Set(),
  begin: (id) =>
    set((state) => {
      if (state.ids.has(id)) {
        return state
      }
      const next = new Set(state.ids)
      next.add(id)
      return { ids: next }
    }),
  end: (id) =>
    set((state) => {
      if (!state.ids.has(id)) {
        return state
      }
      const next = new Set(state.ids)
      next.delete(id)
      return { ids: next }
    }),
}))
