import { useTranslate } from '../../i18n/index.js'
import { activateApiProfile, setModel, useSettings } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import styles from './ModelPicker.module.css'

/** 聊天框的模型选择：只列各供应商配置里勾选过的模型，切换模型时同时切换对应配置。 */
export const ModelPicker = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const t = useTranslate()
  const profiles = useSettings((state) => state.apiProfiles)
  const activeId = useSettings((state) => state.activeApiProfileId)
  const currentModel = useSettings((state) => state.model)
  const choices = profiles.flatMap((profile) =>
    profile.models.map((model) => ({ profile, model }))
  )

  if (!open) {
    return null
  }

  const choose = (profileId: string, model: string) => {
    if (profileId !== activeId) {
      activateApiProfile(profileId)
    }
    setModel(model)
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
              openSettings('api')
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
          {choices.map(({ profile, model }) => {
            const active = profile.id === activeId && model === currentModel
            return (
              <button
                key={`${profile.id}:${model}`}
                type="button"
                className={`${styles.item} ${active ? styles.itemActive : ''}`}
                onClick={() => choose(profile.id, model)}
              >
                <span className={styles.itemName}>
                  {model}
                  <span className={styles.itemProvider}> · {profile.name}</span>
                </span>
                {active ? <span className={styles.itemMark}>{t('modelPickerCurrent')}</span> : null}
              </button>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
