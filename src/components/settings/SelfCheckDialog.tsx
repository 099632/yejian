import { useEffect, useState } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { runSelfCheck } from '../../services/diagnostics.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './SelfCheckDialog.module.css'

/** 自检项 → 人话标题与建议（只在本机运行，不上传任何内容） */
const CHECK_INFO: Record<string, { title: TranslationKey; advice?: TranslationKey }> = {
  cache: { title: 'selfCheckCache', advice: 'selfCheckCacheAdvice' },
  prompt_system: { title: 'selfCheckPromptSystem', advice: 'selfCheckPromptSystemAdvice' },
  prompt_history: { title: 'selfCheckPromptHistory', advice: 'selfCheckPromptHistoryAdvice' },
  input_size: { title: 'selfCheckInputSize', advice: 'selfCheckInputSizeAdvice' },
  actual_input: { title: 'selfCheckActualInput', advice: 'selfCheckInputSizeAdvice' },
  history_images: { title: 'selfCheckHistoryImages', advice: 'selfCheckHistoryImagesAdvice' },
  history_images_skipped: {
    title: 'selfCheckImagesSkipped',
    advice: 'selfCheckImagesSkippedAdvice',
  },
  thinking_output: { title: 'selfCheckThinkingOutput', advice: 'selfCheckThinkingOutputAdvice' },
  retry: { title: 'selfCheckRetry', advice: 'selfCheckRetryAdvice' },
  context: { title: 'selfCheckContext', advice: 'selfCheckContextAdvice' },
  storage: { title: 'selfCheckStorage', advice: 'selfCheckStorageAdvice' },
  render_fence: { title: 'selfCheckRenderFence', advice: 'selfCheckRenderFenceAdvice' },
  sessions: { title: 'selfCheckSessions', advice: 'selfCheckSessionsAdvice' },
  usage: { title: 'selfCheckUsage', advice: 'selfCheckUsageAdvice' },
  general: { title: 'selfCheckGeneral' },
}

type ParsedCheck = { id: string; status: 'ok' | 'warn' | 'fail'; detail: string }

const parseChecks = (lines: readonly string[]): ParsedCheck[] =>
  lines
    .map((line) => {
      const equals = line.indexOf('=')
      if (!line.startsWith('check.') || equals < 0) {
        return null
      }
      const id = line.slice('check.'.length, equals)
      const rest = line.slice(equals + 1)
      const semicolon = rest.indexOf(';')
      const status = (semicolon < 0 ? rest : rest.slice(0, semicolon)) as ParsedCheck['status']
      const detail = semicolon < 0 ? '' : rest.slice(semicolon + 1)
      return { id, status, detail }
    })
    .filter((item): item is ParsedCheck => item !== null)

/** 设置 → 关于 → 自我诊断：本机检查 + 人话建议 */
export const SelfCheckEntry = () => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [checks, setChecks] = useState<ParsedCheck[]>([])
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!open) {
      return
    }
    let cancelled = false
    setLoading(true)
    setCopied(false)
    void runSelfCheck()
      .then((result) => {
        if (!cancelled) {
          setChecks(parseChecks(result.checks))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setChecks([])
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [open])

  const problems = checks.filter((check) => check.status !== 'ok')
  const describe = (check: ParsedCheck) => {
    const info = CHECK_INFO[check.id]
    return {
      title: info ? t(info.title) : check.id,
      advice: info?.advice && check.status !== 'ok' ? t(info.advice) : '',
    }
  }

  const copy = () => {
    const text = checks
      .map((check) => {
        const { title, advice } = describe(check)
        return `[${check.status}] ${title}${advice ? ` — ${advice}` : ''}${check.detail ? ` (${check.detail})` : ''}`
      })
      .join('\n')
    void navigator.clipboard?.writeText(text)
    setCopied(true)
  }

  return (
    <>
      <Button size="s" variant="outlined" onClick={() => setOpen(true)}>
        {t('selfCheckOpen')}
      </Button>
      {open ? (
        <Modal
          title={t('selfCheckTitle')}
          closable
          onClose={() => setOpen(false)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setOpen(false)}>
                {t('close')}
              </Button>
              <Button variant="primary" disabled={loading || checks.length === 0} onClick={copy}>
                {copied ? t('selfCheckCopied') : t('selfCheckCopy')}
              </Button>
            </>
          }
        >
          <div className={styles.body}>
            <p className={styles.hint}>{t('selfCheckHint')}</p>
            {loading ? (
              <p className={styles.status}>{t('selfCheckRunning')}</p>
            ) : checks.length === 0 ? (
              <p className={styles.status}>{t('selfCheckUnavailable')}</p>
            ) : (
              <>
                <p className={styles.summary}>
                  {problems.length === 0
                    ? t('selfCheckAllOk')
                    : t('selfCheckProblems', { count: problems.length })}
                </p>
                <ul className={styles.list}>
                  {checks.map((check) => {
                    const { title, advice } = describe(check)
                    return (
                      <li
                        key={check.id}
                        className={check.status === 'ok' ? styles.itemOk : styles.itemWarn}
                      >
                        <span className={styles.icon}>{check.status === 'ok' ? '✓' : '!'}</span>
                        <div>
                          <div className={styles.itemTitle}>{title}</div>
                          {advice ? <div className={styles.itemAdvice}>{advice}</div> : null}
                          {check.detail ? <div className={styles.itemDetail}>{check.detail}</div> : null}
                        </div>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </div>
        </Modal>
      ) : null}
    </>
  )
}
