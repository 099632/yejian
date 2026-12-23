import { Button } from '../base/Button.js'
import { Toggle } from '../base/Toggle.js'
import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import { BUILTIN_PLUGINS, type PluginPermission } from '../../services/plugins/registry.js'
import { usePluginStore } from '../../services/plugins/store.js'
import { SettingCell } from './SettingCell.js'
import styles from './Settings.module.css'

const permissionLabel = (permission: PluginPermission, zh: boolean) => {
  const labels: Record<PluginPermission, { zh: string; en: string }> = {
    'variables:read': { zh: '读变量', en: 'read variables' },
    'variables:write': { zh: '写变量', en: 'write variables' },
    'chat:read': { zh: '读对话', en: 'read chat' },
    generate: { zh: '发起生成', en: 'generate' },
    'ui:slot': { zh: '界面插槽', en: 'UI slot' },
  }
  return labels[permission][zh ? 'zh' : 'en']
}

/** 设置 → 插件：默认全关，导入卡声明需要时再提示启用。 */
export const PluginsSettings = () => {
  const t = useTranslate()
  const locale = useSettings((state) => state.locale)
  const zh = locale === 'zh-CN'
  const enabled = usePluginStore((state) => state.enabled)
  const toggle = usePluginStore((state) => state.toggle)
  const disableAll = usePluginStore((state) => state.disableAll)

  return (
    <>
      <div className={styles.sectionLabel}>{t('pluginsBuiltinGroup')}</div>
      <p className={styles.apiGuideHint}>{t('pluginsHint')}</p>
      {BUILTIN_PLUGINS.map((plugin) => (
        <SettingCell
          key={plugin.id}
          label={plugin.name[locale]}
          description={
            plugin.permissions.length > 0
              ? `${plugin.description[locale]} · ${t('pluginsPermissions', {
                  permissions: plugin.permissions.map((p) => permissionLabel(p, zh)).join(' / '),
                })}`
              : plugin.description[locale]
          }
          status={null}
          action={
            <Toggle
              checked={enabled[plugin.id] === true}
              label={plugin.name[locale]}
              onChange={(checked) => toggle(plugin.id, checked)}
            />
          }
        />
      ))}
      <div className={styles.cardToolbar}>
        <Button variant="outlined" size="s" onClick={disableAll}>
          {t('pluginsAllOff')}
        </Button>
      </div>
    </>
  )
}
