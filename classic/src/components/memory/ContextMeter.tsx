import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import {
  contextPercent,
  formatContextSize,
  getContextUsage,
  type ContextLevel,
} from '../../services/chat/context.js'
import type { Session } from '../../services/chat/types.js'
import { openMemoryPanel } from './memoryUi.js'
import styles from './ContextMeter.module.css'

const LEVEL_CLASS: Record<ContextLevel, string> = {
  low: styles.low,
  mid: styles.mid,
  high: styles.high,
}

/**
 * 顶栏常驻的上下文百分比：点开「记忆与上下文」。
 * 颜色只是本地粗估的档位提示，不代表服务端真实计费。
 */
export const ContextMeter = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const usage = getContextUsage(session)
  const percent = contextPercent(usage)
  const title = t('contextUsageTitle', {
    used: formatContextSize(usage.usedTokens, locale),
    percent,
  })
  return (
    <button
      type="button"
      className={clsx(styles.meter, LEVEL_CLASS[usage.level])}
      title={title}
      aria-label={title}
      onClick={openMemoryPanel}
    >
      <span className={styles.bar} aria-hidden />
      <span className={styles.value}>{percent}%</span>
    </button>
  )
}
