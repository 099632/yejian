import { Component, type ReactNode } from 'react'
import { bumpDiagnosticSignal } from '../services/diagnosticsSignals.js'

type State = { error: Error | null }

/** 只清网页缓存与 Service Worker，不动 IndexedDB / localStorage，聊天记录和设置都保留。 */
const clearWebCaches = () =>
  Promise.resolve()
    .then(() => (window.caches ? caches.keys() : []))
    .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
    .catch(() => {})

const clearServiceWorker = () =>
  Promise.resolve()
    .then(() =>
      navigator.serviceWorker?.getRegistrations ? navigator.serviceWorker.getRegistrations() : []
    )
    .then((rows) => Promise.all(rows.map((row) => row.unregister())))
    .catch(() => {})

const readTheme = (): boolean => {
  try {
    const preference = localStorage.getItem('yejian:theme-preference')
    return (
      preference === 'dark' ||
      (preference !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    )
  } catch {
    return false
  }
}

const appVersion = () => {
  try {
    return document.querySelector('meta[name="application-version"]')?.getAttribute('content') ?? ''
  } catch {
    return ''
  }
}

/** 兜底 React 渲染错误：给出可读提示、刷新与清缓存入口，而不是整页白屏。 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(error: Error) {
    bumpDiagnosticSignal('render.crash', error.message)
    // 方便用户把控制台内容一起反馈
    // eslint-disable-next-line no-console
    console.error('[yejian] render error', error)
  }

  override render() {
    if (!this.state.error) {
      return this.props.children
    }
    const zh = navigator.language.toLowerCase().startsWith('zh')
    const dark = readTheme()
    const background = dark ? '#16181c' : '#f7f8fa'
    const color = dark ? '#ececf1' : '#1b1d21'
    const version = appVersion()
    const buttonStyle = (primary: boolean): React.CSSProperties => ({
      minHeight: 40,
      padding: '0 18px',
      borderRadius: 999,
      font: 'inherit',
      fontWeight: 600,
      cursor: 'pointer',
      border: primary ? 'none' : '1px solid rgba(128,128,128,.45)',
      background: primary ? '#4d6bfe' : 'transparent',
      color: primary ? '#fff' : 'inherit',
    })
    return (
      <div
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background,
          color,
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <div style={{ maxWidth: 520 }}>
          <h1 style={{ fontSize: 20, margin: '0 0 10px' }}>
            {zh ? '页面渲染出错' : 'Something went wrong'}
          </h1>
          <p style={{ fontSize: 13, lineHeight: 1.7, opacity: 0.75 }}>
            {zh
              ? '本地聊天记录没有删除。可以先刷新重试；如果反复出现，点「清理缓存后重载」（只清网页缓存，不动聊天数据和 API Key）。'
              : 'Your local chats are safe. Try reloading; if it keeps happening, use "Clear cache and reload" (web cache only — chats and API key are kept).'}
          </p>
          <pre
            style={{
              maxHeight: 180,
              overflow: 'auto',
              padding: 10,
              borderRadius: 8,
              fontSize: 11,
              lineHeight: 1.5,
              whiteSpace: 'pre-wrap',
              background: dark ? '#1f2026' : '#fff',
            }}
          >
            {this.state.error.message}
          </pre>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 12 }}>
            <button type="button" onClick={() => location.reload()} style={buttonStyle(true)}>
              {zh ? '刷新重试' : 'Reload'}
            </button>
            <button
              type="button"
              onClick={() => {
                void clearWebCaches()
                  .then(clearServiceWorker)
                  .then(() => location.reload())
              }}
              style={buttonStyle(false)}
            >
              {zh ? '清理缓存后重载' : 'Clear cache and reload'}
            </button>
          </div>
          <p style={{ fontSize: 11, opacity: 0.55, margin: '14px 0 0' }}>
            {version ? `夜笺 ${version} · ` : ''}
            {zh ? '反复出现请把上面的错误信息发给开发者。' : 'Send the error above to the developer if it persists.'}
          </p>
        </div>
      </div>
    )
  }
}
