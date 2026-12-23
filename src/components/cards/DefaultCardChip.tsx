import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { setRoleplay, useSettings } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { showToast } from '../base/toastState.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import { useCards } from './cardsStore.js'
import styles from './PersonaChip.module.css'

/** 新对话还没有 session，先选全局默认角色卡；发送后可在会话标题栏再改 */
export const DefaultCardChip = () => {
  const t = useTranslate()
  const activeId = useSettings((state) => state.roleplay.activeCardId)
  const noCardMode = useSettings((state) => state.roleplay.noCardMode ?? 'memory')
  const cards = useCards((state) => state.cards)
  const card = activeId ? cards.find((item) => item.id === activeId) : undefined
  return (
    <Menu
      options={[
        ...cards.map((item) => ({
          key: item.id,
          label: item.name,
          icon:
            activeId === item.id ? (
              <IconCheckOutline16 />
            ) : item.avatar ? (
              <img className={styles.menuAvatar} src={item.avatar} alt="" />
            ) : (
              <span className={styles.menuAvatarFallback}>{item.name.slice(0, 1)}</span>
            ),
          onSelect: () => setRoleplay({ activeCardId: item.id }),
        })),
        {
          key: 'plain',
          label: t('noCardPlain'),
          icon:
            activeId === null && noCardMode === 'plain' ? (
              <IconCheckOutline16 />
            ) : (
              <span className={styles.blank} />
            ),
          onSelect: () => {
            setRoleplay({ activeCardId: null, noCardMode: 'plain' })
            showToast({ key: 'noCardPlainToast' })
          },
        },
        {
          key: 'memory',
          label: t('noCardMemory'),
          icon:
            activeId === null && noCardMode === 'memory' ? (
              <IconCheckOutline16 />
            ) : (
              <span className={styles.blank} />
            ),
          onSelect: () => {
            setRoleplay({ activeCardId: null, noCardMode: 'memory' })
            showToast({ key: 'noCardMemoryToast' })
          },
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
          className={clsx(styles.chip, !card && styles.chipOff)}
          title={t('cardsPersonaChipTitle')}
          onClick={toggle}
        >
          {card?.avatar ? (
            <img className={styles.avatar} src={card.avatar} alt="" />
          ) : (
            <span className={styles.icon}>{card ? card.name.slice(0, 1) : 'C'}</span>
          )}
          <span className={styles.label}>
            {card?.name ??
              (activeId === null
                ? noCardMode === 'memory'
                  ? t('noCardMemory')
                  : t('noCardPlain')
                : t('cardsPersonaNone'))}
          </span>
        </button>
      )}
    </Menu>
  )
}
