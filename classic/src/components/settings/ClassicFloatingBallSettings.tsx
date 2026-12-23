import { useRef, useSyncExternalStore } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  getClassicAppearance,
  setClassicAppearance,
  subscribeClassicAppearance,
  type FloatingBallAction,
  type FloatingBallIcon,
  type FloatingBallMotion,
} from '../../services/classicAppearance.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import { Toggle } from '../base/Toggle.js'
import styles from './ClassicBeautifyPanels.module.css'

const ICONS: { value: FloatingBallIcon; label: TranslationKey }[] = [
  { value: 'logo', label: 'ballIconLogo' },
  { value: 'char', label: 'ballIconChar' },
  { value: 'dot', label: 'ballIconDot' },
  { value: 'custom', label: 'ballIconCustom' },
]
const ACTIONS: { value: FloatingBallAction; label: TranslationKey }[] = [
  { value: 'single', label: 'ballActionSingle' },
  { value: 'double', label: 'ballActionDouble' },
  { value: 'none', label: 'ballActionNone' },
]
const MOTIONS: { value: FloatingBallMotion; label: TranslationKey }[] = [
  { value: 'full', label: 'ballMotionFull' },
  { value: 'subtle', label: 'ballMotionSubtle' },
  { value: 'off', label: 'ballMotionOff' },
]

const readImage = (file: File): Promise<string | null> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 192
      canvas.height = 192
      const context = canvas.getContext('2d')
      if (!context) {
        URL.revokeObjectURL(url)
        resolve(null)
        return
      }
      const scale = Math.max(192 / image.width, 192 / image.height)
      const width = image.width * scale
      const height = image.height * scale
      context.drawImage(image, (192 - width) / 2, (192 - height) / 2, width, height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/png'))
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    image.src = url
  })

export const ClassicFloatingBallSettings = () => {
  const t = useTranslate()
  const extra = useSyncExternalStore(subscribeClassicAppearance, getClassicAppearance)
  const fileRef = useRef<HTMLInputElement>(null)

  return (
    <div className={styles.panel}>
      <p className={styles.hint}>{t('ballSettingsHint')}</p>
      <div className={styles.row}>
        <div>
          <b>{t('ballEnable')}</b>
          <p>{t('ballEnableHint')}</p>
        </div>
        <Toggle
          label={t('ballEnable')}
          checked={extra.floatingBall}
          onChange={(floatingBall) => setClassicAppearance({ floatingBall })}
        />
      </div>
      {extra.floatingBall ? (
        <>
          <div className={styles.ballPreviewRow}>
            <span className={styles.ballPreview} aria-hidden="true">
              {extra.floatingBallIcon === 'custom' && extra.floatingBallImage ? (
                <img src={extra.floatingBallImage} alt="" />
              ) : extra.floatingBallIcon === 'char' ? (
                <b>夜</b>
              ) : extra.floatingBallIcon === 'dot' ? (
                <i />
              ) : (
                <img src="./icon.svg" alt="" />
              )}
            </span>
            <span className={styles.note}>{t('ballPreviewHint')}</span>
          </div>
          <div className={styles.row}>
            <div>
              <b>{t('ballTuck')}</b>
              <p>{t('ballTuckHint')}</p>
            </div>
            <Toggle
              label={t('ballTuck')}
              checked={extra.floatingBallTuck}
              onChange={(floatingBallTuck) => setClassicAppearance({ floatingBallTuck })}
            />
          </div>
          <div className={styles.row}>
            <div>
              <b>{t('ballIcon')}</b>
              <p>{t('ballIconHint')}</p>
            </div>
            <Select
              ariaLabel={t('ballIcon')}
              value={extra.floatingBallIcon}
              options={ICONS.map((item) => ({ value: item.value, label: t(item.label) }))}
              onChange={(value) =>
                setClassicAppearance({ floatingBallIcon: value as FloatingBallIcon })
              }
            />
          </div>
          {extra.floatingBallIcon === 'custom' ? (
            <div className={styles.ballUpload}>
              <Button size="s" variant="outlined" onClick={() => fileRef.current?.click()}>
                {t('ballUploadImage')}
              </Button>
              {extra.floatingBallImage ? (
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => setClassicAppearance({ floatingBallImage: null })}
                >
                  {t('ballClearImage')}
                </Button>
              ) : (
                <span className={styles.note}>{t('ballNoImage')}</span>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) {
                    void readImage(file).then((image) => {
                      if (image) {
                        setClassicAppearance({ floatingBallImage: image })
                      }
                    })
                  }
                }}
              />
            </div>
          ) : null}
          <div className={styles.row}>
            <div>
              <b>{t('ballAction')}</b>
              <p>{t('ballActionHint')}</p>
            </div>
            <Select
              ariaLabel={t('ballAction')}
              value={extra.floatingBallAction}
              options={ACTIONS.map((item) => ({ value: item.value, label: t(item.label) }))}
              onChange={(value) =>
                setClassicAppearance({ floatingBallAction: value as FloatingBallAction })
              }
            />
          </div>
          <div className={styles.row}>
            <div>
              <b>{t('ballMotion')}</b>
              <p>{t('ballMotionHint')}</p>
            </div>
            <Select
              ariaLabel={t('ballMotion')}
              value={extra.floatingBallMotion}
              options={MOTIONS.map((item) => ({ value: item.value, label: t(item.label) }))}
              onChange={(value) =>
                setClassicAppearance({ floatingBallMotion: value as FloatingBallMotion })
              }
            />
          </div>
        </>
      ) : null}
      <p className={styles.note}>{t('ballNote')}</p>
    </div>
  )
}
