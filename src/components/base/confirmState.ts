import { create } from 'zustand'

export type ConfirmRequest = {
  /** 弹窗标题 */
  title: string
  /** 补充说明（危险后果） */
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  /** true（默认）= 危险红色按钮；false = 普通主色 */
  danger?: boolean
}

type ConfirmState = {
  request: (ConfirmRequest & { resolve: (value: boolean) => void }) | null
  ask: (request: ConfirmRequest) => Promise<boolean>
  settle: (value: boolean) => void
}

/** 全局二次确认：任意地方 `await confirm({...})`，由挂在 App 上的 ConfirmDialog 渲染 */
export const useConfirm = create<ConfirmState>((set, get) => ({
  request: null,
  ask: (request) =>
    new Promise<boolean>((resolve) => {
      // 已有弹窗时先按取消结算，避免 resolve 丢失
      const current = get().request
      if (current) {
        current.resolve(false)
      }
      set({ request: { ...request, resolve } })
    }),
  settle: (value) => {
    get().request?.resolve(value)
    set({ request: null })
  },
}))

/** 便捷函数：`if (!(await confirm({...}))) return` */
export const confirm = (request: ConfirmRequest) => useConfirm.getState().ask(request)
