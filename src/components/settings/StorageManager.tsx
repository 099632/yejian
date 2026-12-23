import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import {
  IconDownloadOutline16,
  IconEllipsisOutline16,
  IconTrashOutline16,
  IconUploadOutline14,
} from '../base/icons.js'
import { Toggle } from '../base/Toggle.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { readPersistState, type PersistState } from '../../services/storageHealth.js'
import { useSettings, setAutoBackup } from '../../services/settings.js'
import {
} from '../../services/chat/store.js'
import { nativeZipBackupAvailable } from '../../services/nativeZipBackup.js'
import {
  chooseNativeBackupFolder,
  clearNativeBackupFolder,
  getNativeBackupFolder,
  nativeBackupFolderAvailable,
  saveZipToNativeBackupFolder,
} from '../../services/nativeBackup.js'
import {
  deleteZipBackup,
  exportZipBackup,
  listZipBackups,
  restoreZipBackup,
  saveZipBackup,
  zipBackupStats,
} from '../../services/chat/zipBackup.js'
import {
  formatBytes,
  measureStorage,
  type StorageUsage,
} from '../../services/storageUsage.js'
import styles from './Settings.module.css'

const timeText = (at: number) =>
  new Date(at).toLocaleString(undefined, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

const Row = ({ label, value }: { label: string; value: string }) => (
  <div className={styles.storageRow}>
    <span className={styles.storageKey}>{label}</span>
    <span className={styles.storageValue}>{value}</span>
  </div>
)

/** 数据与存储：占用统计 + 完整 ZIP 备份 + 备份文件夹 */
export const StorageManager = () => {
  const t = useTranslate()
  const [usage, setUsage] = useState<StorageUsage | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [zips, setZips] = useState(() => listZipBackups())
  const [restoreName, setRestoreName] = useState<string | null>(null)
  const [deleteName, setDeleteName] = useState<string | null>(null)
  const [persist, setPersist] = useState<PersistState>('unsupported')
  const autoBackup = useSettings((state) => state.autoBackup)
  const [folderTick, setFolderTick] = useState(0)
  const backupFolder = (() => {
    void folderTick
    return getNativeBackupFolder()
  })()
  const refreshBackupFolder = () => setFolderTick((value) => value + 1)
  const chooseFolder = () => {
    chooseNativeBackupFolder()
    // 用户选完回到 App 后再刷新显示（原生层写入是异步的）
    setTimeout(refreshBackupFolder, 1200)
    setTimeout(refreshBackupFolder, 2500)
  }

  const refresh = async () => {
    setUsage(await measureStorage())
    setZips(listZipBackups())
    setPersist(await readPersistState())
  }

  const load = async (announce = false) => {
    setBusy(true)
    try {
      await refresh()
      if (announce) {
        showToast(t('storageRefreshed'))
      }
    } catch {
      showToast({ key: 'storageLoadFailed', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    void (async () => {
      setBusy(true)
      try {
        await refresh()
      } catch {
        showToast({ key: 'storageLoadFailed', type: 'error' })
      } finally {
        setBusy(false)
      }
    })()
  }, [])

  const backupNow = async () => {
    if (busy || progress !== null) {
      return
    }
    setBusy(true)
    setProgress(0)
    try {
      const result = await saveZipBackup((done, total) => {
        setProgress(total > 0 ? Math.min(99, Math.round((done / total) * 100)) : 0)
      })
      setProgress(null)
      await refresh()
      showToast(
        result.downloaded
          ? { key: 'zipBackupDownloaded' }
          : {
              key: 'zipBackupDone',
              params: { size: formatBytes(result.size) },
            }
      )
    } catch {
      setProgress(null)
      showToast({ key: 'zipBackupFailed', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const toggleAutoBackup = (enabled: boolean) => {
    setAutoBackup(enabled)
    if (enabled) {
      void backupNow()
    }
  }

  const restore = async (name: string) => {
    setBusy(true)
    try {
      const count = await restoreZipBackup(name)
      setRestoreName(null)
      showToast({ key: 'zipBackupRestored', params: { count } }, { durationMs: 8000 })
      await refresh()
    } catch {
      showToast({ key: 'zipBackupRestoreFailed', type: 'error' })
    } finally {
      setBusy(false)
    }
  }

  const remove = (name: string) => {
    const ok = deleteZipBackup(name)
    setDeleteName(null)
    setZips(listZipBackups())
    showToast(ok ? { key: 'zipBackupDeleted' } : { key: 'storageLoadFailed', type: 'error' })
  }

  const exportBackup = (name: string) => {
    if (!nativeZipBackupAvailable()) {
      showToast({ key: 'zipBackupExportUnsupported', type: 'error' })
      return
    }
    // 用户设置过备份文件夹就写进去，否则写默认「下载/夜笺」
    const ok = backupFolder ? saveZipToNativeBackupFolder(name) : exportZipBackup(name)
    showToast(ok ? { key: 'backupExportDone' } : { key: 'backupExportFailed', type: 'error' })
  }

  const percent = usage && usage.quota > 0 ? Math.min(100, (usage.usage / usage.quota) * 100) : 0
  const zip = zipBackupStats()
  const persistText =
    persist === 'granted'
      ? t('storagePersistGranted')
      : persist === 'denied'
        ? t('storagePersistDenied')
        : t('storagePersistUnsupportedShort')
  const selected = restoreName ? zips.find((item) => item.name === restoreName) : null

  return (
    <section className={styles.storageCard}>
      <div className={styles.storageHead}>
        <div>
          <div className={styles.label}>{t('storageTitle')}</div>
          <div className={styles.description}>
            {usage
              ? t('storageUsageSummary', {
                  used: formatBytes(usage.usage),
                  quota: formatBytes(usage.quota),
                  percent: percent < 1 && usage.usage > 0 ? '<1' : Math.round(percent).toString(),
                })
              : t('storageLoading')}
          </div>
        </div>
        <div className={styles.transferActions}>
          <Button size="s" variant="outlined" disabled={busy} onClick={() => void load(true)}>
            {t('storageRefresh')}
          </Button>
          <Button
            size="s"
            variant="outlined"
            disabled={busy}
            onClick={() => void backupNow()}
          >
            {progress !== null ? t('zipBackupRunning', { percent: progress }) : t('zipBackupNow')}
          </Button>
        </div>
      </div>

      {usage ? (
        <>
          <div className={styles.storageBar}>
            <div className={styles.storageBarFill} style={{ width: `${Math.max(percent, 1)}%` }} />
          </div>
          <div className={styles.storageGrid}>
            <Row
              label={t('storageSessions')}
              value={`${usage.sessions.count} · ${formatBytes(usage.sessions.bytes)}`}
            />
            <Row
              label={t('storageFiles')}
              value={`${usage.files.count} · ${formatBytes(usage.files.bytes)}`}
            />
            <Row label={t('storageLocalStorage')} value={formatBytes(usage.localStorage.bytes)} />
            <Row label={t('storagePersist')} value={persistText} />
            <Row
              label={t('storageNativeStore')}
              value={
                usage.nativeStore
                  ? `${usage.nativeStore.count} · ${formatBytes(usage.nativeStore.bytes)}`
                  : t('storageApkOnly')
              }
            />
            <Row
              label={t('storageZipBackups')}
              value={
                zip.count > 0
                  ? `${zip.count} · ${formatBytes(zip.bytes)}`
                  : t('zipBackupEmptyShort')
              }
            />
          </div>

          <div className={styles.storageHead} style={{ marginTop: 14 }}>
            <div className={styles.label}>{t('zipBackupTitle')}</div>
            <span className={styles.storageMeta}>
              {zips.length > 0 ? t('storageBackupCount', { count: zips.length }) : ''}
            </span>
          </div>
          <p className={styles.storageTip}>{t('zipBackupHint')}</p>

          {nativeZipBackupAvailable() ? (
            <div className={styles.storageRow} style={{ marginTop: 8, alignItems: 'center' }}>
              <div>
                <div className={styles.label}>{t('zipAutoTitle')}</div>
                <div className={styles.storageTip} style={{ marginTop: 2 }}>
                  {t('zipAutoHint')}
                </div>
              </div>
              <Toggle
                label={t('zipAutoTitle')}
                checked={autoBackup}
                onChange={toggleAutoBackup}
              />
            </div>
          ) : (
            <p className={styles.storageTip}>{t('zipBackupWebOnly')}</p>
          )}

          {nativeBackupFolderAvailable() ? (
            <div className={styles.storageRow} style={{ marginTop: 8, alignItems: 'center' }}>
              <div>
                <div className={styles.label}>{t('backupFolderTitle')}</div>
                <div className={styles.storageTip} style={{ marginTop: 2 }}>
                  {backupFolder || t('backupFolderDefault')}
                </div>
              </div>
              <div className={styles.transferActions}>
                <Button size="s" variant="outlined" onClick={chooseFolder}>
                  {t('backupFolderChoose')}
                </Button>
                {backupFolder ? (
                  <Button
                    size="s"
                    variant="outlined"
                    onClick={() => {
                      clearNativeBackupFolder()
                      refreshBackupFolder()
                    }}
                  >
                    {t('backupFolderReset')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {zips.length === 0 ? (
            <p className={styles.storageTip}>{t('zipBackupEmptyShort')}</p>
          ) : (
            <div className={styles.backupList}>
              {zips.slice(0, 8).map((item) => (
                <div key={item.name} className={styles.backupRow}>
                  <div className={styles.backupNames}>
                    <span className={styles.backupTitle}>{item.name}</span>
                    <span className={styles.backupMeta}>
                      {timeText(item.at)} · {formatBytes(item.size)}
                    </span>
                  </div>
                  <Menu
                    options={[
                      {
                        key: 'restore',
                        label: t('storageBackupRestore'),
                        icon: <IconDownloadOutline16 />,
                        onSelect: () => setRestoreName(item.name),
                      },
                      {
                        key: 'export',
                        label: t('backupExport'),
                        icon: <IconUploadOutline14 />,
                        onSelect: () => exportBackup(item.name),
                      },
                      {
                        key: 'delete',
                        label: t('backupDelete'),
                        icon: <IconTrashOutline16 />,
                        danger: true,
                        onSelect: () => setDeleteName(item.name),
                      },
                    ]}
                  >
                    {({ toggle }) => (
                      <IconButton
                        icon={<IconEllipsisOutline16 />}
                        tooltip={t('more')}
                        onClick={toggle}
                        disabled={busy}
                      />
                    )}
                  </Menu>
                </div>
              ))}
            </div>
          )}

        </>
      ) : null}

      {deleteName ? (
        <Modal
          title={t('zipBackupDeleteTitle')}
          closable
          onClose={() => setDeleteName(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setDeleteName(null)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" size="m" onClick={() => remove(deleteName)}>
                {t('backupDelete')}
              </Button>
            </>
          }
        >
          <p className={styles.hint}>{t('zipBackupDeleteBody')}</p>
        </Modal>
      ) : null}

      {selected ? (
        <Modal
          title={t('zipBackupRestoreTitle')}
          closable
          onClose={() => setRestoreName(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setRestoreName(null)}>
                {t('cancel')}
              </Button>
              <Button size="m" disabled={busy} onClick={() => void restore(selected.name)}>
                {t('storageBackupRestore')}
              </Button>
            </>
          }
        >
          <p className={styles.hint}>
            {t('zipBackupRestoreBody', {
              time: timeText(selected.at),
              size: formatBytes(selected.size),
            })}
          </p>
        </Modal>
      ) : null}

    </section>
  )
}
