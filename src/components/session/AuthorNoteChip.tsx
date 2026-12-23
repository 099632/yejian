import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setAuthorNote } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './AuthorNoteChip.module.css'
import { AuthorNotePlacement } from './AuthorNotePlacement.js'
import { WorldbookPlacement } from './WorldbookPlacement.js'

/** 当前会话的临时导演提示；只影响这一场对话 */
export const AuthorNoteChip = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(session.authorNote ?? '')
  const hasNote = Boolean(session.authorNote?.trim())
  const save = () => {
    setAuthorNote(session.id, text)
    setOpen(false)
  }
  return (
    <>
      <button
        type="button"
        className={`${styles.chip} ${hasNote ? '' : styles.empty}`}
        title={t('authorNoteTitle')}
        onClick={() => {
          setText(session.authorNote ?? '')
          setOpen(true)
        }}
      >
        <span className={styles.mark}>注</span>
        <span className={styles.label}>{t('authorNoteChip')}</span>
      </button>
      {open ? (
        <Modal
          title={t('authorNoteTitle')}
          closable
          onClose={() => setOpen(false)}
          className={styles.modal}
          footer={
            <>
              <Button
                variant="outlined"
                size="m"
                onClick={() => {
                  setAuthorNote(session.id, '')
                  setText('')
                  setOpen(false)
                }}
              >
                {t('authorNoteClear')}
              </Button>
              <Button size="m" onClick={save}>
                {t('save')}
              </Button>
            </>
          }
        >
          <p className={styles.hint}>{t('authorNoteHint')}</p>
          <AuthorNotePlacement session={session} />
          <WorldbookPlacement session={session} />
          <textarea
            className={styles.textarea}
            rows={7}
            value={text}
            placeholder={t('authorNotePlaceholder')}
            onChange={(event) => setText(event.target.value)}
          />
        </Modal>
      ) : null}
    </>
  )
}
