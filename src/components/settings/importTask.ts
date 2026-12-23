import { create } from 'zustand'

export type ImportTaskPhase = 'idle' | 'scanning' | 'importing' | 'done' | 'error'

type ImportTaskState = {
  phase: ImportTaskPhase
  done: number
  total?: number
  files: number
  bytesDone: number
  bytesTotal: number
  message?: string
  collapsed: boolean
  beginScan: () => void
  beginImport: (total: number) => void
  report: (next: {
    done: number
    total?: number
    files: number
    bytesDone?: number
    bytesTotal?: number
  }) => void
  finish: (count: number) => void
  fail: (message: string) => void
  hide: () => void
  setCollapsed: (collapsed: boolean) => void
}

export const useImportTask = create<ImportTaskState>((set) => ({
  phase: 'idle',
  done: 0,
  files: 0,
  bytesDone: 0,
  bytesTotal: 0,
  collapsed: false,
  beginScan: () =>
    set({
      phase: 'scanning',
      done: 0,
      total: undefined,
      files: 0,
      bytesDone: 0,
      bytesTotal: 0,
      message: undefined,
      collapsed: false,
    }),
  beginImport: (total) =>
    set({
      phase: 'importing',
      done: 0,
      total,
      files: 0,
      bytesDone: 0,
      bytesTotal: 0,
      message: undefined,
      collapsed: false,
    }),
  report: (next) =>
    set((state) => ({
      ...state,
      done: next.done,
      total: next.total,
      files: next.files,
      bytesDone: next.bytesDone ?? state.bytesDone,
      bytesTotal: next.bytesTotal ?? state.bytesTotal,
    })),
  finish: (count) =>
    set({
      phase: 'done',
      done: count,
      total: count,
      message: undefined,
      collapsed: false,
    }),
  fail: (message) => set({ phase: 'error', message, collapsed: false }),
  hide: () => set({ phase: 'idle', message: undefined }),
  setCollapsed: (collapsed) => set({ collapsed }),
}))
