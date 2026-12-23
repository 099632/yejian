import { create } from 'zustand'

/**
 * 消息多选态：只在当前会话内生效，进入后消息行左侧出现勾选圈。
 * 不跟随持久化，切换会话或退出多选即清空。
 */
type MessageSelectionState = {
  active: boolean
  /** 选中的消息 id，保持选择顺序 */
  ids: string[]
  /** 按轮选择：点任意一条消息选中它所在的一整轮（提问 + 当前可见的回答） */
  byRound: boolean
  /** 进入多选；可带一条初始选中的消息 */
  start: (id?: string) => void
  stop: () => void
  toggle: (id: string) => void
  /** 一次切换多条：全部已选则整组取消，否则补齐未选中的 */
  toggleMany: (ids: readonly string[]) => void
  /** 打开/关闭「按轮」选择；关闭后恢复普通单条点选 */
  setByRound: (value: boolean) => void
  /** 全选给定消息（去重后覆盖当前选择） */
  selectAll: (ids: readonly string[]) => void
  /** 移除已不存在的消息，避免删除后残留幽灵选中 */
  retain: (existing: readonly string[]) => void
}

export const useMessageSelection = create<MessageSelectionState>((set) => ({
  active: false,
  ids: [],
  byRound: false,
  start: (id) => set({ active: true, ids: id ? [id] : [], byRound: false }),
  // 退出多选时一并复位「按轮」，下次进入是普通的单条点选
  stop: () => set({ active: false, ids: [], byRound: false }),
  toggle: (id) =>
    set((state) => ({
      active: true,
      ids: state.ids.includes(id) ? state.ids.filter((item) => item !== id) : [...state.ids, id],
    })),
  toggleMany: (ids) =>
    set((state) => {
      const unique = [...new Set(ids)]
      if (unique.length === 0) {
        return state
      }
      const allSelected = unique.every((id) => state.ids.includes(id))
      const next = allSelected
        ? state.ids.filter((id) => !unique.includes(id))
        : [...state.ids, ...unique.filter((id) => !state.ids.includes(id))]
      return { active: true, ids: next }
    }),
  setByRound: (value) => set({ byRound: value }),
  selectAll: (ids) => set({ active: true, ids: [...new Set(ids)] }),
  retain: (existing) =>
    set((state) => {
      if (state.ids.every((id) => existing.includes(id))) {
        return state
      }
      return { ...state, ids: state.ids.filter((id) => existing.includes(id)) }
    }),
}))

/** 非组件上下文（消息操作菜单）里直接进入多选 */
export const startMessageSelection = (id?: string) => useMessageSelection.getState().start(id)

export const stopMessageSelection = () => useMessageSelection.getState().stop()
