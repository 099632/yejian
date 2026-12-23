import clsx from 'clsx'
import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  clampReplyTarget,
  REPLY_TARGET_MAX,
  REPLY_TARGET_MIN,
  REPLY_TARGET_PRESETS,
} from '../../services/chat/replyTarget.js'
import { Button } from '../base/Button.js'
import styles from './ReplyLengthSelector.module.css'

/**
 * 目标字数选择：几个常用档 + 自定义数量。
 * 0 表示不设下限（不传 allowUnlimited 时不会出现这个选项）。
 */
export const ReplyTargetPicker = ({
  value,
  onChange,
  allowUnlimited = true,
}: {
  value: number | undefined
  onChange: (value: number | undefined) => void
  allowUnlimited?: boolean
}) => {
  const t = useTranslate()
  const [custom, setCustom] = useState('')
  const parsed = Number.parseInt(custom, 10)
  const valid = Number.isFinite(parsed) && parsed >= REPLY_TARGET_MIN && parsed <= REPLY_TARGET_MAX
  return (
    <div className={styles.wrap}>
      <div className={styles.options}>
        <button
          type="button"
          className={clsx(styles.option, value === undefined && styles.active)}
          onClick={() => onChange(undefined)}
        >
          {t('replyTargetDefault')}
        </button>
        {allowUnlimited ? (
          <button
            type="button"
            className={clsx(styles.option, value === 0 && styles.active)}
            onClick={() => onChange(0)}
          >
            {t('replyTargetUnlimited')}
          </button>
        ) : null}
        {REPLY_TARGET_PRESETS.map((count) => (
          <button
            key={count}
            type="button"
            className={clsx(styles.option, value === count && styles.active)}
            onClick={() => onChange(count)}
          >
            {t('replyTargetPreset', { count })}
          </button>
        ))}
      </div>
      <div className={styles.customRow}>
        <input
          type="number"
          className={styles.input}
          min={REPLY_TARGET_MIN}
          max={REPLY_TARGET_MAX}
          step={100}
          placeholder={t('replyTargetCustomPlaceholder')}
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
        />
        <Button
          size="s"
          variant="outlined"
          disabled={!valid}
          onClick={() => onChange(clampReplyTarget(parsed))}
        >
          {t('replyTargetApply')}
        </Button>
      </div>
    </div>
  )
}
