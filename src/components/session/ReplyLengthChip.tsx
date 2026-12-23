import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { ReplyLengthSelector } from './ReplyLengthSelector.js'
import styles from './AuthorNoteChip.module.css'

/** 桌面顶栏的「篇幅」入口：本场目标字数 */
export const ReplyLengthChip = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const value = session.replyMinChars
  const label =
    value === undefined
      ? t('replyTargetDefault')
      : value > 0
        ? t('replyTargetPreset', { count: value })
        : t('replyTargetUnlimited')
  return (
    <>
      <button
        type="button"
        className={`${styles.chip} ${value === undefined ? styles.empty : ''}`}
        title={t('replyLengthTitle')}
        onClick={() => setOpen(true)}
      >
        <span className={styles.mark}>幅</span>
        <span className={styles.label}>{label}</span>
      </button>
      {open ? (
        <Modal
          title={t('replyLengthTitle')}
          closable
          onClose={() => setOpen(false)}
          className={styles.modal}
          footer={
            <Button size="m" onClick={() => setOpen(false)}>
              {t('composerDone')}
            </Button>
          }
        >
          <ReplyLengthSelector session={session} />
        </Modal>
      ) : null}
    </>
  )
}
