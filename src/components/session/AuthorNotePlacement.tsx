import { useTranslate } from '../../i18n/index.js'
import { setAuthorNotePlacement } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import styles from './AuthorNotePlacement.module.css'

/** 作者注放 system 还是聊天记录（默认 chat，离最后一条消息近，权重更高）；chat 时可选深度。 */
export const AuthorNotePlacement = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const position = session.authorNotePosition ?? 'chat'
  const depth = session.authorNoteDepth ?? 4
  return (
    <div className={styles.wrap}>
      <div className={styles.label}>{t('authorNotePosition')}</div>
      <div className={styles.options}>
        <label className={styles.option}>
          <input
            type="radio"
            name={`author-note-position-${session.id}`}
            checked={position === 'system'}
            onChange={() => setAuthorNotePlacement(session.id, 'system', depth)}
          />
          <span>{t('authorNotePositionSystem')}</span>
        </label>
        <label className={styles.option}>
          <input
            type="radio"
            name={`author-note-position-${session.id}`}
            checked={position === 'chat'}
            onChange={() => setAuthorNotePlacement(session.id, 'chat', depth)}
          />
          <span>{t('authorNotePositionChat')}</span>
        </label>
      </div>
      {position === 'chat' ? (
        <label className={styles.depth}>
          <span>{t('authorNoteDepth')}</span>
          <input
            type="number"
            min={0}
            max={20}
            value={depth}
            onChange={(event) =>
              setAuthorNotePlacement(session.id, 'chat', Number(event.target.value))
            }
          />
          <span className={styles.hint}>{t('authorNoteDepthHint')}</span>
        </label>
      ) : null}
    </div>
  )
}
