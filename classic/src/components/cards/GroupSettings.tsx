import { useTranslate } from '../../i18n/index.js'
import {
  setGroupTalkativeness,
  toggleGroupMute,
} from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { useCards } from './cardsStore.js'
import styles from './GroupSettings.module.css'

/** 群聊成员设置：静音 + 主动发言概率；至少保留一个可发言成员 */
export const GroupSettings = ({
  session,
  open,
  onClose,
}: {
  session: Session
  open: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const cards = useCards((state) => state.cards)
  if (!open) {
    return null
  }
  const members = (session.groupCardIds ?? [])
    .map((id) => cards.find((card) => card.id === id))
    .filter((card): card is NonNullable<typeof card> => Boolean(card))
  return (
    <Modal
      title={t('cardsGroupSettings')}
      closable
      onClose={onClose}
      className={styles.modal}
      footer={
        <Button size="m" onClick={onClose}>
          {t('composerDone')}
        </Button>
      }
    >
      <p className={styles.hint}>{t('cardsGroupSettingsHint')}</p>
      <div className={styles.list}>
        {members.map((card) => {
          const muted = session.groupMuted?.includes(card.id) ?? false
          const talk = session.groupTalkativeness?.[card.id] ?? 100
          return (
            <div key={card.id} className={styles.row}>
              <label className={styles.name}>
                <input
                  type="checkbox"
                  checked={!muted}
                  onChange={() => toggleGroupMute(session.id, card.id)}
                />
                <span>{card.name}</span>
              </label>
              <input
                className={styles.range}
                type="range"
                min={0}
                max={100}
                step={5}
                value={talk}
                disabled={muted}
                aria-label={t('cardsGroupTalkativeness')}
                onChange={(event) =>
                  setGroupTalkativeness(session.id, card.id, Number(event.target.value))
                }
              />
              <span className={styles.value}>{muted ? '—' : `${talk}%`}</span>
            </div>
          )
        })}
      </div>
      <p className={styles.foot}>{t('cardsGroupTalkativenessHint')}</p>
    </Modal>
  )
}
