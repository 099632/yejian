import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { useChatStore } from '../../services/chat/store.js'
import {
  resolveAppearanceAvatar,
  setAppearance,
  useSettings,
  type AvatarSource,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { ImageCropper } from '../base/ImageCropper.js'
import { Select } from '../base/Select.js'
import { Toggle } from '../base/Toggle.js'
import { showToast } from '../base/toastState.js'
import { useCards } from '../cards/cardsStore.js'
import { usePersonas } from '../personas/personasStore.js'
import { SettingCell } from './SettingCell.js'
import styles from './ClassicAvatarSettings.module.css'

const MAX_AVATAR_BYTES = 256 * 1024

const AvatarChoice = ({
  role,
  syncImage,
  fallback,
}: {
  role: 'user' | 'assistant'
  syncImage?: string | null
  fallback: string
}) => {
  const t = useTranslate()
  const appearance = useSettings((state) => state.appearance)
  const { source, custom, images } = resolveAppearanceAvatar(appearance, role, syncImage)
  const [failedImages, setFailedImages] = useState<string[]>([])
  const [cropFile, setCropFile] = useState<File | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const image = images.find((candidate) => !failedImages.includes(candidate))
  const user = role === 'user'
  const label = t(user ? 'appearanceUserAvatar' : 'appearanceAssistantAvatar')
  const syncLabel = t(user ? 'appearanceAvatarSourceSyncPersona' : 'appearanceAvatarSourceSyncCard')
  const syncHint = t(user ? 'appearanceAvatarSyncPersonaHint' : 'appearanceAvatarSyncCardHint')
  const sourceKey = user ? 'userAvatarSource' : 'assistantAvatarSource'
  const imageKey = user ? 'userAvatar' : 'assistantAvatar'

  return (
    <SettingCell
      label={label}
      description={source === 'custom' ? t('appearanceAvatarCustomHint') : syncHint}
      status={null}
      className={styles.cell}
      action={
        <div className={styles.actions}>
          <div className={styles.preview} aria-hidden="true">
            {image ? (
              <img
                key={image}
                src={image}
                alt=""
                onError={() => setFailedImages((current) => [...current, image])}
              />
            ) : fallback}
          </div>
          <Select
            ariaLabel={label}
            value={source}
            options={[
              { value: 'sync', label: syncLabel },
              { value: 'custom', label: t('appearanceAvatarSourceCustom') },
            ]}
            onChange={(value) => setAppearance({ [sourceKey]: value as AvatarSource })}
          />
          {source === 'custom' ? (
            <>
              <Button size="s" onClick={() => inputRef.current?.click()}>
                {t('appearanceUpload')}
              </Button>
              {custom ? (
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => setAppearance({ [sourceKey]: 'sync', [imageKey]: null })}
                >
                  {t('appearanceResetAvatar')}
                </Button>
              ) : null}
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) {
                    setCropFile(file)
                  }
                }}
              />
            </>
          ) : null}
          {cropFile ? (
            <ImageCropper
              file={cropFile}
              title={t('cropAvatarTitle')}
              aspect={1}
              outputWidth={320}
              onCancel={() => setCropFile(null)}
              onCrop={(data) => {
                const base64 = data.slice(data.indexOf(',') + 1)
                if (Math.ceil((base64.length * 3) / 4) > MAX_AVATAR_BYTES) {
                  showToast(t('appearanceAvatarTooLarge'))
                } else {
                  setAppearance({ [sourceKey]: 'custom', [imageKey]: data })
                }
                setCropFile(null)
              }}
            />
          ) : null}
        </div>
      }
    />
  )
}

export const ClassicAvatarSettings = () => {
  const activePersonaId = useSettings((state) => state.roleplay.activePersonaId)
  const defaultCardId = useSettings((state) => state.roleplay.activeCardId)
  const sessionCardId = useChatStore((state) =>
    state.activeId ? state.sessionCache[state.activeId]?.cardId : undefined
  )
  const cardId = sessionCardId === undefined ? defaultCardId : sessionCardId
  const persona = usePersonas((state) => state.personas.find((item) => item.id === activePersonaId))
  const card = useCards((state) => state.cards.find((item) => item.id === cardId))
  return (
    <>
      <AvatarChoice role="user" syncImage={persona?.avatar} fallback="我" />
      <AvatarChoice
        role="assistant"
        syncImage={card?.avatar}
        fallback={card?.name.slice(0, 1) || '夜'}
      />
    </>
  )
}

export const ClassicMessageTimeSetting = () => {
  const t = useTranslate()
  const checked = useSettings((state) => state.appearance.showMessageTime === true)
  const label = t('appearanceShowMessageTime')
  return (
    <SettingCell
      label={label}
      description={t('appearanceShowMessageTimeHint')}
      status={null}
      action={
        <Toggle
          label={label}
          checked={checked}
          onChange={(showMessageTime) => setAppearance({ showMessageTime })}
        />
      }
    />
  )
}
