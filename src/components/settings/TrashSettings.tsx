import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import {
  clearTrash,
  purgeTrashItem,
  restoreTrashItem,
  useTrash,
  type TrashItem,
} from '../../services/trash.js'
import {
  loadTrash,
  purgeSessionFromTrash,
  restoreSessionFromTrash,
} from '../../services/chat/store.js'
import { purgeExpiredTrashedSessions } from '../../services/chat/db.js'
import styles from './Settings.module.css'

type LabelKey = Parameters<ReturnType<typeof useTranslate>>[0]

const KIND_LABEL: Record<TrashItem['kind'], LabelKey> = {
  card: 'trashKindCard',
  persona: 'trashKindPersona',
  worldbook: 'trashKindWorldbook',
  cardBookEntry: 'trashKindCardBookEntry',
  apiCard: 'trashKindApiCard',
  messages: 'trashKindMessages',
  sessionSnapshot: 'trashKindSessionSnapshot',
}

const timeText = (time: number) => {
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 回收站：已删除的其他内容（可恢复）+ 已删除的对话 */
export const TrashSettings = () => {
  const t = useTranslate()
  const items = useTrash((state) => state.items)
  const [sessions, setSessions] = useState<Awaited<ReturnType<typeof loadTrash>>>([])
  const [busy, setBusy] = useState(false)
  const [purgeId, setPurgeId] = useState<string | null>(null)
  const [purgeSessionId, setPurgeSessionId] = useState<string | null>(null)

  const refresh = async () => setSessions(await loadTrash())

  useEffect(() => {
    // 打开回收站时顺手清掉过期记录
    void purgeExpiredTrashedSessions().then(() => refresh())
  }, [])

  const restoreOther = async (item: TrashItem) => {
    // 消息快照要异步写回会话，其它类型是同步恢复
    if (await restoreTrashItem(item)) {
      purgeTrashItem(item.id)
      showToast({ key: 'trashRestored' })
    } else {
      showToast({ key: 'storageLoadFailed', type: 'error' })
    }
  }

  const restoreSession = async (id: string) => {
    setBusy(true)
    const ok = await restoreSessionFromTrash(id)
    setBusy(false)
    showToast(ok ? { key: 'trashRestored' } : { key: 'storageLoadFailed', type: 'error' })
    await refresh()
  }

  const purgeSession = async (id: string) => {
    setBusy(true)
    const ok = await purgeSessionFromTrash(id)
    setBusy(false)
    setPurgeSessionId(null)
    showToast(ok ? { key: 'trashPurged' } : { key: 'storageLoadFailed', type: 'error' })
    await refresh()
  }

  return (
    <div>
      <p className={styles.storageTip}>{t('trashRetentionHint')}</p>
      <div className={styles.storageHead}>
        <div className={styles.label}>{t('trashOtherTitle')}</div>
        {items.length > 0 ? (
          <Button size="s" variant="outlined" onClick={() => clearTrash()}>
            {t('trashClearAll')}
          </Button>
        ) : null}
      </div>
      <p className={styles.storageTip}>{t('trashOtherHint')}</p>
      {items.length === 0 ? (
        <p className={styles.storageTip}>{t('trashEmpty')}</p>
      ) : (
        <div className={styles.backupList}>
          {items
            .slice()
            .reverse()
            .map((item) => (
              <div key={item.id} className={styles.backupRow}>
                <div className={styles.backupNames}>
                  <span className={styles.backupTitle}>
                    {item.label}
                    <span className={styles.backupMeta}> · {t(KIND_LABEL[item.kind])}</span>
                  </span>
                  <span className={styles.backupMeta}>{timeText(item.deletedAt)}</span>
                  {item.kind === 'sessionSnapshot' ? (
                    <span className={styles.backupMeta}>{t('trashSessionSnapshotHint')}</span>
                  ) : null}
                </div>
                <div className={styles.transferActions}>
                  <Button size="s" variant="outlined" onClick={() => void restoreOther(item)}>
                    {t('trashRestore')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => setPurgeId(item.id)}>
                    {t('trashPurge')}
                  </Button>
                </div>
              </div>
            ))}
        </div>
      )}

      <div className={styles.storageHead} style={{ marginTop: 16 }}>
        <div className={styles.label}>{t('trashConversationTitle')}</div>
      </div>
      <p className={styles.storageTip}>{t('trashHint')}</p>
      {sessions.length === 0 ? (
        <p className={styles.storageTip}>{t('trashEmpty')}</p>
      ) : (
        <div className={styles.backupList}>
          {sessions.slice(0, 20).map((item) => (
            <div key={item.id} className={styles.backupRow}>
              <div className={styles.backupNames}>
                <span className={styles.backupTitle}>{item.title}</span>
                <span className={styles.backupMeta}>
                  {timeText(item.deletedAt)} · {t('trashMessages', { count: item.messageCount })}
                </span>
              </div>
              <div className={styles.transferActions}>
                <Button
                  size="s"
                  variant="outlined"
                  disabled={busy}
                  onClick={() => void restoreSession(item.id)}
                >
                  {t('trashRestore')}
                </Button>
                <Button size="s" variant="outlined" onClick={() => setPurgeSessionId(item.id)}>
                  {t('trashPurge')}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {purgeId ? (
        <Modal
          title={t('trashPurgeConfirmTitle')}
          closable
          onClose={() => setPurgeId(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setPurgeId(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="m"
                onClick={() => {
                  purgeTrashItem(purgeId)
                  setPurgeId(null)
                }}
              >
                {t('trashPurge')}
              </Button>
            </>
          }
        >
          <p className={styles.hint}>{t('trashPurgeConfirmBody')}</p>
        </Modal>
      ) : null}

      {purgeSessionId ? (
        <Modal
          title={t('trashPurgeConfirmTitle')}
          closable
          onClose={() => setPurgeSessionId(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setPurgeSessionId(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                size="m"
                disabled={busy}
                onClick={() => void purgeSession(purgeSessionId)}
              >
                {t('trashPurge')}
              </Button>
            </>
          }
        >
          <p className={styles.hint}>{t('trashPurgeConfirmBody')}</p>
        </Modal>
      ) : null}
    </div>
  )
}
