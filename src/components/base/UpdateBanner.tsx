import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { checkUpdate, isStandalone, type ReleaseInfo } from '../../services/update.js'
import styles from './UpdateBanner.module.css'

/** 启动后静默检查同站 version.json；有更新才出现，不依赖后端服务 */
export const UpdateBanner = () => {
  const t = useTranslate()
  const [release, setRelease] = useState<ReleaseInfo | null>(null)
  const [hiddenVersion, setHiddenVersion] = useState<string | null>(null)

  useEffect(() => {
    if (isStandalone()) {
      return
    }
    let alive = true
    let timer = 0
    const check = () => {
      void checkUpdate().then((result) => {
        if (alive && result.status === 'update') {
          setRelease(result.release)
        }
      })
    }
    // 启动后查一次；回到前台/窗口重新聚焦时再查，发布新版本后不用重启才能看到。
    timer = window.setTimeout(check, 2500)
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        check()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', check)
    const interval = window.setInterval(check, 30 * 60_000)
    return () => {
      alive = false
      window.clearTimeout(timer)
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', check)
    }
  }, [])

  if (!release || hiddenVersion === release.version) {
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
      <button type="button" className={styles.close} aria-label={t('updateLater')} onClick={() => setHiddenVersion(release.version)}>
        ×
      </button>
    </div>
  )
}
