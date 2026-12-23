import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { SettingCell } from './SettingCell.js'
import { WanderOutputSettings, WritingDefaults } from './ModesSettings.js'
import { closeSettings } from './settingsDialogState.js'
import { setDefaultMode } from '../../services/settings.js'
import styles from './Settings.module.css'

/** 设置 → 漫游：默认值 + 打开漫游页面管理世界包/存档/记忆库 */
export const WanderSettings = () => {
  const t = useTranslate()
  return (
    <>
      <SettingCell
        label={t('settingsWanderManage')}
        description={t('settingsWanderHint')}
        status={null}
        action={
          <Button
            size="m"
            variant="outlined"
            className={styles.cellButton}
            onClick={() => {
              setDefaultMode('world')
              closeSettings()
            }}
          >
            {t('settingsWanderOpen')}
          </Button>
        }
      />
      <WanderOutputSettings />
    </>
  )
}

/** 设置 → 执笔：默认值 + 打开执笔页面管理作品/章节/记忆库 */
export const WritingSettings = () => {
  const t = useTranslate()
  return (
    <>
      <SettingCell
        label={t('settingsWriteManage')}
        description={t('settingsWriteHint')}
        status={null}
        action={
          <Button
            size="m"
            variant="outlined"
            className={styles.cellButton}
            onClick={() => {
              setDefaultMode('write')
              closeSettings()
            }}
          >
            {t('settingsWriteOpen')}
          </Button>
        }
      />
      <WritingDefaults />
    </>
  )
}
