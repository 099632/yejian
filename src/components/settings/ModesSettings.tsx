import { useTranslate } from '../../i18n/index.js'
import { Select } from '../base/Select.js'
import { SettingCell } from './SettingCell.js'
import {
  setDefaultMode,
  setWorldSettings,
  setWriteSettings,
  useSettings,
  type ModeId,
} from '../../services/settings.js'
import { listModes } from '../../core/modes/registry.js'
import type { TranslationKey } from '../../i18n/index.js'

/** 新对话默认模式（通用 → 模型与生成） */
export const DefaultModeSetting = () => {
  const t = useTranslate()
  const defaultMode = useSettings((state) => state.defaultMode)
  return (
    <SettingCell
      label={t('settingsDefaultMode')}
      description={t('settingsDefaultModeHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsDefaultMode')}
          value={defaultMode}
          options={listModes().map((mode) => ({
            value: mode.id,
            label: t(mode.labelKey as TranslationKey),
          }))}
          onChange={(value) => setDefaultMode(value as ModeId)}
        />
      }
    />
  )
}

/** 漫游输出风格 + 篇幅（漫游页） */
export const WanderOutputSettings = () => {
  const t = useTranslate()
  const world = useSettings((state) => state.world)
  return (
    <>
      <SettingCell
        label={t('settingsWorldStyle')}
        description={t('settingsWorldStyleHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsWorldStyle')}
            value={world.outputStyle}
            options={[
              { value: 'hybrid', label: t('worldStyleHybrid') },
              { value: 'narrative', label: t('worldStyleNarrative') },
              { value: 'system', label: t('worldStyleSystem') },
            ]}
            onChange={(value) =>
              setWorldSettings({ outputStyle: value as 'narrative' | 'system' | 'hybrid' })
            }
          />
        }
      />
      <SettingCell
        label={t('worldFocus')}
        description={t('worldFocusSettingHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('worldFocus')}
            value={world.storyFocus}
            options={[
              { value: 'life', label: t('worldFocusLife') },
              { value: 'balanced', label: t('worldFocusBalanced') },
              { value: 'mainline', label: t('worldFocusMainline') },
            ]}
            onChange={(value) =>
              setWorldSettings({ storyFocus: value as 'life' | 'balanced' | 'mainline' })
            }
          />
        }
      />
      <SettingCell
        label={t('settingsWorldLength')}
        description={t('settingsWorldLengthHint')}
        status={null}
        action={
          <Select
            ariaLabel={t('settingsWorldLength')}
            value={world.length}
            options={[
              { value: 'short', label: t('worldLengthShort') },
              { value: 'medium', label: t('worldLengthMedium') },
              { value: 'long', label: t('worldLengthLong') },
            ]}
            onChange={(value) => setWorldSettings({ length: value as 'short' | 'medium' | 'long' })}
          />
        }
      />
    </>
  )
}

/** 执笔默认章节字数（执笔页） */
export const WritingDefaults = () => {
  const t = useTranslate()
  const write = useSettings((state) => state.write)
  return (
    <SettingCell
      label={t('settingsWriteTarget')}
      description={t('settingsWriteTargetHint')}
      status={null}
      action={
        <Select
          ariaLabel={t('settingsWriteTarget')}
          value={String(write.defaultTargetChars)}
          options={['1000', '1500', '2000', '3000', '5000'].map((value) => ({
            value,
            label: t('replyTargetPreset', { count: Number(value) }),
          }))}
          onChange={(value) => setWriteSettings({ defaultTargetChars: Number(value) })}
        />
      }
    />
  )
}
