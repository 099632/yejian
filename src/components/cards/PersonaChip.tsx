import clsx from 'clsx'
import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { type CharacterCard } from '../../services/cards.js'
import { useCards } from './cardsStore.js'
import { setSessionCard, toggleGroupMute } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import styles from './PersonaChip.module.css'
import { GroupSettings } from './GroupSettings.js'

/** 解析本会话实际使用的人设：会话显式绑定优先，其次默认卡。 */
export const resolveSessionCard = (
  session: Session,
  defaultCardId: string | null,
  cards: CharacterCard[]
): CharacterCard | undefined => {
  const id = session.cardId === undefined ? defaultCardId : session.cardId
  return id ? cards.find((card) => card.id === id) : undefined
}

/** 会话标题栏的人设 chip：点开可切本对话的角色卡、跟随默认或不用。 */
export const PersonaChip = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false)
  const defaultCardId = useSettings((state) => state.roleplay.activeCardId)
  const cards = useCards((state) => state.cards)
  const card = resolveSessionCard(session, defaultCardId, cards)
  const groupSize = session.groupCardIds?.length ?? 0
  const current = session.cardId === undefined ? 'default' : (session.cardId ?? 'none')
  if (groupSize > 1) {
    const members = (session.groupCardIds ?? [])
      .map((id) => cards.find((item) => item.id === id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
    return (
      <>
      <Menu
        options={[
          ...members.map((member) => {
            const muted = session.groupMuted?.includes(member.id) ?? false
            return {
              key: member.id,
              label: `${member.name}${muted ? ` · ${t('cardsGroupMuted')}` : ''}`,
              icon: muted ? <span className={styles.blank} /> : <IconCheckOutline16 />,
              onSelect: () => toggleGroupMute(session.id, member.id),
            }
          }),
          {
            key: 'settings',
            label: t('cardsGroupSettings'),
            icon: <IconSettingsOutline16 />,
            onSelect: () => setGroupSettingsOpen(true),
          },
          {
            key: 'manage',
            label: t('cardsManage'),
            icon: <IconSettingsOutline16 />,
            onSelect: () => openSettings('cards'),
          },
        ]}
      >
        {({ toggle }) => (
          <button
            type="button"
            className={clsx(styles.chip, styles.chipGroup)}
            title={t('cardsGroupChat')}
            onClick={toggle}
          >
            <span className={styles.icon}>群</span>
            <span className={styles.label}>
              {t('cardsGroupChat')} · {groupSize}
            </span>
          </button>
        )}
      </Menu>
      <GroupSettings session={session} open={groupSettingsOpen} onClose={() => setGroupSettingsOpen(false)} />
      </>
    )
  }
  return (
    <Menu
      options={[
        {
          key: 'default',
          label: t('cardsFollowDefault'),
          icon: current === 'default' ? <IconCheckOutline16 /> : <span className={styles.blank} />,
          onSelect: () => setSessionCard(session.id, undefined),
        },
        {
          key: 'none',
          label: t('cardsPersonaNone'),
          icon: current === 'none' ? <IconCheckOutline16 /> : <span className={styles.blank} />,
          onSelect: () => setSessionCard(session.id, null),
        },
        ...cards.map((item) => ({
          key: item.id,
          label: item.name,
          icon:
            current === item.id ? (
              <IconCheckOutline16 />
            ) : item.avatar ? (
              <img className={styles.menuAvatar} src={item.avatar} alt="" />
            ) : (
              <span className={styles.menuAvatarFallback}>{item.name.slice(0, 1)}</span>
            ),
          onSelect: () => setSessionCard(session.id, item.id),
        })),
        {
          key: 'manage',
          label: t('cardsManage'),
          icon: <IconSettingsOutline16 />,
          onSelect: () => openSettings('cards'),
        },
      ]}
    >
      {({ toggle }) => (
        <button
          type="button"
          className={clsx(styles.chip, !card && styles.chipOff)}
          title={t('cardsPersonaChipTitle')}
          onClick={toggle}
        >
          {card?.avatar ? (
            <img className={styles.avatar} src={card.avatar} alt="" />
          ) : (
            <span className={styles.icon}>{card ? card.name.slice(0, 1) : 'C'}</span>
          )}
          <span className={styles.label}>{card?.name ?? t('cardsPersonaNone')}</span>
        </button>
      )}
    </Menu>
  )
}
