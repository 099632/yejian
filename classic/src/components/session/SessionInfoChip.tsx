import { useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { setSessionCard, setAuthorNote } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { setRoleplay, useSettings } from '../../services/settings.js'
import { useCards } from '../cards/cardsStore.js'
import { usePersonas } from '../personas/personasStore.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { GroupSettings } from '../cards/GroupSettings.js'
import { AuthorNotePlacement } from './AuthorNotePlacement.js'
import { ReplyLengthSelector } from './ReplyLengthSelector.js'
import { WorldbookPlacement } from './WorldbookPlacement.js'
import styles from './SessionInfoChip.module.css'

/** 移动端把角色、我的人设、作者注收进一个小入口，避免顶栏堆一排名字 */
export const SessionInfoChip = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [groupOpen, setGroupOpen] = useState(false)
  const [note, setNote] = useState(session.authorNote ?? '')
  const defaultCardId = useSettings((state) => state.roleplay.activeCardId)
  const activePersonaId = useSettings((state) => state.roleplay.activePersonaId)
  const cards = useCards((state) => state.cards)
  const personas = usePersonas((state) => state.personas)
  const groupSize = session.groupCardIds?.length ?? 0
  const cardId = session.cardId === undefined ? defaultCardId : session.cardId
  const card = cardId ? cards.find((item) => item.id === cardId) : undefined
  const isGroup = groupSize > 1
  const triggerName = isGroup ? t('cardsGroupChat') : (card?.name ?? t('cardsPersonaNone'))
  const triggerInitial = isGroup ? '群' : card ? card.name.slice(0, 1) : '设'
  return (
    <>
      <button
        type="button"
        className={styles.trigger}
        title={`${t('sessionInfoTitle')} · ${triggerName}`}
        aria-label={t('sessionInfoTitle')}
        onClick={() => {
          setNote(session.authorNote ?? '')
          setOpen(true)
        }}
      >
        {!isGroup && card?.avatar ? (
          <img className={styles.triggerAvatar} src={card.avatar} alt="" />
        ) : (
          <span className={styles.triggerInitial}>{triggerInitial}</span>
        )}
        {session.authorNote?.trim() ? <i className={styles.noteDot} /> : null}
      </button>
      {open ? (
        <Modal
          title={t('sessionInfoTitle')}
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
                  setNote('')
                  setOpen(false)
                }}
              >
                {t('authorNoteClear')}
              </Button>
              <Button
                size="m"
                onClick={() => {
                  setAuthorNote(session.id, note)
                  setOpen(false)
                }}
              >
                {t('composerDone')}
              </Button>
            </>
          }
        >
          <div className={styles.scroll}>
            <div className={styles.sectionTitle}>{t('sessionInfoRole')}</div>
            {isGroup ? (
              <>
                <div className={styles.groupLine}>
                  <span>{t('cardsGroupChat')} · {groupSize}</span>
                  <button type="button" className={styles.manage} onClick={() => setGroupOpen(true)}>
                    {t('cardsGroupSettings')}
                  </button>
                </div>
                <div className={styles.memberLine}>
                  {(session.groupCardIds ?? [])
                    .map((id) => cards.find((item) => item.id === id)?.name)
                    .filter(Boolean)
                    .join('、')}
                </div>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={clsx(styles.row, session.cardId === undefined && styles.rowActive)}
                  onClick={() => setSessionCard(session.id, undefined)}
                >
                  <span className={styles.rowInitial}>默</span>
                  <span className={styles.rowName}>{t('cardsFollowDefault')}</span>
                  {session.cardId === undefined ? <IconCheckOutline16 /> : null}
                </button>
                <button
                  type="button"
                  className={clsx(styles.row, session.cardId === null && styles.rowActive)}
                  onClick={() => setSessionCard(session.id, null)}
                >
                  <span className={styles.rowInitial}>×</span>
                  <span className={styles.rowName}>{t('cardsPersonaNone')}</span>
                  {session.cardId === null ? <IconCheckOutline16 /> : null}
                </button>
                {cards.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={clsx(styles.row, session.cardId === item.id && styles.rowActive)}
                    onClick={() => setSessionCard(session.id, item.id)}
                  >
                    {item.avatar ? (
                      <img className={styles.rowAvatar} src={item.avatar} alt="" />
                    ) : (
                      <span className={styles.rowInitial}>{item.name.slice(0, 1)}</span>
                    )}
                    <span className={styles.rowName}>{item.name}</span>
                    {session.cardId === item.id ? <IconCheckOutline16 /> : null}
                  </button>
                ))}
                <button
                  type="button"
                  className={styles.manage}
                  onClick={() => {
                    setOpen(false)
                    openSettings('cards')
                  }}
                >
                  <IconSettingsOutline16 />
                  {t('cardsManage')}
                </button>
              </>
            )}

            <div className={styles.sectionTitle}>{t('sessionInfoMe')}</div>
            {personas.map((item) => (
              <button
                key={item.id}
                type="button"
                className={clsx(styles.row, activePersonaId === item.id && styles.rowActive)}
                onClick={() => setRoleplay({ activePersonaId: item.id })}
              >
                {item.avatar ? (
                  <img className={styles.rowAvatar} src={item.avatar} alt="" />
                ) : (
                  <span className={styles.rowInitial}>{item.name.slice(0, 1)}</span>
                )}
                <span className={styles.rowName}>{item.name}</span>
                {activePersonaId === item.id ? <IconCheckOutline16 /> : null}
              </button>
            ))}
            <button
              type="button"
              className={clsx(styles.row, activePersonaId === null && styles.rowActive)}
              onClick={() => setRoleplay({ activePersonaId: null })}
            >
              <span className={styles.rowInitial}>×</span>
              <span className={styles.rowName}>{t('personaNone')}</span>
              {activePersonaId === null ? <IconCheckOutline16 /> : null}
            </button>
            <button
              type="button"
              className={styles.manage}
              onClick={() => {
                setOpen(false)
                openSettings('persona')
              }}
            >
              <IconSettingsOutline16 />
              {t('personaManage')}
            </button>

            <div className={styles.sectionTitle}>{t('replyLengthTitle')}</div>
            <ReplyLengthSelector session={session} />

            <div className={styles.sectionTitle}>{t('authorNoteChip')}</div>
            <AuthorNotePlacement session={session} />
            <WorldbookPlacement session={session} />
            <textarea
              className={styles.note}
              rows={6}
              value={note}
              placeholder={t('authorNotePlaceholder')}
              onChange={(event) => setNote(event.target.value)}
            />
            <p className={styles.hint}>{t('authorNoteHint')}</p>
          </div>
        </Modal>
      ) : null}
      <GroupSettings session={session} open={groupOpen} onClose={() => setGroupOpen(false)} />
    </>
  )
}
