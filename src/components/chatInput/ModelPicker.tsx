import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import { setSessionModelSelection } from '../../services/chat/store.js'
import {
  setActiveApiCard,
  setHistoryImageMode,
  setModel,
  useSettings,
  type HistoryImageMode,
} from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './ModelPicker.module.css'
import { shortModelName } from '../../utils/modelLabel.js'

/** “我的模型”选择：按站点分组，只显示用户勾选过的模型 */
export const ModelPicker = ({
  sessionId,
  open,
  onClose,
}: {
  sessionId: string | null
  open: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const cards = useSettings((state) => state.apiCards)
  const globalModel = useSettings((state) => state.model)
  const historyImageMode = useSettings((state) => state.historyImageMode)
  const session = useChatStore((state) => (sessionId ? state.sessionCache[sessionId] : undefined))
  const currentCardId = session?.apiCardId
  const currentModel = session?.model ?? globalModel
  const choices = cards
    .filter((card) => card.enabled)
    .flatMap((card) =>
      card.models.filter((model) => model.trim().length > 0).map((model) => ({ card, model }))
    )

  if (!open) {
    return null
  }

  const choose = (cardId: string, model: string) => {
    if (sessionId) {
      setSessionModelSelection(sessionId, cardId, model)
    } else {
      setActiveApiCard(cardId)
      setModel(model)
    }
    onClose()
  }

  return (
    <Modal
      title={t('modelPickerTitle')}
      closable
      onClose={onClose}
      className={styles.modal}
      footer={
        <>
          <Button
            variant="outlined"
            size="m"
            onClick={() => {
              onClose()
              openSettings('general')
            }}
          >
            {t('modelPickerManage')}
          </Button>
          <Button size="m" onClick={onClose}>
            {t('composerDone')}
          </Button>
        </>
      }
    >
      {choices.length === 0 ? (
        <p className={styles.empty}>{t('modelPickerEmpty')}</p>
      ) : (
        <div className={styles.list}>
          {choices.map(({ card, model }) => {
            const active = card.id === currentCardId && model === currentModel
            return (
              <button
                key={`${card.id}:${model}`}
                type="button"
                className={`${styles.item} ${active ? styles.itemActive : ''}`}
                onClick={() => choose(card.id, model)}
              >
                <span className={styles.itemName}>
                  {shortModelName(model)}
                  <span className={styles.itemProvider}> · {card.name}</span>
                </span>
                {active ? <span className={styles.itemMark}>{t('modelPickerCurrent')}</span> : null}
              </button>
            )
          })}
        </div>
      )}
      <div className={styles.imageSection}>
        <div className={styles.imageTitle}>{t('settingsHistoryImages')}</div>
        <div className={styles.imageOptions}>
          {(
            [
              ['latest', 'historyImageLatest'],
              ['recent', 'historyImageRecent'],
              ['all', 'historyImageAll'],
            ] as const
          ).map(([mode, labelKey]) => (
            <button
              key={mode}
              type="button"
              className={`${styles.imageOption} ${
                historyImageMode === mode ? styles.imageOptionActive : ''
              }`}
              onClick={() => setHistoryImageMode(mode as HistoryImageMode)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
        <p className={styles.imageHint}>
          {historyImageMode === 'latest'
            ? t('historyImageLatestHint')
            : historyImageMode === 'recent'
              ? t('historyImageRecentHint')
              : t('historyImageAllHint')}
        </p>
      </div>
    </Modal>
  )
}
