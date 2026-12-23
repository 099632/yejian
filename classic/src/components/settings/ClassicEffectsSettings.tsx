import { useSyncExternalStore } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  getClassicAppearance,
  setClassicAppearance,
  subscribeClassicAppearance,
} from '../../services/classicAppearance.js'
import { Toggle } from '../base/Toggle.js'
import styles from './ClassicBeautifyPanels.module.css'

export const ClassicEffectsSettings = () => {
  const t = useTranslate()
  const extra = useSyncExternalStore(subscribeClassicAppearance, getClassicAppearance)
  return (
    <div className={styles.panel}>
      <p className={styles.hint}>{t('beautifyEffectHint')}</p>
      <div className={styles.row}>
        <div>
          <b>{t('beautifyGlass')}</b>
          <p>{t('beautifyGlassHint')}</p>
        </div>
        <Toggle
          label={t('beautifyGlass')}
          checked={extra.glass}
          onChange={(glass) => setClassicAppearance({ glass })}
        />
      </div>
      {extra.glass ? (
        <label className={styles.rangeRow}>
          <span>{t('beautifyGlassTransparency')}</span>
          <input
            type="range"
            min={0}
            max={90}
            step={5}
            value={extra.glassTransparency}
            aria-label={t('beautifyGlassTransparency')}
            onChange={(event) =>
              setClassicAppearance({ glassTransparency: Number(event.target.value) })
            }
          />
          <em>{100 - extra.glassTransparency}%</em>
        </label>
      ) : null}
      <div className={styles.row}>
        <div>
          <b>{t('beautifyRounded')}</b>
          <p>{t('beautifyRoundedHint')}</p>
        </div>
        <Toggle
          label={t('beautifyRounded')}
          checked={extra.rounded}
          onChange={(rounded) => setClassicAppearance({ rounded })}
        />
      </div>
      <p className={styles.note}>{t('beautifyEffectNote')}</p>
    </div>
  )
}
