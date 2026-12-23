import { useTranslate } from '../../i18n/index.js'
import { Button } from './Button.js'
import { Modal } from './Modal.js'
import { useConfirm } from './confirmState.js'
import styles from './ConfirmDialog.module.css'

/** 全局二次确认弹窗；颜色沿用 Modal 的主题变量，自动跟随浅色/深色/系统主题 */
export const ConfirmDialog = () => {
  const t = useTranslate()
  const request = useConfirm((state) => state.request)
  const settle = useConfirm((state) => state.settle)
  if (!request) {
    return null
  }
  const danger = request.danger !== false
  return (
    <Modal
      title={request.title}
      className={styles.dialog}
      onClose={() => settle(false)}
      footer={
        <div className={styles.footer}>
          <Button variant="outlined" size="m" onClick={() => settle(false)}>
            {request.cancelLabel ?? t('cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            size="m"
            onClick={() => settle(true)}
            autoFocus
          >
            {request.confirmLabel ?? t('delete')}
          </Button>
        </div>
      }
    >
      {request.description ? <p className={styles.description}>{request.description}</p> : null}
    </Modal>
  )
}
