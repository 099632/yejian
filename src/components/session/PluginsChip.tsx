import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { BUILTIN_PLUGINS } from '../../services/plugins/registry.js'
import { usePluginStore } from '../../services/plugins/store.js'
import { setSessionPluginBinding } from '../../services/chat/store.js'
import { useSettings } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { Menu } from '../base/Menu.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import styles from '../cards/PersonaChip.module.css'

/** 会话头「插件」：本场启用/关闭内置插件 */
export const PluginsChip = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const pluginEnabled = usePluginStore((state) => state.enabled)
  const active = BUILTIN_PLUGINS.filter((plugin) => {
    const binding = session.pluginBindings?.[plugin.id]
    return binding ?? pluginEnabled[plugin.id] === true
  })
  return (
    <Menu
      options={[
        ...BUILTIN_PLUGINS.map((plugin) => ({
          key: plugin.id,
          label: plugin.name[locale],
          icon: active.some((item) => item.id === plugin.id) ? (
            <IconCheckOutline16 />
          ) : (
            <span className={styles.blank} />
          ),
          onSelect: () =>
            setSessionPluginBinding(
              session.id,
              plugin.id,
              !(session.pluginBindings?.[plugin.id] ?? pluginEnabled[plugin.id] === true)
            ),
        })),
        {
          key: 'manage',
          label: t('pluginsManage'),
          icon: <IconSettingsOutline16 />,
          onSelect: () => openSettings('plugins'),
        },
      ]}
    >
      {({ toggle }) => (
        <button
          type="button"
          className={clsx(styles.chip, active.length === 0 && styles.chipOff)}
          title={t('sessionPluginsTitle')}
          onClick={toggle}
        >
          <span className={styles.icon}>插</span>
          <span className={styles.label}>
            {active.length > 0
              ? t('sessionPluginsCount', { count: active.length })
              : t('sessionPlugins')}
          </span>
        </button>
      )}
    </Menu>
  )
}
