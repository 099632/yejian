import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { checkUpdate, isStandalone, currentVersion, type UpdateResult } from '../../services/update.js'
import { clearWebCacheAndReload } from '../../services/nativeApp.js'
import { Button } from './Button.js'
import styles from './VersionPanel.module.css'

/** 关于页里的版本检测：读取同站 version.json，不依赖后端接口 */
export const VersionPanel = () => {
  const t = useTranslate()
  const [result, setResult] = useState<UpdateResult | null>(null)
  const [checking, setChecking] = useState(false)
  const version = currentVersion()

  const check = async () => {
    if (checking) {
      return
    }
    setChecking(true)
    setResult(await checkUpdate())
    setChecking(false)
  }

  return (
    <div className={styles.panel}>
      <div className={styles.row}>
        <span>{t('updateCurrent', { version })}</span>
        <div className={styles.actions}>
          {isStandalone() ? (
            <a className={styles.action} href="https://github.com/099632/yejian/releases/latest" target="_blank" rel="noopener noreferrer">
              GitHub · {t('updateDownload')}
            </a>
          ) : (
            <Button size="s" variant="outlined" disabled={checking} onClick={() => void check()}>
              {checking ? t('updateChecking') : t('updateCheck')}
            </Button>
          )}
          <Button
            size="s"
            variant="outlined"
            onClick={() => {
              // APK 交给原生清 WebView 缓存并重载；网页版直接刷新
              if (!clearWebCacheAndReload()) {
                location.reload()
              }
            }}
          >
            {t('updateClearCache')}
          </Button>
        </div>
      </div>
      {result?.status === 'update' ? (
        <div className={styles.update}>
          <div>
            <b>{t('updateAvailable', { version: result.release.version })}</b>
            {result.release.notes.length ? (
              <ul>
                {result.release.notes.slice(0, 4).map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
          </div>
          {typeof window.YeJianAndroid !== 'undefined' ? (
            <a className={styles.action} href={result.release.downloadUrl} target="_blank" rel="noopener noreferrer">
              {t('updateDownload')}
            </a>
          ) : (
            <button type="button" className={styles.action} onClick={() => location.reload()}>
              {t('updateReload')}
            </button>
          )}
        </div>
      ) : null}
      {result?.status === 'current' ? <div className={styles.ok}>{t('updateLatest')}</div> : null}
      {result?.status === 'newer' ? <div className={styles.ok}>{t('updateNewer')}</div> : null}
      {result?.status === 'error' ? (
        <div className={styles.error}>{t('updateError', { message: result.message })}</div>
      ) : null}
    </div>
  )
}
