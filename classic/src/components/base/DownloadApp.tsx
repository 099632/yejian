import { IconDownloadOutline16 } from './icons.js'
import { useTranslate } from '../../i18n/index.js'
import { isInstalledApp } from '../../services/platform.js'
import styles from './DownloadApp.module.css'

/** 获取公开源码。 */
export const DownloadApp = () => {
  const t = useTranslate()
  if (isInstalledApp()) {
    return null
  }
  return (
    <a
      className={styles.download}
      href="https://github.com/099632/yejian"
      target="_blank"
      rel="noopener noreferrer"
    >
      <IconDownloadOutline16 />
      <span>{t('downloadApp')}</span>
    </a>
  )
}
