import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'
import { DefaultCardChip } from '../cards/DefaultCardChip.js'
import { UserPersonaChip } from '../personas/UserPersonaChip.js'
import { WorldbookChip } from '../worldbook/WorldbookChip.js'
import { useWelcomeView } from './welcomeViewState.js'
import { ModePill } from './ModePill.js'
import styles from './ModeOptions.module.css'

/**
 * 新对话里「模式」右侧跟着变的选项：
 * 角色扮演 = 角色卡 / 我的人设 / 世界书；文游、写文各自有自己的选项（等运行时接上再填）。
 */
export const ModeOptions = () => {
  const t = useTranslate()
  const devModes = useSettings((state) => state.devModes)
  const storedMode = useSettings((state) => state.defaultMode)
  const mode = devModes ? storedMode : 'chat'
  // 必须放在条件 return 之前：切模式时 hook 数量不能变（否则 React #300）
  const setView = useWelcomeView((state) => state.setView)
  if (mode === 'chat') {
    return (
      <>
        <DefaultCardChip />
        <UserPersonaChip />
        <WorldbookChip />
      </>
    )
  }
  return (
    <>
      <ModePill onClick={() => setView(mode === 'world' ? 'world' : 'write')}>
        {mode === 'world' ? t('worldLibrary') : t('writeLibrary')}
      </ModePill>
      <span className={styles.planned}>
        {t(mode === 'world' ? 'modeWorldHintShort' : 'modeWriteHintShort')}
      </span>
    </>
  )
}
