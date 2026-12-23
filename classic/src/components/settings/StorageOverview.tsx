import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import { exportHistory, importHistory } from '../../services/chat/backup.js'
import {
  deleteZipBackup,
  listZipBackups,
  readZipBackupBlob,
  saveZipBackupBlob,
  type ZipBackupInfo,
} from '../../services/chat/zipBackupStore.js'
import { loadAllSessions } from '../../services/chat/db.js'
import { readHotBackup, writeHotBackup } from '../../services/chat/hotBackup.js'
import { readLatestAutoBackup, writeAutoBackup } from '../../services/chat/autoBackup.js'
import { nativeBackupAvailable } from '../../services/nativeBackup.js'
import { downloadBlob } from '../../services/download.js'
import { exportSettings } from '../../services/settingsTransfer.js'
import styles from './StorageOverview.module.css'

const formatBytes = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) {
    return '0 B'
  }
  const units = ['B', 'KB', 'MB', 'GB']
  let index = 0
  let size = value
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024
    index += 1
  }
  return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
}

const timeText = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

export const StorageOverview = () => {
  const t = useTranslate()
  const [usage, setUsage] = useState(0)
  const [quota, setQuota] = useState(0)
  const [sessions, setSessions] = useState(0)
  const [messages, setMessages] = useState(0)
  const [localBytes, setLocalBytes] = useState(0)
  const [hot, setHot] = useState(() => readHotBackup())
  const [auto, setAuto] = useState(() => (nativeBackupAvailable() ? readLatestAutoBackup() : null))
  const [busy, setBusy] = useState(false)
  const [zips, setZips] = useState<ZipBackupInfo[]>([])
  const [zipBusy, setZipBusy] = useState(false)
  const [confirmZip, setConfirmZip] = useState<string | null>(null)

  const refresh = async () => {
    try {
      const estimate = await navigator.storage?.estimate?.()
      setUsage(estimate?.usage ?? 0)
      setQuota(estimate?.quota ?? 0)
    } catch {
      // 忽略
    }
    try {
      const all = await loadAllSessions()
      setSessions(all.length)
      setMessages(all.reduce((sum, session) => sum + session.messages.length, 0))
    } catch {
      // 忽略
    }
    try {
      let bytes = 0
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index) ?? ''
        bytes += new Blob([key, localStorage.getItem(key) ?? '']).size
      }
      setLocalBytes(bytes)
    } catch {
      // 忽略
    }
    setHot(readHotBackup())
    setAuto(nativeBackupAvailable() ? readLatestAutoBackup() : null)
    setZips(await listZipBackups())
  }

  useEffect(() => {
    void refresh()
  }, [])

  const backupHot = async () => {
    setBusy(true)
    try {
      const ok = await writeHotBackup()
      showToast(ok ? t('storageBackupDone') : t('storageBackupEmpty'))
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const backupAuto = async () => {
    setBusy(true)
    try {
      const ok = await writeAutoBackup()
      showToast(ok ? t('storageBackupDone') : t('storageBackupUnavailable'))
      await refresh()
    } finally {
      setBusy(false)
    }
  }

  const backupZip = async () => {
    setZipBusy(true)
    try {
      const { name, blob } = await exportHistory()
      await saveZipBackupBlob(name, blob)
      setZips(await listZipBackups())
      showToast(t('storageZipBackupDone'))
    } catch {
      showToast(t('storageExportFailed'))
    } finally {
      setZipBusy(false)
    }
  }

  const restoreZip = async (info: ZipBackupInfo) => {
    setZipBusy(true)
    try {
      const blob = await readZipBackupBlob(info.id)
      if (!blob) {
        throw new Error('missing')
      }
      const file = new File([blob], info.name, { type: 'application/zip' })
      const count = await importHistory(file)
      showToast(t('storageZipRestored', { count }))
      await refresh()
    } catch {
      showToast(t('storageZipRestoreFailed'))
    } finally {
      setZipBusy(false)
    }
  }

  const exportZip = async (info: ZipBackupInfo) => {
    const blob = await readZipBackupBlob(info.id)
    if (blob) {
      downloadBlob(info.name, blob)
    }
  }

  const removeZip = async (info: ZipBackupInfo) => {
    await deleteZipBackup(info.id)
    setConfirmZip(null)
    setZips(await listZipBackups())
    showToast(t('storageZipDeleted'))
  }

  const percent = quota > 0 ? Math.min(100, Math.round((usage / quota) * 100)) : 0

  return (
    <div className={styles.grid}>
      <section className={styles.card}>
        <div className={styles.head}>
          <b>{t('storageUsageTitle')}</b>
          <Button size="s" variant="outlined" disabled={busy} onClick={() => void refresh()}>
            {t('storageRefresh')}
          </Button>
        </div>
        <div className={styles.bar}><i style={{ width: `${percent}%` }} /></div>
        <p className={styles.meta}>
          {formatBytes(usage)} / {quota > 0 ? formatBytes(quota) : '—'} · {percent}%
        </p>
        <div className={styles.stats}>
          <span><b>{sessions}</b>{t('storageSessions')}</span>
          <span><b>{messages}</b>{t('storageMessages')}</span>
          <span><b>{formatBytes(localBytes)}</b>{t('storageLocal')}</span>
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.head}><b>{t('storageBackupTitle')}</b></div>
        <p className={styles.meta}>
          {hot
            ? t('storageHotBackupAt', { time: timeText(hot.createdAt), count: hot.sessionCount })
            : t('storageHotBackupNone')}
        </p>
        <p className={styles.meta}>
          {auto
            ? t('storageAutoBackupAt', { time: timeText(auto.createdAt), count: auto.sessionCount })
            : t('storageAutoBackupNone')}
        </p>
        <div className={styles.actions}>
          <Button size="s" disabled={busy} onClick={() => void backupHot()}>
            {t('storageBackupNow')}
          </Button>
          <Button size="s" variant="outlined" disabled={busy || !nativeBackupAvailable()} onClick={() => void backupAuto()}>
            {t('storageAutoBackupNow')}
          </Button>
        </div>
        {!nativeBackupAvailable() ? <p className={styles.meta}>{t('storageAutoBackupNeedApk')}</p> : null}
      </section>

      <section className={styles.card}>
        <div className={styles.head}>
          <b>{t('storageZipTitle')}</b>
          <Button size="s" disabled={zipBusy} onClick={() => void backupZip()}>
            {t('storageZipBackupNow')}
          </Button>
        </div>
        <p className={styles.meta}>{t('storageZipHint')}</p>
        {zips.length === 0 ? <p className={styles.meta}>{t('storageZipEmpty')}</p> : null}
        <div className={styles.zipList}>
          {zips.map((zip) => (
            <div key={zip.id} className={styles.zipItem}>
              <div className={styles.zipMain}>
                <b>{zip.name}</b>
                <span>{timeText(zip.createdAt)} · {formatBytes(zip.size)}</span>
              </div>
              {confirmZip === zip.id ? (
                <div className={styles.actions}>
                  <Button size="s" variant="danger" disabled={zipBusy} onClick={() => void removeZip(zip)}>
                    {t('packDelete')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => setConfirmZip(null)}>
                    {t('cancel')}
                  </Button>
                </div>
              ) : (
                <div className={styles.actions}>
                  <Button size="s" variant="outlined" disabled={zipBusy} onClick={() => void restoreZip(zip)}>
                    {t('storageZipRestore')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => void exportZip(zip)}>
                    {t('storageExport')}
                  </Button>
                  <Button size="s" variant="dangerOutlined" onClick={() => setConfirmZip(zip.id)}>
                    {t('packDelete')}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className={styles.actions}>
          <Button size="s" variant="outlined" disabled={busy} onClick={() => exportSettings()}>
            {t('storageExportSettings')}
          </Button>
        </div>
      </section>
    </div>
  )
}
