import { useSettings } from '../services/settings.js'

/**
 * 把「顶部该显示什么颜色」同步给 APK 原生层（状态栏 + 窗口底色）。
 *
 * - 平时用页面实际背景色（经典版有多套配色，颜色会随主题/配色/皮肤变化）；
 * - 设置等弹层拉起时，页面被遮罩压暗，状态栏也跟着压暗（否则顶上会留一条亮的）。
 *
 * 网页版没有原生桥时什么都不做。
 */

type Bridge = {
  setStatusBarColor?: (value: string) => void
  setStatusBarDim?: (value: string) => void
}

const bridge = (window as { YeJianAndroid?: Bridge }).YeJianAndroid

const colorOf = (value: string): { r: number; g: number; b: number; a: number } | null => {
  const match = /rgba?\(([^)]+)\)/.exec(value)
  if (!match) {
    return null
  }
  const parts = match[1].split(',').map((part) => Number.parseFloat(part.trim()))
  if (parts.length < 3 || parts.some((part) => Number.isNaN(part))) {
    return null
  }
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
}

/** 当前页面背景色；body 透明时退到 html（否则读到 rgba(0,0,0,0)） */
const pageBackground = (): string => {
  const body = getComputedStyle(document.body).backgroundColor
  const bodyColor = colorOf(body)
  if (bodyColor && bodyColor.a > 0) {
    return body
  }
  return getComputedStyle(document.documentElement).backgroundColor
}

/** 正在显示的全屏遮罩的不透明度（0 表示没有遮罩） */
const overlayOpacity = (): number => {
  const overlays = document.querySelectorAll('[class*="overlay"]')
  for (const element of Array.from(overlays)) {
    const style = getComputedStyle(element)
    if (style.display === 'none' || style.visibility === 'hidden') {
      continue
    }
    const rect = element.getBoundingClientRect()
    if (rect.width < 4 || rect.height < 4) {
      continue
    }
    const value = Number.parseFloat(style.getPropertyValue('--overlay-opacity'))
    return Number.isNaN(value) ? 0.36 : value
  }
  return 0
}

let frame = 0
let lastSent = ''

const send = () => {
  frame = 0
  const base = colorOf(pageBackground())
  if (!base) {
    return
  }
  const dim = overlayOpacity()
  if (dim > 0) {
    // 和页面遮罩一致：在背景色上叠一层黑色，状态栏就不会在弹层打开时还亮着
    const scale = 1 - dim
    const color = `rgb(${Math.round(base.r * scale)}, ${Math.round(base.g * scale)}, ${Math.round(base.b * scale)})`
    if (color !== lastSent) {
      lastSent = color
      bridge?.setStatusBarDim?.(color)
    }
    return
  }
  const color = `rgb(${Math.round(base.r)}, ${Math.round(base.g)}, ${Math.round(base.b)})`
  if (color !== lastSent) {
    lastSent = color
    bridge?.setStatusBarColor?.(color)
  }
}

const schedule = () => {
  if (frame !== 0) {
    return
  }
  frame = requestAnimationFrame(send)
}

export const setupNativeChrome = () => {
  if (!bridge) {
    return
  }
  send()
  // 主题/配色/皮肤切换都靠 body 的 class 与 data-* 属性体现；弹层开关靠 DOM 增删
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, {
    attributes: true,
    attributeFilter: ['class', 'style', 'data-ds-dark-theme', 'data-classic-chat-palette', 'data-yj-skin'],
    childList: true,
    subtree: true,
  })
  useSettings.subscribe(schedule)
  window.addEventListener('resize', schedule)
  window.addEventListener('orientationchange', schedule)
  document.addEventListener('visibilitychange', schedule)
}
