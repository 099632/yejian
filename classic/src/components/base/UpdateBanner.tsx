import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { checkUpdate, isStandalone, type ReleaseInfo } from '../../services/update.js'
import styles from './UpdateBanner.module.css'

/** 启动后静默检查同站 version.json；有更新才出现，不依赖后端服务 */
export const UpdateBanner = () => {
  const t = useTranslate()
  const [release, setRelease] = useState<ReleaseInfo | null>(null)
  const [hidden, setHidden] = useState(false)

  useEffect(() => {
    if (isStandalone()) {
      return
    }
    let alive = true
    const timer = window.setTimeout(() => {
      void checkUpdate().then((result) => {
        if (alive && result.status === 'update') {
          setRelease(result.release)
        }
      })
    }, 2500)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [])

  if (!release || hidden) {
    return null
  }
  // APK 要走下载页装新包；网页 / iOS 主屏幕刷新即可（导航网络优先，会拿到新版本）
  const inApk = typeof window.YeJianAndroid !== 'undefined'
  return (
    <div className={styles.banner} role="status">
      <span className={styles.text}>
        {t('updateAvailable', { version: release.version })}
      </span>
      {inApk ? (
        <a className={styles.action} href={release.downloadUrl} target="_blank" rel="noopener noreferrer">
          {t('updateDownload')}
        </a>
      ) : (
        <button type="button" className={styles.action} onClick={() => location.reload()}>
          {t('updateReload')}
        </button>
      )}
      <button type="button" className={styles.close} aria-label={t('updateLater')} onClick={() => setHidden(true)}>
        ×
      </button>
    </div>
  )
}
