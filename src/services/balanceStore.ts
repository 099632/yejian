import { create } from 'zustand'
import { fetchBalance, type BalanceDisplay } from './api/balance.js'
import type { ApiCard } from './settings.js'

type BalanceState = {
  data: BalanceDisplay | null
  loading: boolean
  error: boolean
  /** 当前请求对应的卡片指纹，避免重复请求/串余额 */
  cardKey: string | null
  load: (card: ApiCard) => void
}

const cardKeyOf = (card: ApiCard) =>
  [card.id, card.origin, card.path, card.apiKey].join('|')

/** 余额缓存：设置页和侧边栏共用；只查当前选中的站点 */
export const useBalance = create<BalanceState>((set, get) => ({
  data: null,
  loading: false,
  error: false,
  cardKey: null,
  load: (card) => {
    const key = cardKeyOf(card)
    if (!card.apiKey.trim()) {
      set({ data: null, loading: false, error: false, cardKey: null })
      return
    }
    if (get().loading && get().cardKey === key) {
      return
    }
    set((state) => ({
      loading: true,
      error: false,
      data: state.cardKey === key ? state.data : null,
      cardKey: key,
    }))
    void fetchBalance(card)
      .then((data) => {
        if (get().cardKey === key) {
          set({ data, loading: false, error: false })
        }
      })
      .catch(() => {
        if (get().cardKey === key) {
          set({ data: null, loading: false, error: true })
        }
      })
  },
}))
