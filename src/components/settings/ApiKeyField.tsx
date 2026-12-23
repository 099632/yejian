import { useState } from 'react'
import { IconEditOutline16 } from '../base/icons.js'
import { useSettings } from '../../services/settings.js'
import { formatApiTestResult, testApiConnection } from '../../services/apiTest.js'
import { useIsMobile } from '../../app/viewport.js'
import { IconButton } from '../base/IconButton.js'
import { useApiKeyForm } from './useApiKeyForm.js'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import styles from './Settings.module.css'

/** API Key 的编辑状态：输入框与移动端底部的「确定」按钮共用 */
export const useApiKeyEditor = () => {
  const apiKey = useSettings((state) => state.apiKey)
  const [editing, setEditing] = useState(false)
  const form = useApiKeyForm(() => setEditing(false))
  return { apiKey, editing, setEditing, form, showInput: !apiKey || editing }
}

type ApiKeyEditor = ReturnType<typeof useApiKeyEditor>

/** API Key：保存后只显示掩码，点编辑按钮才能重新输入 */
export const ApiKeyField = ({ editor }: { editor: ApiKeyEditor }) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const { apiKey, editing, setEditing, form, showInput } = editor
  const [guideOpen, setGuideOpen] = useState(true)
  const [testing, setTesting] = useState(false)
  const activeCard = useSettings((state) =>
    state.apiCards.find((card) => card.id === state.activeCardId) ?? state.apiCards[0]
  )
  const officialDeepSeek = Boolean(activeCard && !activeCard.origin && activeCard.provider === 'deepseek')

  /** 真实调用一次极短请求：验证 Key、端点和流式协议，花费约 1 次最小调用。 */
  const testConnection = async () => {
    if (!apiKey || testing) {
      return
    }
    setTesting(true)
    try {
      const state = useSettings.getState()
      const result = await testApiConnection({
        origin: state.apiOrigin,
        path: state.apiPath,
        apiKey,
        model: state.model,
      })
      showToast(formatApiTestResult(result))
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className={styles.cell}>
      <div className={styles.apiKey}>
        <div className={styles.label}>{t('apiKeyStart')}</div>
        {apiKey && !editing ? (
          <div className={styles.apiKeySaved}>
            <span className={styles.apiKeyMask}>{'*'.repeat(apiKey.length)}</span>
            <button
              type="button"
              className={styles.confirm}
              disabled={testing}
              onClick={() => void testConnection()}
            >
              {testing ? t('apiTesting') : t('apiTest')}
            </button>
            <IconButton
              tone="primary"
              icon={<IconEditOutline16 />}
              tooltip={t('apiKeyEdit')}
              onClick={() => setEditing(true)}
            />
          </div>
        ) : (
          <div className={styles.apiKeyInput}>
            <input
              type="password"
              placeholder={t('apiKeyPlaceholder')}
              autoComplete="off"
              spellCheck={false}
              // 移动端打开设置时不弹键盘，点编辑后才聚焦
              autoFocus={!isMobile || editing}
              value={form.value}
              onChange={(event) => form.setValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  void form.submit()
                }
              }}
              onBlur={() => {
                // 修改时没输入就离开，回到已保存的状态
                if (apiKey && !form.value.trim()) {
                  setEditing(false)
                }
              }}
            />
            {!isMobile && form.value.trim() ? (
              <>
                <span className={styles.divider} />
                <button
                  type="button"
                  className={styles.confirm}
                  disabled={form.verifying}
                  // 保持输入框焦点
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void form.submit()}
                >
                  {form.verifying ? t('apiKeyVerifying') : t('confirm')}
                </button>
              </>
            ) : null}
          </div>
        )}
        {showInput && form.error ? <div className={styles.error}>{form.error}</div> : null}
        <div className={styles.apiKeyGuide}>
          <button
            type="button"
            className={styles.apiKeyGuideSummary}
            aria-expanded={guideOpen}
            onClick={() => setGuideOpen((value) => !value)}
          >
            {t('apiKeyGuideTitle')}
            <span className={styles.apiKeyGuideChevron}>{guideOpen ? '▴' : '▾'}</span>
          </button>
          {guideOpen ? (
            <div className={styles.apiKeyGuideBody}>
              <ol className={styles.apiKeyGuideSteps}>
                <li>
                  {officialDeepSeek ? (
                    <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener noreferrer">
                      {t('apiKeyGuideGet')}
                    </a>
                  ) : (
                    <b>{t('apiKeyGuideGet')}</b>
                  )}
                  {' — '}
                  {officialDeepSeek ? t('apiKeyInlineStep1') : t('apiKeyGuideThirdParty')}
                </li>
                {officialDeepSeek ? (
                  <>
                    <li>
                      <a href="https://platform.deepseek.com/top_up" target="_blank" rel="noopener noreferrer">
                        {t('apiKeyGuideTopUp')}
                      </a>
                      {' — '}
                      {t('apiKeyGuideTopUpHint')}
                    </li>
                    <li>
                      <a href="https://platform.deepseek.com/usage" target="_blank" rel="noopener noreferrer">
                        {t('apiKeyGuideUsage')}
                      </a>
                      {' — '}
                      {t('apiKeyGuideUsageHint')}
                    </li>
                  </>
                ) : null}
                <li>{t('apiKeyInlineStep2')}</li>
                <li>{t('apiKeyInlineStep3')}</li>
              </ol>
              {officialDeepSeek ? (
                <div className={styles.apiKeyPrice}>
                  <div className={styles.apiKeyPriceTitle}>{t('apiKeyGuidePricing')}</div>
                  <div className={styles.apiKeyPeak}>
                    <span><b>{t('apiKeyGuidePeak')}</b>{t('apiKeyGuidePeakTime')}</span>
                    <span><b>{t('apiKeyGuideOffPeak')}</b>{t('apiKeyGuideOffPeakTime')}</span>
                  </div>
                  <div className={styles.apiKeyPriceHead}>
                    <span>{t('apiKeyGuideModel')}</span>
                    <span>{t('apiKeyGuideInput')}</span>
                    <span>{t('apiKeyGuideOutput')}</span>
                    <span>{t('apiKeyGuideCache')}</span>
                  </div>
                  <div className={styles.apiKeyPriceRow}>
                    <b>Flash</b>
                    <span>¥2</span>
                    <span>¥8</span>
                    <span>¥0.04</span>
                  </div>
                  <div className={styles.apiKeyPriceRow}>
                    <b>V4 Pro</b>
                    <span>¥9</span>
                    <span>¥27</span>
                    <span>¥0.3</span>
                  </div>
                  <div className={styles.apiKeyGuideHint}>{t('apiKeyGuidePriceNote')}</div>
                </div>
              ) : null}
              <div className={styles.apiKeyGuideHint}>{t('apiKeyGuideCostRule')}</div>
              <div className={styles.apiKeyGuideHint}>{t('apiKeyInlineHint')}</div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** 移动端：输入 API Key 时在选项下方显示整行「确定」 */
export const ApiKeyConfirm = ({ editor: { showInput, form } }: { editor: ApiKeyEditor }) => {
  const t = useTranslate()
  return showInput && form.value.trim() ? (
    <button
      type="button"
      className={styles.mobileConfirm}
      disabled={form.verifying}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => void form.submit()}
    >
      {form.verifying ? t('apiKeyVerifying') : t('confirm')}
    </button>
  ) : null
}
