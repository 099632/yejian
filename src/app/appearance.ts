import { useSettings } from '../services/settings.js'

/**
 * 把外观设置写到 CSS 变量上。只改本机显示，不进入请求。
 * 用 body 上的内联变量覆盖官方主题色，避免直接改主题文件。
 */
const applyAppearance = () => {
  const { appearance } = useSettings.getState()
  const body = document.body
  body.style.setProperty('--dsw-static-blue-500', appearance.accentColor)
  body.style.setProperty('--dsw-static-blue-450', appearance.accentColor)
  body.style.setProperty('--yj-accent', appearance.accentColor)
  body.style.setProperty('--yj-bubble-radius', `${appearance.bubbleRadius}px`)
  body.style.setProperty('--yj-bubble-border-width', appearance.bubbleBorder === 'none' ? '0' : '1.5px')
  body.style.setProperty('--yj-bubble-border-style', appearance.bubbleBorder === 'none' ? 'solid' : appearance.bubbleBorder)
  body.style.setProperty('--yj-bubble-border-color', appearance.bubbleBorderColor)
  body.style.setProperty(
    '--yj-composer-border',
    appearance.bubbleBorder === 'none' ? '' : appearance.bubbleBorderColor
  )
  // 对方气泡：独立开关，变量始终写入，是否生效由 AssistantMessage 的 class 决定。
  body.style.setProperty('--yj-assistant-bubble-radius', `${appearance.assistantBubbleRadius}px`)
  body.style.setProperty(
    '--yj-assistant-bubble-border-width',
    appearance.assistantBubbleBorder === 'none' ? '0' : '1.5px'
  )
  body.style.setProperty('--yj-assistant-bubble-border-color', appearance.assistantBubbleBorderColor)
  // 背景为空时用主题的二级底色（浅色），既不是透明也不会盖住深色模式
  body.style.setProperty(
    '--yj-assistant-bubble-bg',
    appearance.assistantBubbleBackground || 'var(--dsw-alias-bg-layer-2)'
  )
  body.style.setProperty('--yj-message-font-size', `${appearance.messageFontSize}px`)
  body.style.setProperty('--yj-message-letter-spacing', `${appearance.messageLetterSpacing}px`)
  body.style.setProperty('--yj-message-line-height', String(appearance.messageLineHeight))
  body.style.setProperty('--yj-message-gap', `${appearance.messageGap}px`)
  body.style.setProperty('--yj-message-padding-x', `${appearance.messagePaddingX}px`)

  // AI 回复走 Markdown，主题把这些字号写死在 `font` 简写 token 里（16px 基准），
  // 直接改 `.ds-markdown` 会被主题规则盖掉。这里按倍率重算 token，
  // 正文、标题、表格、思考区一起跟随「字体大小 / 行距」，历史消息同理。
  const size = appearance.messageFontSize
  const px = (ratio: number) => `${Number((size * ratio).toFixed(2))}px`
  const family = 'var(--dsw-font-family)'
  const codeFamily = 'var(--ds-font-family-code)'
  const lineHeight = String(appearance.messageLineHeight)
  const markdownFonts: Record<string, string> = {
    // 正文：字号来自设置，行距也来自设置（主题原本写死 16px/28px）
    '--dsw-font-markdown-base': `${px(1)}/${lineHeight} ${family}`,
    '--dsw-font-markdown-base-strong': `600 ${px(1)}/${lineHeight} ${family}`,
    // 标题、表格、思考区按 16px 基准等比缩放，保持原有视觉层级
    '--dsw-font-markdown-h1': `700 ${px(1.5)}/${px(2.125)} ${family}`,
    '--dsw-font-markdown-h2': `700 ${px(1.375)}/${px(2)} ${family}`,
    '--dsw-font-markdown-h3': `700 ${px(1.25)}/${px(1.875)} ${family}`,
    '--dsw-font-markdown-h4': `600 ${px(1)}/${px(1.75)} ${family}`,
    '--dsw-font-markdown-table': `${px(0.9375)}/${px(1.5625)} ${family}`,
    '--dsw-font-markdown-table-head': `500 ${px(0.9375)}/${px(1.5625)} ${family}`,
    '--dsw-font-markdown-small': `${px(0.875)}/${px(1.5)} ${family}`,
    '--dsw-font-markdown-small-strong': `600 ${px(0.875)}/${px(1.5)} ${family}`,
    '--dsw-font-markdown-code': `${px(0.875)}/${px(1.375)} ${codeFamily}`,
    '--dsw-font-markdown-code-block': `${px(0.8125)}/${px(1.375)} ${codeFamily}`,
  }
  for (const [name, value] of Object.entries(markdownFonts)) {
    body.style.setProperty(name, value)
  }

  let image = 'none'
  // 只提供「默认」和「自己的图片」；不内置纸纹/暗夜等纹理，避免喧宾夺主。
  if (appearance.chatBackground === 'custom' && appearance.chatBackgroundImage) {
    image = `url("${appearance.chatBackgroundImage}")`
  }
  body.style.setProperty('--yj-bg-image', image)
  body.style.setProperty('--yj-bg-size', 'cover')
  body.style.setProperty('--yj-bg-tone', 'var(--dsw-alias-bg-base)')
  body.style.setProperty('--yj-bg-dim', String(appearance.chatBackgroundDim / 100))
}

export const setupAppearance = () => {
  applyAppearance()
  useSettings.subscribe(applyAppearance)
}
