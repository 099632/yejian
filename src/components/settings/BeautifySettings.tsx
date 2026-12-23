import { useTranslate } from '../../i18n/index.js'
import {
  resetMessageTypography,
  setAppearance,
  useSettings,
  type AssistantBubbleBorder,
  type BubbleBorder,
} from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Select } from '../base/Select.js'
import { Toggle } from '../base/Toggle.js'
import { SettingCell } from './SettingCell.js'
import styles from './Settings.module.css'
import preview from './BeautifySettings.module.css'

const ASSISTANT_BUBBLE_DEFAULT_BG = '#f8faff'

const SectionLabel = ({ label }: { label: string }) => (
  <div className={styles.sectionLabel}>{label}</div>
)

/** 美化：对话框排版、气泡、页面宽度、设置辨识度 + 实时小预览 */
export const BeautifySettings = () => {
  const t = useTranslate()
  const appearance = useSettings((state) => state.appearance)

  return (
    <div className={preview.layout}>
      <div className={preview.controls}>
        <SectionLabel label={t('beautifyGroupSkin')} />
        <div className={preview.skinGrid}>
          {(
            [
              ['original', '#4d6bfe', '#ffffff'],
              ['border', '#bd5151', '#f9f6f4'],
              ['nord', '#5e81ac', '#eceff4'],
              ['twilight', '#7c5cbf', '#f7f3fb'],
              ['github', '#0969da', '#ffffff'],
              ['forest', '#2f7d5a', '#f5f7f3'],
            ] as const
          ).map(([id, accent, bg]) => (
            <button
              key={id}
              type="button"
              className={preview.skinCard}
              aria-pressed={appearance.skin === id}
              onClick={() => setAppearance({ skin: id })}
            >
              <span className={preview.skinSwatch} style={{ background: bg }}>
                <span className={preview.skinDot} style={{ background: accent }} />
              </span>
              <span className={preview.skinName}>{t(`skin_${id}` as never)}</span>
            </button>
          ))}
        </div>

        <SectionLabel label={t('beautifyGroupPage')} />
        <SettingCell
          label={t('appearanceMessageMaxWidth')}
          description={t('appearanceMessageMaxWidthHint')}
          status={null}
          action={
            <div className={styles.scaleRow}>
              <input
                className={styles.range}
                type="range"
                min={560}
                max={1000}
                step={20}
                value={appearance.messageMaxWidth}
                aria-label={t('appearanceMessageMaxWidth')}
                onChange={(event) => setAppearance({ messageMaxWidth: Number(event.target.value) })}
              />
              <span className={styles.scaleValue}>{appearance.messageMaxWidth}px</span>
            </div>
          }
        />
        <SettingCell
          label={t('appearanceDeepSeekStyle')}
          description={t('appearanceDeepSeekStyleHint')}
          status={null}
          action={
            <Button
              size="s"
              variant="outlined"
              onClick={() =>
                setAppearance({
                  messageFontSize: 16,
                  messageLetterSpacing: 0,
                  messageLineHeight: 1.75,
                  messageGap: 0,
                  messagePaddingX: 16,
                  messageMaxWidth: 760,
                  assistantBubble: false,
                  bubbleRadius: 22,
                })
              }
            >
              {t('appearanceDeepSeekApply')}
            </Button>
          }
        />

        <SectionLabel label={t('appearanceGroupFont')} />
        <SettingCell
          label={t('appearanceFontSize')}
          description={t('appearanceFontSizeHint')}
          status={null}
          action={
            <input
              className={styles.range}
              type="range"
              min={12}
              max={24}
              step={1}
              value={appearance.messageFontSize}
              aria-label={t('appearanceFontSize')}
              onChange={(event) => setAppearance({ messageFontSize: Number(event.target.value) })}
            />
          }
        />
        <SettingCell
          label={t('appearanceLetterSpacing')}
          status={null}
          action={
            <div className={styles.scaleRow}>
              <input
                className={styles.range}
                type="range"
                min={-1}
                max={3}
                step={0.5}
                value={appearance.messageLetterSpacing}
                aria-label={t('appearanceLetterSpacing')}
                onChange={(event) =>
                  setAppearance({ messageLetterSpacing: Number(event.target.value) })
                }
              />
              <span className={styles.scaleValue}>{appearance.messageLetterSpacing}px</span>
            </div>
          }
        />
        <SettingCell
          label={t('appearanceLineHeight')}
          status={null}
          action={
            <div className={styles.scaleRow}>
              <input
                className={styles.range}
                type="range"
                min={1.2}
                max={2.2}
                step={0.1}
                value={appearance.messageLineHeight}
                aria-label={t('appearanceLineHeight')}
                onChange={(event) =>
                  setAppearance({ messageLineHeight: Number(event.target.value) })
                }
              />
              <span className={styles.scaleValue}>{appearance.messageLineHeight.toFixed(1)}</span>
            </div>
          }
        />
        <SettingCell
          label={t('appearanceMessageGap')}
          status={null}
          action={
            <div className={styles.scaleRow}>
              <input
                className={styles.range}
                type="range"
                min={0}
                max={24}
                step={2}
                value={appearance.messageGap}
                aria-label={t('appearanceMessageGap')}
                onChange={(event) => setAppearance({ messageGap: Number(event.target.value) })}
              />
              <span className={styles.scaleValue}>{appearance.messageGap}px</span>
            </div>
          }
        />
        <SettingCell
          label={t('appearancePaddingX')}
          status={null}
          action={
            <div className={styles.scaleRow}>
              <input
                className={styles.range}
                type="range"
                min={8}
                max={28}
                step={2}
                value={appearance.messagePaddingX}
                aria-label={t('appearancePaddingX')}
                onChange={(event) => setAppearance({ messagePaddingX: Number(event.target.value) })}
              />
              <span className={styles.scaleValue}>{appearance.messagePaddingX}px</span>
            </div>
          }
        />

        <SectionLabel label={t('appearanceGroupMyBubble')} />
        <SettingCell
          label={t('appearanceBubbleRadius')}
          status={null}
          action={
            <input
              className={styles.range}
              type="range"
              min={0}
              max={28}
              step={2}
              value={appearance.bubbleRadius}
              aria-label={t('appearanceBubbleRadius')}
              onChange={(event) => setAppearance({ bubbleRadius: Number(event.target.value) })}
            />
          }
        />
        <SettingCell
          label={t('appearanceBubbleBorder')}
          status={null}
          action={
            <Select
              ariaLabel={t('appearanceBubbleBorder')}
              value={appearance.bubbleBorder}
              options={[
                { value: 'none', label: t('appearanceBorderNone') },
                { value: 'solid', label: t('appearanceBorderSolid') },
                { value: 'dashed', label: t('appearanceBorderDashed') },
              ]}
              onChange={(value) => setAppearance({ bubbleBorder: value as BubbleBorder })}
            />
          }
        />
        {appearance.bubbleBorder !== 'none' ? (
          <SettingCell
            label={t('appearanceBorderColor')}
            status={null}
            action={
              <input
                className={styles.colorInput}
                type="color"
                value={appearance.bubbleBorderColor}
                aria-label={t('appearanceBorderColor')}
                onChange={(event) => setAppearance({ bubbleBorderColor: event.target.value })}
              />
            }
          />
        ) : null}

        <SectionLabel label={t('appearanceGroupAssistantBubble')} />
        <SettingCell
          label={t('appearanceAssistantBubble')}
          description={t('appearanceAssistantBubbleHint')}
          status={null}
          action={
            <Toggle
              label={t('appearanceAssistantBubble')}
              checked={appearance.assistantBubble}
              onChange={(checked) => setAppearance({ assistantBubble: checked })}
            />
          }
        />
        {appearance.assistantBubble ? (
          <>
            <SettingCell
              label={t('appearanceAssistantBubbleRadius')}
              status={null}
              action={
                <input
                  className={styles.range}
                  type="range"
                  min={0}
                  max={28}
                  step={2}
                  value={appearance.assistantBubbleRadius}
                  aria-label={t('appearanceAssistantBubbleRadius')}
                  onChange={(event) =>
                    setAppearance({ assistantBubbleRadius: Number(event.target.value) })
                  }
                />
              }
            />
            <SettingCell
              label={t('appearanceAssistantBubbleBorder')}
              status={null}
              action={
                <Select
                  ariaLabel={t('appearanceAssistantBubbleBorder')}
                  value={appearance.assistantBubbleBorder}
                  options={[
                    { value: 'none', label: t('appearanceBorderNone') },
                    { value: 'solid', label: t('appearanceBorderSolid') },
                  ]}
                  onChange={(value) =>
                    setAppearance({ assistantBubbleBorder: value as AssistantBubbleBorder })
                  }
                />
              }
            />
            {appearance.assistantBubbleBorder !== 'none' ? (
              <SettingCell
                label={t('appearanceAssistantBubbleBorderColor')}
                status={null}
                action={
                  <input
                    className={styles.colorInput}
                    type="color"
                    value={appearance.assistantBubbleBorderColor}
                    aria-label={t('appearanceAssistantBubbleBorderColor')}
                    onChange={(event) =>
                      setAppearance({ assistantBubbleBorderColor: event.target.value })
                    }
                  />
                }
              />
            ) : null}
            <SettingCell
              label={t('appearanceAssistantBubbleBackground')}
              description={t('appearanceAssistantBubbleBackgroundHint')}
              status={null}
              action={
                <div className={styles.avatarRow}>
                  <input
                    className={styles.colorInput}
                    type="color"
                    value={appearance.assistantBubbleBackground || ASSISTANT_BUBBLE_DEFAULT_BG}
                    aria-label={t('appearanceAssistantBubbleBackground')}
                    onChange={(event) =>
                      setAppearance({ assistantBubbleBackground: event.target.value })
                    }
                  />
                  {appearance.assistantBubbleBackground ? (
                    <Button
                      size="s"
                      variant="outlined"
                      onClick={() => setAppearance({ assistantBubbleBackground: '' })}
                    >
                      {t('appearanceBubbleBackgroundDefault')}
                    </Button>
                  ) : null}
                </div>
              }
            />
          </>
        ) : null}

        <SectionLabel label={t('appearanceGroupSidebar')} />
        <SettingCell
          label={t('appearancePinCollapse')}
          description={t('appearancePinCollapseHint')}
          status={null}
          action={
            <Toggle
              label={t('appearancePinCollapse')}
              checked={appearance.pinCollapse}
              onChange={(checked) => setAppearance({ pinCollapse: checked })}
            />
          }
        />

        <SectionLabel label={t('beautifyGroupEmphasis')} />
        <SettingCell
          label={t('beautifyEmphasis')}
          description={t('beautifyEmphasisHint')}
          status={null}
          action={
            <Select
              ariaLabel={t('beautifyEmphasis')}
              value={appearance.uiEmphasis}
              options={[
                { value: 'original', label: t('beautifyEmphasisOriginal') },
                { value: 'soft', label: t('beautifyEmphasisSoft') },
                { value: 'strong', label: t('beautifyEmphasisStrong') },
                { value: 'pattern', label: t('beautifyEmphasisPattern') },
              ]}
              onChange={(value) =>
                setAppearance({ uiEmphasis: value as 'original' | 'soft' | 'strong' | 'pattern' })
              }
            />
          }
        />
        <SettingCell
          label={t('appearanceResetTypography')}
          description={t('appearanceResetTypographyHint')}
          status={null}
          action={
            <Button size="s" variant="outlined" onClick={resetMessageTypography}>
              {t('appearanceResetAction')}
            </Button>
          }
        />
      </div>

      <aside className={preview.preview}>
        <div className={preview.previewTitle}>{t('beautifyPreviewTitle')}</div>
        <div
          className={preview.chat}
          style={{
            fontSize: `${appearance.messageFontSize}px`,
            letterSpacing: `${appearance.messageLetterSpacing}px`,
            lineHeight: appearance.messageLineHeight,
            gap: `${appearance.messageGap}px`,
          }}
        >
          <div
            className={preview.userBubble}
            style={{
              borderRadius: `${appearance.bubbleRadius}px`,
              padding: `8px ${appearance.messagePaddingX}px`,
              borderStyle: appearance.bubbleBorder,
              borderColor:
                appearance.bubbleBorder === 'none' ? 'transparent' : appearance.bubbleBorderColor,
            }}
          >
            {t('beautifyPreviewUser')}
          </div>
          <div
            className={preview.assistant}
            style={
              appearance.assistantBubble
                ? {
                    borderRadius: `${appearance.assistantBubbleRadius}px`,
                    borderStyle: appearance.assistantBubbleBorder,
                    borderColor:
                      appearance.assistantBubbleBorder === 'none'
                        ? 'transparent'
                        : appearance.assistantBubbleBorderColor,
                    background: appearance.assistantBubbleBackground || ASSISTANT_BUBBLE_DEFAULT_BG,
                  }
                : {
                    borderRadius: 0,
                    borderColor: 'transparent',
                    background: 'transparent',
                  }
            }
          >
            {t('beautifyPreviewAssistant')}
          </div>
        </div>
        <div className={preview.card}>
          <div className={preview.cardTitle}>{t('beautifyPreviewCard')}</div>
          <div className={preview.cardHint}>{t('beautifyPreviewCardHint')}</div>
        </div>
      </aside>
    </div>
  )
}
