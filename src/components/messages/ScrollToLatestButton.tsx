import { useTranslate } from '../../i18n/index.js'
import { IconChevronDownOutline14 } from '../base/icons.js'
import styles from './ScrollToLatestButton.module.css'

/** 不在底部时浮在输入框上方的「回到最新」按钮；点击平滑滚到最下面 */
export const ScrollToLatestButton = ({ onClick }: { onClick: () => void }) => {
  const t = useTranslate()
  return (
    <button
      type="button"
      className={styles.button}
      aria-label={t('scrollToLatest')}
      title={t('scrollToLatest')}
      onClick={onClick}
    >
      <IconChevronDownOutline14 />
    </button>
  )
}
