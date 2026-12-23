import './app/compat.js'
import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { ErrorBoundary } from './app/ErrorBoundary.js'
import { setupTheme } from './app/theme.js'
import { setupAppearance } from './app/appearance.js'
import { setupNativeChrome } from './app/nativeChrome.js'
import { ensureKatex } from './services/markdown/katex.js'
import { initDiagnostics } from './services/diagnostics.js'
import { recordBootStage, resetBootStages } from './services/diagnosticsSignals.js'
import { initPerfMonitor } from './services/perfMonitor.js'
import './app/theme.css'
import './app/global.css'

resetBootStages()
recordBootStage('entry')
initPerfMonitor()
ensureKatex()
initDiagnostics()
setupTheme()
setupAppearance()
setupNativeChrome()

createRoot(document.getElementById('root') as HTMLElement).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
)
// 挂载成功后收掉 index.html 里的白屏兜底；失败时由它给出重新加载/清缓存入口。
requestAnimationFrame(() => {
  recordBootStage('paint')
  window.__yejianBoot?.ok?.()
})

const inApk = typeof window.YeJianAndroid !== 'undefined'
if (inApk) {
  // APK 内一律不用 Service Worker：WebView 的 SW 缓存容易和内置离线资源混版本，
  // 表现为「偶尔白屏」。历史版本注册过的 SW 在这里注销；离线回退只走原生拦截。
  navigator.serviceWorker?.getRegistrations?.().then((rows) => {
    for (const registration of rows) {
      void registration.unregister()
    }
  }).catch(() => {})
} else if ('serviceWorker' in navigator && /^https?:/.test(location.protocol)) {
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(() => {})
}
