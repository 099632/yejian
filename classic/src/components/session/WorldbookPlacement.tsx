import { useTranslate } from '../../i18n/index.js'
import { setWorldbookPlacement } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import styles from './AuthorNotePlacement.module.css'

/** 世界书放 system 还是聊天记录；chat 时可选距末尾的消息数。 */
export const WorldbookPlacement = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const position = session.worldbookPosition ?? 'system'
  const depth = session.worldbookDepth ?? 4
  return (
    <div className={styles.wrap}>
      <div className={styles.label}>{t('worldbookPosition')}</div>
      <div className={styles.options}>
        <label className={styles.option}>
          <input
            type="radio"
            name={`worldbook-position-${session.id}`}
            checked={position === 'system'}
            onChange={() => setWorldbookPlacement(session.id, 'system', depth)}
          />
          <span>{t('worldbookPositionSystem')}</span>
        </label>
        <label className={styles.option}>
          <input
            type="radio"
            name={`worldbook-position-${session.id}`}
            checked={position === 'chat'}
            onChange={() => setWorldbookPlacement(session.id, 'chat', depth)}
          />
          <span>{t('worldbookPositionChat')}</span>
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
              setWorldbookPlacement(session.id, 'chat', Number(event.target.value))
            }
          />
          <span className={styles.hint}>{t('authorNoteDepthHint')}</span>
        </label>
      ) : null}
    </div>
  )
}
