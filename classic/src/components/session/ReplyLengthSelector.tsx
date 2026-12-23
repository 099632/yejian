import clsx from 'clsx'
import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setSessionReplyMinChars } from '../../services/chat/store.js'
import { useSettings, type ReplyLength } from '../../services/settings.js'
import type { Session } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import styles from './ReplyLengthSelector.module.css'

const PRESETS = [200, 400, 800]

const GLOBAL_LABEL: Record<ReplyLength, 'settingsReplyShort' | 'settingsReplyMedium' | 'settingsReplyLong'> = {
  short: 'settingsReplyShort',
  medium: 'settingsReplyMedium',
  long: 'settingsReplyLong',
}

/** 本场回复最少字数：跟随全局 / 200 / 400 / 800 / 自定义 */
export const ReplyLengthSelector = ({ session }: { session: Session }) => {
  const t = useTranslate()
  const globalLength = useSettings((state) => state.roleplay.replyLength)
  const [custom, setCustom] = useState(session.replyMinChars ? String(session.replyMinChars) : '')
  const value = session.replyMinChars
  const set = (next?: number) => setSessionReplyMinChars(session.id, next)
  const parsed = Number.parseInt(custom, 10)
  const valid = Number.isFinite(parsed) && parsed >= 50 && parsed <= 2000
  return (
    <div className={styles.wrap}>
      <div className={styles.options}>
        <button
          type="button"
          className={clsx(styles.option, value === undefined && styles.active)}
          onClick={() => set(undefined)}
        >
          {t('replyLengthFollowGlobal', { label: t(GLOBAL_LABEL[globalLength]) })}
        </button>
        {PRESETS.map((count) => (
          <button
            key={count}
            type="button"
            className={clsx(styles.option, value === count && styles.active)}
            onClick={() => set(count)}
          >
            {t('replyLengthMinChars', { count })}
          </button>
        ))}
      </div>
      <div className={styles.customRow}>
        <input
          type="number"
          className={styles.input}
          min={50}
          max={2000}
          step={50}
          placeholder={t('replyLengthCustomPlaceholder')}
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
        />
        <Button size="s" variant="outlined" disabled={!valid} onClick={() => set(parsed)}>
          {t('replyLengthApply')}
        </Button>
      </div>
      <p className={styles.hint}>{t('replyLengthHint')}</p>
    </div>
  )
}
