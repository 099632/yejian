import clsx from 'clsx'
import { useSyncExternalStore } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  getClassicAppearance,
  resetClassicAppearance,
  setClassicAppearance,
  subscribeClassicAppearance,
  type ReadingWidth,
} from '../../services/classicAppearance.js'
import { resetMessageTypography, setAppearance, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import { Toggle } from '../base/Toggle.js'
import { SettingCell } from './SettingCell.js'
import styles from './ClassicBeautifySettings.module.css'

const widthOptions = [
  { value: 'classic', label: 'classicBeautifyWidthClassic' },
  { value: 'narrow', label: 'classicBeautifyWidthNarrow' },
  { value: 'wide', label: 'classicBeautifyWidthWide' },
] satisfies { value: ReadingWidth; label: TranslationKey }[]



const typography = [
  { prop: 'messageFontSize', label: 'appearanceFontSize', min: 12, max: 30, step: 1, unit: 'px' },
  {
    prop: 'messageLetterSpacing',
    label: 'appearanceLetterSpacing',
    min: -1,
    max: 3,
    step: 0.5,
    unit: 'px',
  },
  {
    prop: 'messageLineHeight',
    label: 'appearanceLineHeight',
    min: 1.2,
    max: 2.2,
    step: 0.1,
    unit: '',
  },
  { prop: 'messageGap', label: 'appearanceMessageGap', min: 0, max: 24, step: 2, unit: 'px' },
] as const

const Range = ({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (value: number) => void
}) => (
  <label className={styles.range}>
    <span>{label}</span>
    <span className={styles.rangeValue} aria-hidden="true">
      {value}
      {unit}
    </span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(event) => onChange(event.target.valueAsNumber)}
    />
  </label>
)

export const ClassicBeautifySettings = () => {
  const t = useTranslate()
  const appearance = useSettings((state) => state.appearance)
  const extra = useSyncExternalStore(subscribeClassicAppearance, getClassicAppearance)

  return (
    <div className={styles.layout}>
      <div className={styles.controls}>
        <details className={styles.group} open>
          <summary>{t('classicBeautifyTypography')}</summary>
          <div className={styles.controlsBody}>
            <SettingCell
              label={t('classicBeautifyWidth')}
              description={t('classicBeautifyWidthHint')}
              status={null}
              action={
                <Select
                  ariaLabel={t('classicBeautifyWidth')}
                  value={extra.readingWidth}
                  options={widthOptions.map(({ value, label }) => ({ value, label: t(label) }))}
                  onChange={(readingWidth) =>
                    setClassicAppearance({ readingWidth: readingWidth as ReadingWidth })
                  }
                />
              }
            />
            {typography.map(({ prop, label, min, max, step, unit }) => (
              <Range
                key={prop}
                label={t(label)}
                value={appearance[prop]}
                min={min}
                max={max}
                step={step}
                unit={unit}
                onChange={(value) => setAppearance({ [prop]: value })}
              />
            ))}
          </div>
        </details>
        <details className={styles.group} open>
          <summary>{t('classicBeautifyAssistantBubble')}</summary>
          <div className={styles.controlsBody}>
            <SettingCell
              label={t('classicBeautifyAssistantBubbleToggle')}
              status={null}
              action={
                <Toggle
                  label={t('classicBeautifyAssistantBubbleToggle')}
                  checked={extra.assistantBubble}
                  onChange={(assistantBubble) => setClassicAppearance({ assistantBubble })}
                />
              }
            />
            {extra.assistantBubble ? (
              <Range
                label={t('classicBeautifyAssistantBubbleRadius')}
                value={extra.assistantBubbleRadius}
                min={0}
                max={28}
                step={2}
                unit="px"
                onChange={(assistantBubbleRadius) =>
                  setClassicAppearance({ assistantBubbleRadius })
                }
              />
            ) : null}
          </div>
        </details>
        <Button
          size="s"
          variant="outlined"
          onClick={() => {
            resetMessageTypography()
            resetClassicAppearance()
          }}
        >
          {t('classicBeautifyReset')}
        </Button>
      </div>
      <aside className={styles.preview} aria-label={t('classicBeautifyPreview')}>
        <p className={styles.previewLabel}>{t('classicBeautifyPreview')}</p>
        <div className={clsx(styles.sample, styles[extra.readingWidth])}>
          <div className={styles.user}>{t('classicBeautifyPreviewUser')}</div>
          <div className={clsx(styles.assistant, extra.assistantBubble && styles.assistantBubble)}>
            {t('classicBeautifyPreviewAssistant')}
          </div>
        </div>
      </aside>
    </div>
  )
}
