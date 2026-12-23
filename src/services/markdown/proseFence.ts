/**
 * 围栏统计工具（只给诊断报告用，不参与渲染）。
 *
 * 2026-11-25：曾经尝试把「纯文本围栏」降级成正文（修「TEXT 文本框」），
 * 但角色扮演用户会把 ` ``` ` / ` ```text ` 当**界面功能**用——心理活动、状态面板
 * 都靠这个框显示，还要用框上的「复制」按钮。撤回后围栏一律照旧渲染成代码块，
 * 这里只保留「数一数」的能力：用户再反馈格式问题时，诊断报告能证明是模型
 * 包没包围栏，而不是界面把它拆了。
 */

/** 正文里是否出现围栏 */
export const hasFence = (text: string): boolean => text.includes('```') || text.includes('~~~')

/** 围栏行：三个以上反引号或波浪号，后面是语言名 */
const FENCE_LINE = /^[ \t]*(`{3,}|~{3,})(.*)$/

/** 拆出「整条就是一个围栏」：首行开、末行合 */
const splitWholeFence = (text: string): { lang: string; inner: string } | null => {
  const trimmed = text.trim()
  const firstBreak = trimmed.indexOf('\n')
  if (firstBreak < 0) {
    return null
  }
  const open = FENCE_LINE.exec(trimmed.slice(0, firstBreak).trimEnd())
  if (!open) {
    return null
  }
  const marker = open[1]
  const body = trimmed.slice(firstBreak + 1)
  const lastBreak = body.lastIndexOf('\n')
  if (lastBreak < 0) {
    return null
  }
  const close = FENCE_LINE.exec(body.slice(lastBreak + 1).trimEnd())
  if (!close || close[1][0] !== marker[0] || close[1].length < marker.length) {
    return null
  }
  if (close[2].trim() !== '') {
    return null
  }
  return { lang: open[2], inner: body.slice(0, lastBreak) }
}

/** 整条回复就是一层围栏 */
export const isWholeFence = (text: string): boolean => splitWholeFence(text) !== null
