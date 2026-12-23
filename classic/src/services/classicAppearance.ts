export type ReadingWidth = 'classic' | 'narrow' | 'wide'
export type ChatPalette = 'classic' | 'paper' | 'nord' | 'violet'
export type SkinId =
  | 'original'
  | 'paper'
  | 'sakura'
  | 'seasalt'
  | 'mocha'
  | 'celadon'
  | 'amber'
  | 'mist'
  | 'mono'
export type FontStyle = 'system' | 'serif' | 'kai' | 'round'
export type FloatingBallIcon = 'logo' | 'char' | 'dot' | 'custom'
export type FloatingBallAction = 'single' | 'double' | 'none'
export type FloatingBallMotion = 'full' | 'subtle' | 'off'

export type ClassicAppearance = {
  palette: ChatPalette
  readingWidth: ReadingWidth
  assistantBubble: boolean
  assistantBubbleRadius: number
  /** 整套浅/暗配色；original 表示默认 */
  skin: SkinId
  /** 聊天字体风格；使用系统字体，缺字自动回退 */
  fontStyle: FontStyle
  /** 玻璃拟态（侧栏 + 输入区） */
  glass: boolean
  /** 玻璃透明度 0–90；越高越透 */
  glassTransparency: number
  /** 对话外界面字号缩放，80–140（100=默认） */
  uiScale: number
  /** 圆润侧栏/输入区 */
  rounded: boolean
  /** 消息页悬浮球 */
  floatingBall: boolean
  floatingBallTuck: boolean
  floatingBallIcon: FloatingBallIcon
  floatingBallImage: string | null
  floatingBallAction: FloatingBallAction
  floatingBallMotion: FloatingBallMotion
}

const storageKey = 'yejian:classic-appearance'
const defaults: ClassicAppearance = {
  palette: 'classic',
  readingWidth: 'classic',
  assistantBubble: false,
  assistantBubbleRadius: 18,
  skin: 'original',
  fontStyle: 'system',
  glass: false,
  glassTransparency: 40,
  uiScale: 100,
  rounded: false,
  floatingBall: false,
  floatingBallTuck: true,
  floatingBallIcon: 'logo',
  floatingBallImage: null,
  floatingBallAction: 'single',
  floatingBallMotion: 'full',
}

const FLOATING_ICONS: FloatingBallIcon[] = ['logo', 'char', 'dot', 'custom']
const FLOATING_ACTIONS: FloatingBallAction[] = ['single', 'double', 'none']
const FLOATING_MOTIONS: FloatingBallMotion[] = ['full', 'subtle', 'off']

export const FONT_STACKS: Record<FontStyle, string> = {
  system:
    "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif",
  serif: "'Songti SC', 'SimSun', 'Noto Serif CJK SC', 'Source Han Serif SC', 'Noto Serif SC', serif",
  kai: "'Kaiti SC', 'KaiTi', 'STKaiti', 'Noto Serif CJK SC', serif",
  round: "'Yuanti SC', 'YouYuan', 'Hiragino Maru Gothic ProN', 'PingFang SC', sans-serif",
}

export const SKIN_IDS: SkinId[] = [
  'original',
  'paper',
  'sakura',
  'seasalt',
  'mocha',
  'celadon',
  'amber',
  'mist',
  'mono',
]
export const FONT_STYLE_IDS: FontStyle[] = ['system', 'serif', 'kai', 'round']

export const readingWidths = { classic: null, narrow: 680, wide: 1000 } satisfies Record<
  ReadingWidth,
  number | null
>

export const normalizeClassicAppearance = (value: unknown): ClassicAppearance => {
  const props = value && typeof value === 'object' ? (value as Partial<ClassicAppearance>) : {}
  const { readingWidth, assistantBubbleRadius, palette, skin, fontStyle, floatingBallIcon, floatingBallAction, floatingBallMotion } = props
  return {
    palette:
      palette === 'paper' || palette === 'nord' || palette === 'violet'
        ? palette
        : defaults.palette,
    readingWidth:
      readingWidth === 'narrow' || readingWidth === 'wide' ? readingWidth : defaults.readingWidth,
    assistantBubble: props.assistantBubble === true,
    assistantBubbleRadius:
      typeof assistantBubbleRadius === 'number' &&
      Number.isFinite(assistantBubbleRadius) &&
      assistantBubbleRadius >= 0 &&
      assistantBubbleRadius <= 28
        ? assistantBubbleRadius
        : defaults.assistantBubbleRadius,
    skin: SKIN_IDS.includes(skin as SkinId) ? (skin as SkinId) : defaults.skin,
    fontStyle: FONT_STYLE_IDS.includes(fontStyle as FontStyle)
      ? (fontStyle as FontStyle)
      : defaults.fontStyle,
    glass: props.glass === true,
    glassTransparency:
      typeof props.glassTransparency === 'number' && Number.isFinite(props.glassTransparency)
        ? Math.min(90, Math.max(0, Math.round(props.glassTransparency)))
        : defaults.glassTransparency,
    uiScale:
      typeof props.uiScale === 'number' && Number.isFinite(props.uiScale)
        ? Math.min(125, Math.max(80, Math.round(props.uiScale)))
        : defaults.uiScale,
    rounded: props.rounded === true,
    floatingBall: props.floatingBall === true,
    floatingBallTuck: props.floatingBallTuck !== false,
    floatingBallIcon: FLOATING_ICONS.includes(floatingBallIcon as FloatingBallIcon)
      ? (floatingBallIcon as FloatingBallIcon)
      : defaults.floatingBallIcon,
    floatingBallImage:
      typeof props.floatingBallImage === 'string' && props.floatingBallImage.length > 0
        ? props.floatingBallImage
        : null,
    floatingBallAction: FLOATING_ACTIONS.includes(floatingBallAction as FloatingBallAction)
      ? (floatingBallAction as FloatingBallAction)
      : defaults.floatingBallAction,
    floatingBallMotion: FLOATING_MOTIONS.includes(floatingBallMotion as FloatingBallMotion)
      ? (floatingBallMotion as FloatingBallMotion)
      : defaults.floatingBallMotion,
  }
}

const load = () => {
  try {
    return normalizeClassicAppearance(JSON.parse(localStorage.getItem(storageKey) ?? 'null'))
  } catch {
    return { ...defaults }
  }
}

let appearance = load()
const listeners = new Set<() => void>()

export const getClassicAppearance = () => appearance

export const subscribeClassicAppearance = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const setClassicAppearance = (patch: Partial<ClassicAppearance>) => {
  appearance = normalizeClassicAppearance({ ...appearance, ...patch })
  try {
    localStorage.setItem(storageKey, JSON.stringify(appearance))
  } catch {
    // Storage can be unavailable in a restricted browser. This tab still updates.
  }
  listeners.forEach((listener) => listener())
}

export const resetClassicAppearance = () => setClassicAppearance(defaults)
