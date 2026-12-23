import { useTranslate } from '../../i18n/index.js'
import { Select } from '../base/Select.js'
import { SettingCell } from './SettingCell.js'
import { setRoleplay, useSettings } from '../../services/settings.js'
import styles from './Settings.module.css'

/** 对戏的表达与全局记忆：描写密度、心理描写、长期记忆 note */
export const RoleplayStyleSettings = () => {
  const t = useTranslate()
  const roleplay = useSettings((state) => state.roleplay)
  return (
    <>
      <SettingCell
        label={t('settingsNarration')}
        description={t('settingsNarrationHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsNarration')}
            value={roleplay.narration}
            options={[
              { value: 'concise', label: t('settingsNarrationConcise') },
              { value: 'balanced', label: t('settingsNarrationBalanced') },
              { value: 'cinematic', label: t('settingsNarrationCinematic') },
            ]}
            onChange={(value) => setRoleplay({ narration: value as 'concise' | 'balanced' | 'cinematic' })}
          />
        }
      />
      <SettingCell
        label={t('settingsInnerThoughts')}
        description={t('settingsInnerThoughtsHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsInnerThoughts')}
            value={roleplay.innerThoughts}
            options={[
              { value: 'low', label: t('settingsInnerLow') },
              { value: 'normal', label: t('settingsInnerNormal') },
              { value: 'high', label: t('settingsInnerHigh') },
            ]}
            onChange={(value) => setRoleplay({ innerThoughts: value as 'low' | 'normal' | 'high' })}
          />
        }
      />
      <div className={styles.cardField}>
        <div className={styles.fieldLabel}>{t('memoryNote')}</div>
        <textarea
          className={styles.personaText}
          value={roleplay.memoryNote}
          onChange={(event) => setRoleplay({ memoryNote: event.target.value })}
        />
        <div className={styles.fieldHint}>{t('memoryNoteHint')}</div>
      </div>
    </>
  )
}
