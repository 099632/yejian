import { create } from 'zustand'
import { useSettings } from './settings.js'
import { fetchBalance, type BalanceResponse } from './api/balance.js'

type BalanceState = {
  data: BalanceResponse | null
  loading: boolean
  error: boolean
  load: (apiKey: string) => void
}

let request: AbortController | null = null

/** 当前连接的余额，切换卡片时清空，忽略迟到的旧连接结果。 */
export const useBalance = create<BalanceState>((set) => ({
  data: null,
  loading: false,
  error: false,
  load: (apiKey) => {
    request?.abort()
    if (!apiKey) {
      request = null
      set({ data: null, loading: false, error: false })
      return
    }
    const controller = new AbortController()
    request = controller
    set({ loading: true, error: false })
    void fetchBalance(apiKey, controller.signal)
      .then((data) => {
        if (request === controller) {
          set({ data, loading: false, error: false })
        }
      })
      .catch(() => {
        if (request === controller) {
          set({ loading: false, error: true })
        }
      })
  },
}))

useSettings.subscribe((state, previous) => {
  if (state.apiConnectionRevision !== previous.apiConnectionRevision) {
    useBalance.getState().load('')
  }
})
