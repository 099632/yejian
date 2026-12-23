import { useChatStore } from '../../services/chat/store.js'
import { usePluginStore } from '../../services/plugins/store.js'
import styles from './PluginStatusBar.module.css'

/** 状态栏：只读当前会话变量，安全文本渲染，不执行 HTML/脚本。 */
export const PluginStatusBar = ({ sessionId }: { sessionId: string }) => {
  const session = useChatStore((state) => state.sessionCache[sessionId])
  const globalEnabled = usePluginStore((state) => state.enabled['status-bar'] === true)
  const active = session?.pluginBindings?.['status-bar'] ?? globalEnabled
  const variables = session?.variables
  if (!active || !variables) {
    return null
  }
  const entries = Object.entries(variables).slice(0, 10)
  if (entries.length === 0) {
    return null
  }
  return (
    <div className={styles.bar} aria-label="状态栏">
      {entries.map(([key, value]) => (
        <span key={key} className={styles.chip}>
          <span className={styles.key}>{key}</span>
          <span className={styles.value}>{String(value)}</span>
        </span>
      ))}
    </div>
  )
}
