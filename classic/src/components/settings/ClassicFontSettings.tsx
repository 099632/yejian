import { useSyncExternalStore } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  FONT_STACKS,
  getClassicAppearance,
  setClassicAppearance,
  subscribeClassicAppearance,
  type FontStyle,
} from '../../services/classicAppearance.js'
import styles from './ClassicBeautifyPanels.module.css'

const FONTS: { id: FontStyle; name: TranslationKey; note: TranslationKey }[] = [
  { id: 'system', name: 'fontStyleSystem', note: 'fontStyleSystemNote' },
  { id: 'serif', name: 'fontStyleSerif', note: 'fontStyleSerifNote' },
  { id: 'kai', name: 'fontStyleKai', note: 'fontStyleKaiNote' },
  { id: 'round', name: 'fontStyleRound', note: 'fontStyleRoundNote' },
]

export const ClassicFontSettings = () => {
  const t = useTranslate()
  const extra = useSyncExternalStore(subscribeClassicAppearance, getClassicAppearance)
  return (
    <div className={styles.panel}>
      <label className={styles.rangeRow}>
        <span>{t('beautifyUiScale')}</span>
        <input
          type="range"
          min={80}
          max={125}
          step={5}
          value={extra.uiScale}
          aria-label={t('beautifyUiScale')}
          onChange={(event) => setClassicAppearance({ uiScale: Number(event.target.value) })}
        />
        <em>{extra.uiScale}%</em>
      </label>
      <p className={styles.hint}>{t('beautifyFontHint')}</p>
      <div className={styles.fontList}>
        {FONTS.map((font) => {
          const active = extra.fontStyle === font.id
          return (
            <button
              key={font.id}
              type="button"
              className={styles.fontItem}
              data-active={active ? 'true' : undefined}
              aria-pressed={active}
              onClick={() => setClassicAppearance({ fontStyle: font.id })}
            >
              <span className={styles.fontHead}>
                <span>{t(font.name)}</span>
                {active ? <em>{t('beautifyFontActive')}</em> : null}
              </span>
              <span className={styles.fontSample} style={{ fontFamily: FONT_STACKS[font.id] }}>
                今晚就住这里吧。「明早还要赶路吗？」
              </span>
              <span className={styles.note}>{t(font.note)}</span>
            </button>
          )
        })}
      </div>
      <p className={styles.note}>{t('beautifyFontLicense')}</p>
    </div>
  )
}
