import { create } from 'zustand'
import type { LinkedMessage } from '../../i18n/index.js'

export type ToastAction = {
  label: LinkedMessage | string
  onClick: () => void
}

/** 轻提示：同一时间只显示一条，新的替换旧的，到时自动消失；文案在渲染时按当前语言翻译 */
type ToastState = { id: number; message: LinkedMessage | string | null; action: ToastAction | null }

export const useToast = create<ToastState>(() => ({ id: 0, message: null, action: null }))

const DURATION = 3000
/** 带链接时多留一些时间，方便点击 */
const LINK_DURATION = 5000
/** 带撤销等操作时留更久 */
const ACTION_DURATION = 10_000
let timer = 0

export const showToast = (
  message: LinkedMessage | string,
  options?: { action?: ToastAction; durationMs?: number }
) => {
  window.clearTimeout(timer)
  useToast.setState((state) => ({
    id: state.id + 1,
    message,
    action: options?.action ?? null,
  }))
  const duration =
    options?.durationMs ??
    (options?.action
      ? ACTION_DURATION
      : typeof message !== 'string' && message.link
        ? LINK_DURATION
        : DURATION)
  timer = window.setTimeout(() => useToast.setState({ message: null, action: null }), duration)
}

export const clearToast = () => {
  window.clearTimeout(timer)
  useToast.setState({ message: null, action: null })
}
