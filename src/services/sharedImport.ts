import { create } from 'zustand'

type SharedImportState = {
  file: File | null
  setFile: (file: File | null) => void
  take: () => File | null
}

/** PWA 分享目标把 ZIP 暂存到 Cache，页面启动后交给导入弹窗 */
export const useSharedImport = create<SharedImportState>((set, get) => ({
  file: null,
  setFile: (file) => set({ file }),
  take: () => {
    const file = get().file
    if (file) {
      set({ file: null })
    }
    return file
  },
}))
