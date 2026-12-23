import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { useSettings, setRoleplay } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import { usePersonas } from './personasStore.js'
import styles from '../cards/PersonaChip.module.css'

/** 标题栏的「我」：切换用户自己的设定卡，和角色卡分开 */
export const UserPersonaChip = () => {
  const t = useTranslate()
  const activeId = useSettings((state) => state.roleplay.activePersonaId)
  const personas = usePersonas((state) => state.personas)
  const persona = activeId ? personas.find((item) => item.id === activeId) : undefined
  return (
    <Menu
      options={[
        ...personas.map((item) => ({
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
          onSelect: () => setRoleplay({ activePersonaId: item.id }),
        })),
        {
          key: 'none',
          label: t('personaNone'),
          icon: activeId === null ? <IconCheckOutline16 /> : <span className={styles.blank} />,
          onSelect: () => setRoleplay({ activePersonaId: null }),
        },
        {
          key: 'manage',
          label: t('personaManage'),
          icon: <IconSettingsOutline16 />,
          onSelect: () => openSettings('persona'),
        },
      ]}
    >
      {({ toggle }) => (
        <button
          type="button"
          className={clsx(styles.chip, !persona && styles.chipOff)}
          title={t('personaChipTitle')}
          onClick={toggle}
        >
          {persona?.avatar ? (
            <img className={styles.avatar} src={persona.avatar} alt="" />
          ) : (
            <span className={styles.icon}>{persona ? persona.name.slice(0, 1) : '我'}</span>
          )}
          <span className={styles.label}>{persona?.name ?? t('personaNone')}</span>
        </button>
      )}
    </Menu>
  )
}
