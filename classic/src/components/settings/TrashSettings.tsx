import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import {
  clearTrash,
  purgeTrashItem,
  restoreTrashItem,
  useTrash,
} from '../../services/trash.js'
import styles from './Settings.module.css'

const KIND_LABEL = {
  card: 'trashKindCard',
  persona: 'trashKindPersona',
  worldbook: 'trashKindWorldbook',
  cardBookEntry: 'trashKindCardBookEntry',
} as const

const timeText = (time: number) => {
  const date = new Date(time)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** 回收站：已删除角色卡/人设/世界书条目，可恢复或彻底删除。 */
export const TrashSettings = () => {
  const t = useTranslate()
  const items = useTrash((state) => state.items)
  const [purgeId, setPurgeId] = useState<string | null>(null)

  return (
    <div className={styles.about}>
      <div className={styles.aboutItem}>
        <div className={styles.aboutTitle}>{t('trashTitle')}</div>
        <p>{t('trashHint', { days: 7 })}</p>
        {items.length === 0 ? <p className={styles.hint}>{t('trashEmpty')}</p> : null}
        <div className={styles.trashList}>
          {items.map((item) => (
            <div key={item.id} className={styles.trashRow}>
              <div>
                <b>{item.label}</b>
                <span className={styles.trashMeta}>
                  {t(KIND_LABEL[item.kind])} · {timeText(item.deletedAt)}
                </span>
              </div>
              <div className={styles.transferActions}>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => {
                    const ok = restoreTrashItem(item)
                    showToast(ok ? t('trashRestored') : t('trashRestoreFailed'))
                    if (ok) {
                      purgeTrashItem(item.id)
                    }
                  }}
                >
                  {t('trashRestore')}
                </Button>
                <Button size="s" variant="dangerOutlined" onClick={() => setPurgeId(item.id)}>
                  {t('trashDelete')}
                </Button>
              </div>
            </div>
          ))}
        </div>
        {items.length > 0 ? (
          <Button size="s" variant="outlined" onClick={() => clearTrash()}>
            {t('trashClear')}
          </Button>
        ) : null}
      </div>
      {purgeId ? (
        <Modal
          title={t('trashDeleteTitle')}
          closable
          onClose={() => setPurgeId(null)}
          footer={
            <>
              <Button size="m" variant="outlined" onClick={() => setPurgeId(null)}>
                {t('cancel')}
              </Button>
              <Button
                size="m"
                variant="danger"
                onClick={() => {
                  purgeTrashItem(purgeId)
                  setPurgeId(null)
                  showToast(t('trashDeleted'))
                }}
              >
                {t('trashDelete')}
              </Button>
            </>
          }
        >
          <p>{t('trashDeleteBody')}</p>
        </Modal>
      ) : null}
    </div>
  )
}
