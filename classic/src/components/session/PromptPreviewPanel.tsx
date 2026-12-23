import { useTranslate } from '../../i18n/index.js'
import type { MessageParam } from '../../services/api/types.js'
import { usePromptDebug } from '../../services/chat/promptDebug.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './PromptPreviewPanel.module.css'

const textOf = (message: MessageParam): string => {
  if (typeof message.content === 'string') {
    return message.content
  }
  return message.content
    .map((block) => {
      if (block.type === 'text') {
        return block.text
      }
      if (block.type === 'image') {
        return '[图片]'
      }
      if (block.type === 'document') {
        return '[文档]'
      }
      return `[${block.type}]`
    })
    .join('\n')
}

/** 最近一次真实请求的只读预览：system 段 + messages + 世界书/提醒。 */
export const PromptPreviewPanel = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const open = usePromptDebug((state) => state.open)
  const close = usePromptDebug((state) => state.closePanel)
  const data = usePromptDebug((state) => state.bySession[session.id])
  if (!open) {
    return null
  }
  return (
    <Modal
      title={t('promptPreviewTitle')}
      closable
      className={styles.panel}
      mainClassName={styles.main}
      onClose={close}
      footer={
        <div className={styles.footer}>
          {data ? (
            <Button
              variant="outlined"
              size="m"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(data.system)
                  showToast({ key: 'promptPreviewCopied' })
                } catch {
                  showToast({ key: 'copyFailed', type: 'error' })
                }
              }}
            >
              {t('promptPreviewCopy')}
            </Button>
          ) : null}
          <Button size="m" onClick={close}>
            {t('close')}
          </Button>
        </div>
      }
    >
      {!data ? (
        <p className={styles.empty}>{t('promptPreviewEmpty')}</p>
      ) : (
        <>
          <div className={styles.meta}>
            <span>{t('promptPreviewActive', { count: data.activeRounds })}</span>
            <span>{t('promptPreviewFolded', { count: data.foldedRounds })}</span>
            <span>{data.messages.length} messages</span>
          </div>
          <section className={styles.section}>
            <div className={styles.head}>{t('promptPreviewSystem')}</div>
            <div className={styles.segments}>
              {data.segments
                .slice()
                .sort((a, b) => a.order - b.order)
                .map((segment) => (
                  <details key={segment.id} className={styles.segment}>
                    <summary>
                      <span>{segment.id}</span>
                      <span className={styles.tokens}>{segment.tokens} tok</span>
                    </summary>
                    <pre>{segment.text}</pre>
                  </details>
                ))}
            </div>
          </section>
          <section className={styles.section}>
            <div className={styles.head}>{t('promptPreviewMessages')}</div>
            <div className={styles.messages}>
              {data.messages.map((message, index) => {
                const text = textOf(message)
                return (
                  <details key={index} className={styles.segment}>
                    <summary>
                      <span>{`${index + 1}. ${message.role}`}</span>
                      <span className={styles.tokens}>{text.length} chars</span>
                    </summary>
                    <pre>{text || t('promptPreviewMessageEmpty')}</pre>
                  </details>
                )
              })}
            </div>
          </section>
          <section className={styles.section}>
            <div className={styles.head}>
              {t('promptPreviewWorldbook')}
              {data.worldbookMatches.length > 0
                ? ` · ${t('promptPreviewWorldbookHits', {
                    count: data.worldbookMatches.length,
                    chars: data.worldbookUsedChars,
                  })}`
                : ''}
            </div>
            {data.worldbookMatches.length > 0 ? (
              <ul className={styles.matches}>
                {data.worldbookMatches.map((match) => (
                  <li key={match.id}>
                    <span>{match.name}</span>
                    <span>
                      {t(`promptWorldbookReason_${match.reason}`)} · d{match.depth} · {match.chars}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <pre className={styles.box}>{data.worldbook || t('promptPreviewNoWorldbook')}</pre>
          </section>
          {data.latestReminder ? (
            <section className={styles.section}>
              <div className={styles.head}>{t('promptPreviewReminder')}</div>
              <pre className={styles.box}>{data.latestReminder}</pre>
            </section>
          ) : null}
        </>
      )}
    </Modal>
  )
}
