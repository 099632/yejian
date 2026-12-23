import { create } from 'zustand'

/** 当前聊天是否可「回到最新」；悬浮球和底部按钮共用同一份状态。 */
type ScrollLatestState = {
  visible: boolean
  scrollToLatest: () => void
  set: (visible: boolean, scrollToLatest: () => void) => void
}

export const useScrollLatest = create<ScrollLatestState>((set) => ({
  visible: false,
  scrollToLatest: () => {},
  set: (visible, scrollToLatest) => set({ visible, scrollToLatest }),
}))
