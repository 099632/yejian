import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { DefaultCardChip } from '../cards/DefaultCardChip.js'
import { UserPersonaChip } from '../personas/UserPersonaChip.js'
import { WorldbookChip } from '../worldbook/WorldbookChip.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './Welcome.module.css'

/** 新对话：问候语 + 输入框。桌面端居中；移动端输入框吸底 */
export const Welcome = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  return (
    <div className={styles.container}>
      {isMobile ? <MobileHeader /> : null}
      <div className={styles.welcome}>
        <div className={styles.greeting}>{t('welcomeMessageChat250808')}</div>
        <div className={styles.personaRow}>
          <DefaultCardChip />
          <UserPersonaChip />
          <WorldbookChip />
        </div>
        <ChatInput sessionId={null} />
        {isMobile ? (
          <>
            <div className={styles.caveat}>{t('contentCaveat')}</div>
            <button type="button" className={styles.guideLink} onClick={() => openSettings('guide')}>
              {t('welcomeGuide')}
            </button>
          </>
        ) : (
          <div className={styles.disclaimer}>
            <span>{t('welcomeDisclaimer')}</span>
            <button type="button" onClick={() => openSettings('guide')}>
              {t('welcomeGuide')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
