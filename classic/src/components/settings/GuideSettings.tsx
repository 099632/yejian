import { useTranslate } from '../../i18n/index.js'
import type { SettingsSection } from './settingsDialogState.js'
import { Button } from '../base/Button.js'
import styles from './GuideSettings.module.css'

const STEPS = [
  { title: 'guideStepStartTitle', body: 'guideStepStartBody' },
  { title: 'guideStepKeyTitle', body: 'guideStepKeyBody', section: 'api' as const, action: 'guideActionKey' },
  { title: 'guideStepRoleTitle', body: 'guideStepRoleBody', section: 'cards' as const, action: 'guideActionRole' },
  { title: 'guideStepWorldTitle', body: 'guideStepWorldBody', section: 'world' as const, action: 'guideActionWorld' },
  { title: 'guideStepImportTitle', body: 'guideStepImportBody', section: 'data' as const, action: 'guideActionImport' },
  { title: 'guideStepChatTitle', body: 'guideStepChatBody' },
  { title: 'guideStepExportTitle', body: 'guideStepExportBody', section: 'data' as const, action: 'guideActionExport' },
] as const

/** 设置里的独立教程页：从零到导入、开聊、备份，按步骤照着做 */
export const GuideSettings = ({ onNavigate }: { onNavigate: (section: SettingsSection) => void }) => {
  const t = useTranslate()
  return (
    <div className={styles.page}>
      <div className={styles.hero}>
        <div className={styles.kicker}>{t('guideWindowKicker')}</div>
        <h3 className={styles.heroTitle}>{t('guideWindowTitle')}</h3>
        <p className={styles.heroText}>{t('guidePageLead')}</p>
      </div>
      {STEPS.map((step, index) => (
        <section key={step.title} className={styles.step}>
          <div className={styles.stepHead}>
            <span className={styles.number}>{String(index + 1).padStart(2, '0')}</span>
            <h4 className={styles.title}>{t(step.title)}</h4>
          </div>
          <p className={styles.body}>{t(step.body)}</p>
          {'action' in step ? (
            <Button size="s" variant="outlined" onClick={() => onNavigate(step.section)}>
              {t(step.action)}
            </Button>
          ) : null}
        </section>
      ))}
      <p className={styles.foot}>{t('guidePageFoot')}</p>
    </div>
  )
}
