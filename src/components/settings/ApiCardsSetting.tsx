import { useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  addApiCard,
  removeApiCard,
  setActiveApiCard,
  setApiCardEnabled,
  setModel,
  updateApiCard,
  useSettings,
  type ApiCard,
} from '../../services/settings.js'
import { fetchCardModels } from '../../services/api/models.js'
import { PROVIDER_PRESETS, findPreset, type ProviderPreset } from '../../services/api/providerPresets.js'
import { formatApiTestResult, testApiConnection } from '../../services/apiTest.js'
import { Button } from '../base/Button.js'
import { pushTrash } from '../../services/trash.js'
import { IconButton } from '../base/IconButton.js'
import { IconEditOutline16, IconTrashOutline16 } from '../base/icons.js'
import { Toggle } from '../base/Toggle.js'
import { showToast } from '../base/toastState.js'
import type { TranslationKey } from '../../i18n/index.js'
import styles from './Settings.module.css'

/** API 站点卡片：平时是紧凑卡片，点「编辑」变成大卡片表单；拉取模型也在编辑态里 */
export const ApiCardsSetting = () => {
  const t = useTranslate()
  const cards = useSettings((state) => state.apiCards)
  const activeId = useSettings((state) => state.activeCardId)
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<ApiCard | null>(null)
  const [newCardId, setNewCardId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [manual, setManual] = useState('')
  const [presetQuery, setPresetQuery] = useState('')

  const active = cards.find((card) => card.id === activeId) ?? cards[0]

  const beginEdit = (card: ApiCard) => {
    setEditingId(card.id)
    setDraft({ ...card })
    setManual('')
    setAdding(false)
  }

  const beginAddPreset = (preset: ProviderPreset) => {
    const card = addApiCard({
      name: preset.name,
      origin: preset.baseUrl,
      path: preset.path,
      provider: preset.provider,
      protocol: preset.protocol,
      presetId: preset.id,
      models: preset.defaultModels ?? [],
    })
    setNewCardId(card.id)
    beginEdit(card)
  }

  const beginAddCustom = () => {
    const card = addApiCard({
      name: '自定义 OpenAI / Anthropic 兼容',
      origin: '',
      path: '/v1',
      provider: 'custom',
      protocol: 'auto',
      presetId: null,
    })
    setNewCardId(card.id)
    beginEdit(card)
  }

  const cancelEdit = () => {
    if (newCardId && newCardId === editingId) {
      removeApiCard(newCardId)
    }
    setNewCardId(null)
    setEditingId(null)
    setDraft(null)
  }

  const autoPullModels = async (card: ApiCard) => {
    if (!card.apiKey.trim()) {
      return
    }
    const result = await fetchCardModels(card)
    if (!result.ok) {
      return
    }
    const current = useSettings.getState().apiCards.find((item) => item.id === card.id)
    if (!current) {
      return
    }
    const models = current.models.length > 0 ? current.models : result.models.slice(0, 1)
    updateApiCard(card.id, {
      availableModels: result.models,
      modelsAt: Date.now(),
      models,
    })
    if (models.length > 0 && current.id === useSettings.getState().activeCardId) {
      setModel(models[0])
    }
    showToast({ key: 'modelPullDone', params: { count: result.models.length } })
  }

  const saveEdit = () => {
    if (!draft) {
      return
    }
    const saved = { ...draft }
    setActiveApiCard(draft.id)
    updateApiCard(draft.id, {
      name: draft.name.trim() || draft.origin || 'DeepSeek 官方',
      origin: draft.origin.trim().replace(/\/+$/, ''),
      path: draft.path.trim() || (draft.protocol === 'anthropic' ? '/anthropic/v1' : '/v1'),
      // 协议必须一起保存：漏掉会让卡片回落到 Anthropic，测试和聊天都会打错端点（405）
      protocol: draft.protocol ?? 'anthropic',
      presetId: draft.presetId ?? null,
      apiKey: draft.apiKey.trim(),
      models: draft.models,
      availableModels: draft.availableModels,
      modelsAt: draft.modelsAt,
    })
    setNewCardId(null)
    setEditingId(null)
    setDraft(null)
    // 保存 Key 后自动拉一次模型；失败静默，用户仍可手动点「拉取模型」
    void autoPullModels(saved)
  }

  const pull = async () => {
    if (!draft) {
      return
    }
    setLoading(true)
    try {
      const result = await fetchCardModels(draft)
      if (result.ok) {
        setDraft((current) =>
          current ? { ...current, availableModels: result.models, modelsAt: Date.now() } : current
        )
        showToast({ key: 'modelPullDone', params: { count: result.models.length } })
      } else {
        const reason: Record<string, TranslationKey> = {
          'no-key': 'modelPullNoKey',
          auth: 'modelPullAuth',
          'not-found': 'modelPullNotFound',
          network: 'modelPullNetwork',
          empty: 'modelPullEmpty',
        }
        showToast({ key: reason[result.reason] ?? 'modelPullNetwork', type: 'error' })
      }
    } finally {
      setLoading(false)
    }
  }

  /** 用这张卡自己的 origin/path/apiKey/models 实测一次连通性；测试期间禁用所有测试按钮，避免重复请求 */
  const test = async (card: ApiCard) => {
    if (testingId !== null) {
      return
    }
    setTestingId(card.id)
    try {
      const result = await testApiConnection({
        origin: card.origin,
        path: card.path,
        apiKey: card.apiKey,
        model: card.models[0],
        protocol: card.protocol,
      })
      showToast(formatApiTestResult(result))
    } finally {
      setTestingId(null)
    }
  }

  const toggleModel = (model: string, checked: boolean) => {
    setDraft((current) => {
      if (!current) {
        return current
      }
      return {
        ...current,
        models: checked
          ? [...new Set([...current.models, model])]
          : current.models.filter((item) => item !== model),
      }
    })
  }

  const addManual = () => {
    const value = manual.trim()
    if (!value || !draft) {
      return
    }
    setDraft({ ...draft, models: [...new Set([...draft.models, value])] })
    setManual('')
  }

  return (
    <div className={styles.apiCards}>
      <div className={styles.apiCardsHead}>
        <div>
          <div className={styles.label}>{t('apiCardsTitle')}</div>
          <div className={styles.description}>{t('apiCardsHint')}</div>
        </div>
        <Button size="s" variant="outlined" onClick={() => setAdding((value) => !value)}>
          {t('apiCardAdd')}
        </Button>
      </div>

      {adding ? (
        <div className={styles.providerDirectory}>
          <input
            className={styles.modelInput}
            value={presetQuery}
            placeholder={t('providerSearchPlaceholder')}
            onChange={(event) => setPresetQuery(event.target.value)}
          />
          <div className={styles.providerGrid}>
            {PROVIDER_PRESETS.filter((preset) =>
              preset.name.toLowerCase().includes(presetQuery.trim().toLowerCase())
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={styles.providerCard}
                onClick={() => beginAddPreset(preset)}
              >
                <span className={styles.providerAvatar}>{preset.name.slice(0, 1)}</span>
                <span className={styles.providerInfo}>
                  <b>{preset.name}</b>
                  <small>{preset.protocol === 'anthropic' ? 'Anthropic' : 'OpenAI'}</small>
                </span>
              </button>
            ))}
          </div>
          <button type="button" className={styles.providerCustom} onClick={beginAddCustom}>
            ＋ {t('providerCustomEntry')}
          </button>
        </div>
      ) : null}

      <div className={styles.apiCardList}>
        {cards.map((card) => {
          const isActive = card.id === active?.id
          const isEditing = card.id === editingId && draft !== null
          return (
            <div
              key={card.id}
              className={`${styles.apiCard} ${isActive ? styles.apiCardActive : ''} ${
                isEditing ? styles.apiCardEditing : ''
              }`}
            >
              {isEditing && draft ? (
                <div className={styles.apiCardForm}>
                  <div className={styles.apiCardName}>{t('apiCardEditing')}</div>
                  <label className={styles.apiField}>
                    <span>{t('apiCardName')}</span>
                    <input
                      className={styles.modelInput}
                      value={draft.name}
                      onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                      placeholder={t('apiCardNamePlaceholder')}
                    />
                  </label>
                  <label className={styles.apiField}>
                    <span>{t('apiCardKey')}</span>
                    <input
                      className={styles.modelInput}
                      type="password"
                      value={draft.apiKey}
                      onChange={(event) => setDraft({ ...draft, apiKey: event.target.value })}
                      placeholder="sk-..."
                    />
                    {(() => {
                      const preset = findPreset(draft.presetId ?? undefined)
                      return preset?.keyUrl ? (
                        <a className={styles.providerKeyLink} href={preset.keyUrl} target="_blank" rel="noopener noreferrer">
                          {t('providerGetKey')}
                        </a>
                      ) : null
                    })()}
                  </label>
                  <details className={styles.providerAdvanced}>
                    <summary>{t('providerAdvanced')}</summary>
                    <label className={styles.apiField}>
                      <span>{t('settingsApiOrigin')}</span>
                      <input
                        className={styles.modelInput}
                        value={draft.origin}
                        onChange={(event) => setDraft({ ...draft, origin: event.target.value })}
                        placeholder="https://api.deepseek.com（官方可留空）"
                      />
                    </label>
                    <label className={styles.apiField}>
                      <span>{t('settingsApiPath')}</span>
                      <input
                        className={styles.modelInput}
                        value={draft.path}
                        onChange={(event) => setDraft({ ...draft, path: event.target.value })}
                        placeholder="/anthropic/v1"
                      />
                    </label>
                    <label className={styles.apiField}>
                      <span>{t('apiCardProtocol')}</span>
                      <select
                        className={styles.modelInput}
                        value={draft.protocol ?? 'anthropic'}
                        onChange={(event) => {
                          const value = event.target.value
                          const nextProtocol =
                            value === 'openai' ? 'openai' : value === 'auto' ? 'auto' : 'anthropic'
                          const current = draft.path.trim()
                          const isDefault =
                            current === '' || current === '/v1' || current === '/anthropic/v1'
                          const nextPath = isDefault
                            ? nextProtocol === 'anthropic' && draft.provider === 'deepseek'
                              ? '/anthropic/v1'
                              : '/v1'
                            : draft.path
                          setDraft({ ...draft, protocol: nextProtocol, path: nextPath })
                        }}
                      >
                        <option value="auto">{t('apiCardProtocolAuto')}</option>
                        <option value="anthropic">{t('apiCardProtocolAnthropic')}</option>
                        <option value="openai">{t('apiCardProtocolOpenAI')}</option>
                      </select>
                    </label>
                  </details>
                  <div className={styles.apiModelsHead}>
                    <span className={styles.label}>{t('modelCardsTitle')}</span>
                    <Button size="s" variant="outlined" disabled={loading} onClick={() => void pull()}>
                      {loading ? t('modelPullRunning') : t('modelPull')}
                    </Button>
                  </div>
                  {(draft.availableModels ?? []).length === 0 ? (
                    <p className={styles.storageTip}>{t('modelPullEmpty')}</p>
                  ) : (
                    <div className={styles.modelCheckList}>
                      {(draft.availableModels ?? []).map((model) => (
                        <label key={model} className={styles.modelCheck}>
                          <input
                            type="checkbox"
                            checked={draft.models.includes(model)}
                            onChange={(event) => toggleModel(model, event.target.checked)}
                          />
                          <span>{model}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  <div className={styles.modelManualRow}>
                    <input
                      className={styles.modelInput}
                      value={manual}
                      placeholder={t('modelManualPlaceholder')}
                      onChange={(event) => setManual(event.target.value)}
                    />
                    <Button size="s" variant="outlined" onClick={addManual}>
                      {t('modelAdd')}
                    </Button>
                  </div>
                  <div className={styles.apiCardEditActions}>
                    <Button
                      size="s"
                      variant="outlined"
                      className={styles.apiCardTest}
                      disabled={testingId !== null}
                      onClick={() => void test(draft)}
                    >
                      {testingId !== null ? t('apiCardTesting') : t('apiCardTest')}
                    </Button>
                    <Button size="s" variant="outlined" onClick={cancelEdit}>
                      {t('cancel')}
                    </Button>
                    <Button size="s" onClick={saveEdit}>
                      {t('save')}
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <div className={styles.apiCardHeadRow}>
                    <button
                      type="button"
                      className={styles.apiCardMain}
                      onClick={() => setActiveApiCard(card.id)}
                    >
                      <span className={styles.apiCardName}>
                        {card.name || card.origin || 'DeepSeek 官方'}
                        {isActive ? (
                          <span className={styles.apiCardBadge}>{t('apiCardCurrent')}</span>
                        ) : null}
                      </span>
                      <span className={styles.apiCardMeta}>
                        {card.origin || 'api.deepseek.com'} · {card.models.length} {t('apiCardModels')}
                        {card.apiKey ? '' : ` · ${t('apiCardNoKey')}`}
                      </span>
                    </button>
                    <div className={styles.apiCardActions}>
                      <Button
                        size="s"
                        variant="outlined"
                        className={styles.apiCardTest}
                        disabled={testingId !== null}
                        onClick={() => void test(card)}
                      >
                        {testingId === card.id ? t('apiCardTesting') : t('apiCardTest')}
                      </Button>
                      <IconButton
                        icon={<IconEditOutline16 />}
                        tooltip={t('cardsEdit')}
                        onClick={() => beginEdit(card)}
                      />
                      <Toggle
                        label={t('apiCardEnable')}
                        checked={card.enabled}
                        onChange={(enabled) => setApiCardEnabled(card.id, enabled)}
                      />
                      <IconButton
                        icon={<IconTrashOutline16 />}
                        tooltip={t('apiCardDelete')}
                        disabled={cards.length <= 1}
                        onClick={() => {
                          pushTrash('apiCard', card.name || card.origin || 'DeepSeek 官方', card)
                          if (editingId === card.id) {
                            cancelEdit()
                          }
                          removeApiCard(card.id)
                        }}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
