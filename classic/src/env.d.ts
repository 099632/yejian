declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

declare module '*.css' {}

/** 公开 API 的地址，见 rspack.config.ts 的 createConfig */
declare const __API_ORIGIN__: string

/** Prism 语言包通过副作用注册到全局 Prism */
declare module 'prismjs/components/*' {}

/** KaTeX 化学公式扩展通过副作用注册到 KaTeX */
declare module 'katex/contrib/mhchem' {}

/** index.html 内置的白屏兜底（不依赖主包），见 src/index.html */
interface Window {
  __yejianBoot?: {
    mounted: boolean
    shown?: boolean
    reason?: string
    ok: () => void
    show: (detail?: string, force?: boolean) => void
  }
}
