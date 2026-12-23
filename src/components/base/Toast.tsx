import clsx from 'clsx'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { IconToastError16 } from './icons.js'
import { clearToast, useToast } from './toastState.js'
import styles from './Toast.module.css'

export const Toast = () => {
  const t = useTranslate()
  const { id, message, action } = useToast()
  if (!message) {
    return null
  }
  const error = typeof message !== 'string' && message.type === 'error'
  return createPortal(
    <div key={id} className={clsx(styles.toast, error && styles.error)} role="status">
      {error ? (
        <span className={styles.icon}>
          <IconToastError16 />
        </span>
      ) : null}
      <span className={styles.content}>
        {typeof message === 'string' ? message : t(message.key, message.params)}
        {typeof message !== 'string' && message.link ? (
          <a className={styles.link} href={message.link.href} target="_blank" rel="noreferrer">
            {t(message.link.key)}
          </a>
        ) : null}
      </span>
      {action ? (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            action.onClick()
            clearToast()
          }}
        >
          {typeof action.label === 'string' ? action.label : t(action.label.key, action.label.params)}
        </button>
      ) : null}
    </div>
  ,
    document.body
  )
}
