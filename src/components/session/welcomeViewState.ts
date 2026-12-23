import { create } from 'zustand'

/** 欢迎页的二级入口：世界库 / 作品库；null 表示正常欢迎页 */
type WelcomeView = 'world' | 'write' | null

export const useWelcomeView = create<{ view: WelcomeView; setView: (view: WelcomeView) => void }>(
  (set) => ({
    view: null,
    setView: (view) => set({ view }),
  })
)
