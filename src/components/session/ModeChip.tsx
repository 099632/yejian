import clsx from 'clsx'
import type { TranslationKey } from '../../i18n/index.js'
import { useTranslate } from '../../i18n/index.js'
import { getMode, listModes } from '../../core/modes/registry.js'
import { setDefaultMode, useSettings } from '../../services/settings.js'
import { useWelcomeView } from './welcomeViewState.js'
import { IconCheckOutline16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import styles from './ModeChip.module.css'

/**
 * 新对话的模式选择：欢迎页在角色卡左边。
 * 只改「之后新建对话的模式」；已有会话的模式在会话信息里单独处理。
 */
export const ModeChip = () => {
  const t = useTranslate()
  const devModes = useSettings((state) => state.devModes)
  const defaultMode = useSettings((state) => state.defaultMode)
  const mode = getMode(defaultMode) ?? getMode('chat')
  // 没解锁开发者模式时只留「对戏」：不显示模式切换入口（和旧版本一致）
  if (!mode || !devModes) {
    return null
  }
  const labels = Object.fromEntries(
    listModes().map((item) => [item.id, t(item.labelKey as TranslationKey)])
  ) as Record<string, string>
  const fullLabels: Record<string, string> = {
    chat: t('modeChatFull'),
    world: t('modeWorldFull'),
    write: t('modeWriteFull'),
  }
  return (
    <Menu
      options={listModes().map((item) => ({
        key: item.id,
        label: item.available
          ? `${labels[item.id]}（${fullLabels[item.id]}）`
          : `${labels[item.id]} · ${t('modeNotAvailable')}`,
        icon:
          item.id === defaultMode ? (
            <IconCheckOutline16 />
          ) : (
            <span className={styles.blank} />
          ),
        disabled: !item.available,
        onSelect: () => {
          setDefaultMode(item.id)
          useWelcomeView.getState().setView(null)
        },
      }))}
    >
      {({ toggle }) => (
        <button
          type="button"
          className={clsx(styles.chip, !mode.available && styles.chipOff)}
          title={t('modeChipTitle')}
          onClick={toggle}
        >
          <span className={styles.label}>{labels[mode.id]}</span>
        </button>
      )}
    </Menu>
  )
}
