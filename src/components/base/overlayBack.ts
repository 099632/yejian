import { useEffect, useRef } from 'react'

/**
 * 弹层返回键：让手机自带的返回（系统返回键 / 左滑返回）先关掉最上层窗口，
 * 而不是因为浏览器历史里没有记录直接退出到桌面。
 *
 * 做法：任意弹层打开时，往历史里压一条“护栏”记录；返回键吃掉这条记录时，
 * 关掉最上面一层。如果下面还有叠着的窗口，再补一条护栏，保证一次返回只关一层。
 * 弹层从界面关闭时，再把护栏 pop 掉，不会污染用户真正的浏览历史。
 */

type Entry = { close: () => void }

const stack: Entry[] = []
let guardPushed = false
let reschedule = 0
/**
 * 关闭最后一个弹层时不要立刻 history.back()：同一 tick 里可能紧接着打开另一个弹层
 * （例如「对话选项 → 更多设置」）。延迟到下一轮事件循环，若已有新弹层就复用旧护栏，
 * 避免 back 的 popstate 把刚打开的新弹窗关掉。
 */
let dropTimer = 0

const hasWindow = () => typeof window !== 'undefined' && typeof window.history !== 'undefined'

const ensureGuard = () => {
  if (!hasWindow()) {
    return
  }
  // 旧弹层刚关闭、护栏还没真正 pop：取消延迟，直接复用这条护栏。
  if (dropTimer) {
    window.clearTimeout(dropTimer)
    dropTimer = 0
    return
  }
  if (guardPushed) {
    return
  }
  try {
    const state = (window.history.state ?? {}) as Record<string, unknown>
    window.history.pushState({ ...state, __yejianOverlayGuard: true }, '')
    guardPushed = true
  } catch {
    // file:// 或受限环境：拿不到历史栈就退化成只能点关闭
  }
}

const dropGuard = () => {
  if (!hasWindow() || !guardPushed) {
    return
  }
  window.clearTimeout(dropTimer)
  dropTimer = window.setTimeout(() => {
    dropTimer = 0
    // 下一轮事件循环里已经有新弹层：保留护栏，不 back。
    if (stack.length > 0) {
      return
    }
    guardPushed = false
    window.history.back()
  }, 0)
}

const onPopState = () => {
  // 护栏已经被返回键吃掉了；先关最上面一层
  guardPushed = false
  const top = stack.pop()
  if (top) {
    top.close()
  }
  // 关掉后如果还有叠着的窗口，补一条护栏：下一次返回继续关下一个
  if (!hasWindow()) {
    return
  }
  window.clearTimeout(reschedule)
  reschedule = window.setTimeout(() => {
    if (stack.length > 0) {
      ensureGuard()
    }
  }, 0)
}

if (hasWindow()) {
  window.addEventListener('popstate', onPopState)
}

/** 弹层挂载时调用：active 为真时接管返回键，关闭时自动交还 */
export const useOverlayBack = (active: boolean, close: () => void) => {
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!active) {
      return
    }
    const entry: Entry = { close: () => closeRef.current() }
    stack.push(entry)
    ensureGuard()
    return () => {
      const index = stack.indexOf(entry)
      if (index === -1) {
        // 已经被返回键关掉了，历史记录也已经消耗，不用再动
        return
      }
      stack.splice(index, 1)
      if (stack.length === 0) {
        dropGuard()
      }
    }
  }, [active])
}
