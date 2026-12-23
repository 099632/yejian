export type ReaderFontSize = 15 | 17 | 19
export type ReaderLineHeight = 1.8 | 2 | 2.2
export type ReaderTheme = 'paper' | 'sepia' | 'night'

export type ReaderSettings = {
  fontSize: ReaderFontSize
  lineHeight: ReaderLineHeight
  theme: ReaderTheme
}

const KEY = 'yejian:reader-settings'

const DEFAULTS: ReaderSettings = { fontSize: 17, lineHeight: 2, theme: 'paper' }

export const loadReaderSettings = (): ReaderSettings => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ReaderSettings> | null
    if (!raw) {
      return DEFAULTS
    }
    return {
      fontSize: raw.fontSize === 15 || raw.fontSize === 19 ? raw.fontSize : 17,
      lineHeight: raw.lineHeight === 1.8 || raw.lineHeight === 2.2 ? raw.lineHeight : 2,
      theme: raw.theme === 'sepia' || raw.theme === 'night' ? raw.theme : 'paper',
    }
  } catch {
    return DEFAULTS
  }
}

export const saveReaderSettings = (settings: ReaderSettings) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {
    // 隐私模式/受限 WebView：只在本页生效
  }
}
