import { useTranslate } from '../../i18n/index.js'
import type { SettingsSection } from './settingsDialogState.js'
import { Button } from '../base/Button.js'
import { USER_MANUAL, USER_MANUAL_FILENAME } from '../../services/manual.js'
import { showToast } from '../base/toastState.js'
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
  /** 导出完整使用说明（Markdown）：用户可以自己看，也可以整份发给 AI 让它讲 */
  const exportManual = () => {
    const blob = new Blob([USER_MANUAL], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = USER_MANUAL_FILENAME
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  const copyManual = async () => {
    try {
      await navigator.clipboard.writeText(USER_MANUAL)
      showToast({ key: 'manualCopied' })
    } catch {
      showToast({ key: 'copyFailed', type: 'error' })
    }
  }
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
          {step.title === 'guideStepKeyTitle' ? (
            <ol className={styles.stepsList}>
              <li>{t('guideApiStep1')}</li>
              <li>
                <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">
                  {t('guideApiOpenKey')}
                </a>
                {' — '}
                {t('guideApiStep3')}
              </li>
              <li>
                <a href="https://platform.deepseek.com/top_up" target="_blank" rel="noopener noreferrer">
                  {t('guideTopUp')}
                </a>
                {' — '}
                {t('guideApiStep2')}
              </li>
              <li>{t('guideApiStep5')}</li>
              <li>{t('guideApiStep6')}</li>
            </ol>
          ) : null}
          {'action' in step ? (
            <Button size="s" variant="outlined" onClick={() => onNavigate(step.section)}>
              {t(step.action)}
            </Button>
          ) : null}
        </section>
      ))}
      <p className={styles.foot}>{t('guidePageFoot')}</p>
      <section className={styles.step}>
        <div className={styles.stepHead}>
          <span className={styles.number}>+</span>
          <h4 className={styles.title}>{t('manualTitle')}</h4>
        </div>
        <p className={styles.body}>{t('manualLead')}</p>
        <div className={styles.manualActions}>
          <Button size="s" onClick={exportManual}>
            {t('manualExport')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => void copyManual()}>
            {t('manualCopy')}
          </Button>
        </div>
      </section>
    </div>
  )
}
