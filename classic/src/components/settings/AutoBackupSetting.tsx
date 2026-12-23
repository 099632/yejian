import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import { SettingCell } from './SettingCell.js'
import styles from './Settings.module.css'
import { nativeBackupAvailable } from '../../services/nativeBackup.js'
import { readHotBackup, writeHotBackup } from '../../services/chat/hotBackup.js'
import { nativeStoreStats } from '../../services/chat/nativeStore.js'
import {
  readLatestAutoBackup,
  restoreAutoBackup,
  writeAutoBackup,
  type LatestAutoBackup,
} from '../../services/chat/autoBackup.js'
import { readPersistState, type PersistState } from '../../services/storageHealth.js'
import { markUserBackupDone } from '../../services/backupReminder.js'

const formatTime = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

/** 本机自动备份：仅 APK 有原生桥；网页版提示用手动导出。 */
export const AutoBackupSetting = () => {
  const t = useTranslate()
  const [latest, setLatest] = useState<LatestAutoBackup | null>(null)
  const [persist, setPersist] = useState<PersistState>('unsupported')
  const [busy, setBusy] = useState(false)
  // 手动写热备份后触发一次重渲染，让「最近热备份」时间刷新
  const [hotVersion, setHotVersion] = useState(0)

  useEffect(() => {
    void readPersistState().then(setPersist)
    if (nativeBackupAvailable()) {
      setLatest(readLatestAutoBackup())
    }
  }, [])

  if (!nativeBackupAvailable()) {
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const hot = useMemo(() => readHotBackup(), [hotVersion])
    const hotText = hot
      ? t('hotBackupLatest', { time: formatTime(hot.createdAt), count: hot.sessionCount })
      : t('hotBackupNone')
    const backupNow = async () => {
      setBusy(true)
      try {
        const ok = await writeHotBackup()
        showToast(ok ? { key: 'hotBackupDone' } : { key: 'autoBackupFail', type: 'error' })
        setHotVersion((value) => value + 1)
      } finally {
        setBusy(false)
      }
    }
    return (
      <SettingCell
        label={t('hotBackupTitle')}
        description={`${hotText} · ${t('hotBackupHint')}`}
        status={null}
        action={
          <Button size="s" variant="outlined" disabled={busy} onClick={() => void backupNow()}>
            {t('hotBackupNow')}
          </Button>
        }
      />
    )
  }

  const persistText =
    persist === 'granted'
      ? t('storagePersistOn')
      : persist === 'denied'
        ? t('storagePersistOff')
        : t('storagePersistUnsupported')
  const latestText = latest
    ? t('autoBackupLatest', { time: formatTime(latest.createdAt), count: latest.sessionCount })
    : t('autoBackupNone')
  const mirror = nativeStoreStats()
  const mirrorText = mirror.count > 0 ? t('nativeStoreMirror', { count: mirror.count }) : ''

  const backupNow = async () => {
    setBusy(true)
    try {
      const ok = await writeAutoBackup()
      setLatest(readLatestAutoBackup())
      showToast(ok ? { key: 'autoBackupDone' } : { key: 'autoBackupFail', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const restore = async () => {
    if (!latest) {
      return
    }
    setBusy(true)
    try {
      const result = await restoreAutoBackup(latest.snapshot)
      markUserBackupDone()
      setLatest(readLatestAutoBackup())
      showToast(
        {
          key: 'autoBackupRestoreDone',
          params: { sessions: result.sessions, settings: result.settings },
        },
        { durationMs: 8000 }
      )
      if (result.settings > 0) {
        window.setTimeout(() => window.location.reload(), 1500)
      }
    } catch {
      showToast({ key: 'autoBackupFail', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingCell
      label={t('autoBackupTitle')}
      description={`${latestText} · ${persistText}${mirrorText ? ` · ${mirrorText}` : ''} · ${t('autoBackupTextOnly')}`}
      status={null}
      className={styles.transferCell}
      action={
        <div className={styles.transferActions}>
          <Button size="s" variant="outlined" disabled={busy} onClick={() => void backupNow()}>
            {t('autoBackupNow')}
          </Button>
          <Button size="s" variant="outlined" disabled={busy || !latest} onClick={() => void restore()}>
            {t('autoBackupRestore')}
          </Button>
        </div>
      }
    />
  )
}
