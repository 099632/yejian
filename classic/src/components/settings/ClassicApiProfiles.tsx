import { useId, useState, type FormEvent } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import {
  activateApiProfile,
  removeApiProfile,
  saveApiProfile,
  useSettings,
  type ApiProfile,
} from '../../services/settings.js'
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  DEFAULT_API_ORIGIN,
  PROVIDER_PRESETS,
  buildEndpoint,
  findPresetByEndpoint,
  findPresetById,
  type ProviderPreset,
} from '../../services/api/providerPresets.js'
import { Button } from '../base/Button.js'
import { showToast } from '../base/toastState.js'
import { formatApiTestResult, testApiConnection } from '../../services/apiTest.js'
import { fetchCardModels } from '../../services/api/models.js'
import { normalizeApiKey } from './useApiKeyForm.js'
import styles from './ClassicApiProfiles.module.css'

type Draft = {
  id?: string
  name: string
  presetId: string
  origin: string
  path: string
  key: string
  model: string
  models: string[]
  availableModels: string[]
  modelsAt: number
}

const stripTrailingSlash = (value: string) => value.trim().replace(/\/+$/, '')

const presetIdOf = (profile: Pick<ApiProfile, 'apiOrigin' | 'apiPath'>) =>
  findPresetByEndpoint(profile.apiOrigin, profile.apiPath)?.id ?? 'custom'

const presetHost = (preset: ProviderPreset) => {
  if (!preset.baseUrl) {
    return 'api.deepseek.com'
  }
  try {
    return new URL(preset.baseUrl).host
  } catch {
    return preset.baseUrl
  }
}

export const ClassicApiProfiles = ({ onOpenGuide }: { onOpenGuide?: () => void }) => {
  const t = useTranslate()
  const id = useId()
  const [testingId, setTestingId] = useState<string | null>(null)
  const [pulling, setPulling] = useState(false)
  const [manual, setManual] = useState('')
  const profiles = useSettings((state) => state.apiProfiles)
  const activeId = useSettings((state) => state.activeApiProfileId)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [adding, setAdding] = useState(false)
  const [presetQuery, setPresetQuery] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [error, setError] = useState<TranslationKey | null>(null)
  const saved = profiles.find((item) => item.id === draft?.id)
  const endpointChanged = Boolean(
    saved &&
    draft &&
    (stripTrailingSlash(draft.origin) !== stripTrailingSlash(saved.apiOrigin) ||
      draft.path.trim() !== saved.apiPath.trim())
  )
  const draftPreset = findPresetById(draft?.presetId)
  // 编辑态里 Key 留空表示沿用原 Key；测试时要用实际会保存的 Key。
  const editorKey = draft
    ? normalizeApiKey(draft.key) || (saved && !endpointChanged ? saved.apiKey ?? '' : '')
    : ''
  const runTest = async (
    input: { origin: string; path: string; apiKey: string; model?: string },
    id: string
  ) => {
    if (testingId !== null) {
      return
    }
    setTestingId(id)
    try {
      showToast(formatApiTestResult(await testApiConnection(input)))
    } finally {
      setTestingId(null)
    }
  }
  const pullModels = async () => {
    if (!draft || pulling) {
      return
    }
    if (!editorKey) {
      showToast(t('modelPullNoKey'))
      return
    }
    setPulling(true)
    try {
      const result = await fetchCardModels({
        origin: draft.origin,
        path: draft.path,
        apiKey: editorKey,
      })
      if (!result.ok) {
        const reason: Record<string, TranslationKey> = {
          'no-key': 'modelPullNoKey',
          auth: 'modelPullAuth',
          'not-found': 'modelPullNotFound',
          network: 'modelPullNetwork',
          empty: 'modelPullEmpty',
        }
        showToast(t(reason[result.reason] ?? 'modelPullNetwork'))
        return
      }
      setDraft((current) => {
        if (!current) {
          return current
        }
        const models = current.models.length > 0 ? current.models : result.models.slice(0, 1)
        const model = models.includes(current.model) ? current.model : (models[0] ?? current.model)
        return {
          ...current,
          availableModels: result.models,
          models,
          modelsAt: Date.now(),
          model,
        }
      })
      showToast(t('modelPullDone', { count: result.models.length }))
    } finally {
      setPulling(false)
    }
  }

  const toggleModel = (item: string, checked: boolean) => {
    setDraft((current) => {
      if (!current) {
        return current
      }
      const models = checked
        ? [...new Set([...current.models, item])]
        : current.models.filter((model) => model !== item)
      const model = models.includes(current.model) ? current.model : (models[0] ?? current.model)
      return { ...current, models, model }
    })
  }

  const addManualModel = () => {
    const value = manual.trim()
    if (!value || !draft) {
      return
    }
    setDraft((current) => {
      if (!current) {
        return current
      }
      return {
        ...current,
        models: [...new Set([...current.models, value])],
        availableModels: [...new Set([...current.availableModels, value])],
        model: current.model || value,
      }
    })
    setManual('')
  }

  const query = presetQuery.trim().toLowerCase()
  const visiblePresets = PROVIDER_PRESETS.filter(
    (preset) =>
      !query ||
      preset.name.toLowerCase().includes(query) ||
      preset.id.includes(query) ||
      preset.baseUrl.toLowerCase().includes(query)
  )

  const openDraft = (profile: ApiProfile, copy = false) => {
    setError(null)
    setConfirmDelete(null)
    setAdding(false)
    setDraft({
      id: copy ? undefined : profile.id,
      name: copy ? t('classicApiProfileCopyName', { name: profile.name }) : profile.name,
      presetId: presetIdOf(profile),
      origin: profile.apiOrigin,
      path: profile.apiPath,
      key: '',
      model: profile.model,
      models: profile.models,
      availableModels: profile.availableModels,
      modelsAt: profile.modelsAt,
    })
  }

  const openPreset = (preset: ProviderPreset) => {
    setError(null)
    setConfirmDelete(null)
    setAdding(false)
    setDraft({
      name: preset.name,
      presetId: preset.id,
      origin: preset.baseUrl,
      path: preset.path,
      key: '',
      model: preset.models?.[0] ?? '',
      models: preset.models ?? [],
      availableModels: preset.models ?? [],
      modelsAt: 0,
    })
  }

  const openCustom = () => {
    setError(null)
    setConfirmDelete(null)
    setAdding(false)
    setDraft({
      name: t('classicProviderCustom'),
      presetId: 'custom',
      origin: '',
      path: '/v1',
      key: '',
      model: '',
      models: [],
      availableModels: [],
      modelsAt: 0,
    })
  }

  const patch = (update: Partial<Draft>) => {
    setError(null)
    setDraft((current) => {
      if (!current) {
        return current
      }
      const next = { ...current, ...update }
      if (next.origin !== current.origin || next.path !== current.path) {
        next.key = ''
        next.models = []
        next.availableModels = []
        next.modelsAt = 0
        next.model = ''
      }
      return next
    })
  }

  const choosePreset = (presetId: string) => {
    if (!draft || presetId === draft.presetId) {
      return
    }
    const next = findPresetById(presetId)
    if (!next) {
      patch({ presetId: 'custom' })
      return
    }
    const previous = findPresetById(draft.presetId)
    const keepName = Boolean(draft.name.trim()) && draft.name !== (previous?.name ?? '')
    patch({
      presetId: next.id,
      origin: next.baseUrl,
      path: next.path,
      name: keepName ? draft.name : next.name,
      models: next.models ?? [],
      availableModels: next.models ?? [],
      modelsAt: 0,
      model: next.models?.[0] ?? '',
    })
  }

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!draft) {
      return
    }
    const name = draft.name.trim()
    const origin = stripTrailingSlash(draft.origin)
    const path = draft.path.trim()
    if (!name) {
      setError('classicApiProfileNameRequired')
      return
    }
    if (!origin && draft.presetId !== 'deepseek') {
      setError('classicApiProfileInvalidOrigin')
      return
    }
    if (origin) {
      try {
        const url = new URL(origin)
        if (
          !['https:', 'http:'].includes(url.protocol) ||
          url.username ||
          url.password ||
          /[?#]/.test(origin)
        ) {
          throw new Error('invalid origin')
        }
      } catch {
        setError('classicApiProfileInvalidOrigin')
        return
      }
    }
    if (!path.startsWith('/') || /^\/\//.test(path) || /[?#\s]/.test(path)) {
      setError('classicApiProfileInvalidPath')
      return
    }
    if (draft.models.length === 0) {
      setError('classicProviderNoModels')
      return
    }
    const key = normalizeApiKey(draft.key)
    const provider = findPresetByEndpoint(origin, path)?.provider ?? 'custom'
    saveApiProfile({
      id: draft.id,
      name,
      apiProvider: saved && !endpointChanged ? saved.apiProvider : provider,
      apiOrigin: origin,
      apiPath: path,
      apiKey: key || (endpointChanged ? null : undefined),
      model: draft.model,
      models: draft.models,
      availableModels: draft.availableModels,
      modelsAt: draft.modelsAt,
    })
    setDraft(null)
  }

  const editor = draft ? (
    <form className={styles.editor} aria-labelledby={`${id}-form`} onSubmit={save}>
      <h3 id={`${id}-form`}>
        {t(draft.id ? 'classicApiProfileEditTitle' : 'classicApiProfileAddTitle')}
      </h3>
      <div className={styles.fields}>
        <label>
          {t('classicApiProfileName')}
          <input
            maxLength={80}
            value={draft.name}
            onChange={(event) => patch({ name: event.target.value })}
          />
        </label>
        <label>
          {t('classicApiProfilePreset')}
          <select value={draft.presetId} onChange={(event) => choosePreset(event.target.value)}>
            {CATEGORY_ORDER.map((category) => (
              <optgroup key={category} label={t(CATEGORY_LABEL[category])}>
                {PROVIDER_PRESETS.filter((preset) => preset.category === category).map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="custom">{t('classicProviderCustom')}</option>
          </select>
        </label>
        <label>
          {t('settingsApiOrigin')}
          <input
            value={draft.origin}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={draft.presetId === 'deepseek' ? DEFAULT_API_ORIGIN : 'https://'}
            onChange={(event) => patch({ origin: event.target.value, presetId: 'custom' })}
          />
        </label>
        <label>
          {t('settingsApiPath')}
          <input
            value={draft.path}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => patch({ path: event.target.value, presetId: 'custom' })}
          />
        </label>
        <label className={styles.full}>
          API Key
          <input
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            value={draft.key}
            aria-describedby={`${id}-key-hint`}
            placeholder={t(
              saved?.apiKey && !endpointChanged
                ? 'classicApiProfileKeyKeep'
                : 'classicApiProfileKeyOptional'
            )}
            onChange={(event) => patch({ key: event.target.value })}
          />
        </label>
      </div>
      {draftPreset?.keyUrl || draftPreset?.docsUrl ? (
        <p className={styles.links}>
          {draftPreset.keyUrl ? (
            <a href={draftPreset.keyUrl} target="_blank" rel="noopener noreferrer">
              {t('classicProviderGetKey')}
            </a>
          ) : null}
          {draftPreset.docsUrl ? (
            <a href={draftPreset.docsUrl} target="_blank" rel="noopener noreferrer">
              {t('classicProviderDocs')}
            </a>
          ) : null}
        </p>
      ) : null}
      {draftPreset?.models?.length ? (
        <p className={styles.meta}>
          {t('classicProviderRecommended', { models: draftPreset.models.join(' / ') })}
        </p>
      ) : null}
      {draftPreset?.hintKey ? <p className={styles.meta}>{t(draftPreset.hintKey)}</p> : null}
      {draftPreset?.restricted ? <p className={styles.meta}>{t('classicProviderCorsHint')}</p> : null}
      <p id={`${id}-key-hint`} className={styles.meta}>
        {t(endpointChanged && saved?.apiKey ? 'classicApiProfileKeyClearHint' : 'apiKeyInlineHint')}
      </p>
      <div className={styles.models}>
        <div className={styles.modelsHead}>
          <span className={styles.label}>{t('modelListTitle')}</span>
          <Button
            size="s"
            variant="outlined"
            disabled={pulling || !editorKey}
            onClick={() => void pullModels()}
          >
            {pulling ? t('modelPullRunning') : t('modelPull')}
          </Button>
        </div>
        <p className={styles.meta}>{t('modelListHint')}</p>
        {draft.availableModels.length > 0 ? (
          <div className={styles.modelCheckList}>
            {draft.availableModels.map((item) => (
              <label key={item} className={styles.modelCheck}>
                <input
                  type="checkbox"
                  checked={draft.models.includes(item)}
                  onChange={(event) => toggleModel(item, event.target.checked)}
                />
                <span>{item}</span>
              </label>
            ))}
          </div>
        ) : (
          <p className={styles.meta}>{t('modelPullEmpty')}</p>
        )}
        <div className={styles.manualRow}>
          <input
            className={styles.manualInput}
            value={manual}
            placeholder={t('modelManualPlaceholder')}
            onChange={(event) => setManual(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                addManualModel()
              }
            }}
          />
          <Button size="s" variant="outlined" disabled={!manual.trim()} onClick={addManualModel}>
            {t('modelAdd')}
          </Button>
        </div>
        <p className={styles.meta}>
          {t('modelSelected', { count: draft.models.length })}
          {draft.model ? ` · ${t('modelCurrent', { model: draft.model })}` : ''}
        </p>
      </div>
      {error ? (
        <p className={styles.error} role="alert">
          {t(error)}
        </p>
      ) : null}
      <div className={styles.actions}>
        <Button
          size="s"
          variant="outlined"
          disabled={!editorKey || testingId !== null}
          title={!editorKey ? t('classicApiProfileKeyMissing') : undefined}
          onClick={() => {
            if (!draft) {
              return
            }
            void runTest(
              {
                origin: draft.origin,
                path: draft.path,
                apiKey: editorKey,
                model: draft.model || saved?.model,
              },
              'draft'
            )
          }}
        >
          {testingId === 'draft' ? t('apiTesting') : t('apiTest')}
        </Button>
        <Button size="s" type="submit">
          {t('classicApiProfileSave')}
        </Button>
        <Button size="s" variant="outlined" onClick={() => setDraft(null)}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  ) : null

  return (
    <section className={styles.profiles} aria-label={t('classicApiProfileList')}>
      {!draft ? (
        <div className={styles.toolbar}>
          <Button size="s" variant="outlined" onClick={() => setAdding((value) => !value)}>
            {t('classicApiProfileAdd')}
          </Button>
        </div>
      ) : null}
      {!draft && adding ? (
        <div className={styles.directory}>
          <p className={styles.directoryHint}>{t('classicProviderDirectoryHint')}</p>
          <input
            className={styles.search}
            type="search"
            value={presetQuery}
            placeholder={t('classicProviderSearch')}
            aria-label={t('classicProviderSearch')}
            onChange={(event) => setPresetQuery(event.target.value)}
          />
          {CATEGORY_ORDER.map((category) => {
            const presets = visiblePresets.filter((preset) => preset.category === category)
            if (presets.length === 0) {
              return null
            }
            return (
              <div key={category} className={styles.group}>
                <h4 className={styles.groupTitle}>{t(CATEGORY_LABEL[category])}</h4>
                <div className={styles.presetGrid}>
                  {presets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={styles.presetCard}
                      onClick={() => openPreset(preset)}
                    >
                      <span className={styles.presetAvatar} aria-hidden="true">
                        {preset.name.slice(0, 1)}
                      </span>
                      <span className={styles.presetBody}>
                        <span className={styles.presetName}>
                          <b>{preset.name}</b>
                          {preset.restricted ? (
                            <em className={styles.restrictedTag}>
                              {t('classicProviderCorsRestricted')}
                            </em>
                          ) : null}
                        </span>
                        <small>
                          {presetHost(preset)}
                          {preset.path}
                        </small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
          {visiblePresets.length === 0 ? (
            <p className={styles.meta}>{t('classicProviderNoMatch')}</p>
          ) : null}
          <button type="button" className={styles.customEntry} onClick={openCustom}>
            ＋ {t('classicProviderCustom')}
          </button>
        </div>
      ) : null}
      {draft && !draft.id ? editor : null}
      {profiles.map((profile) => {
        const active = profile.id === activeId
        const url = buildEndpoint(profile.apiOrigin, profile.apiPath)
        const preset = findPresetByEndpoint(profile.apiOrigin, profile.apiPath)
        const named = { name: profile.name }
        return (
          <div
            key={profile.id}
            role="group"
            aria-label={profile.name}
            data-testid="provider-card"
            className={styles.card}
            data-active={active ? 'true' : undefined}
          >
            <div className={styles.head}>
              <h3>{profile.name}</h3>
              {active ? (
                <span className={styles.badge}>{t('classicApiProfileCurrent')}</span>
              ) : null}
            </div>
            {url ? <code className={styles.endpoint}>{url}</code> : null}
            <p className={styles.meta}>
              {t(profile.apiKey ? 'classicApiProfileKeyConfigured' : 'classicApiProfileKeyMissing')}
              {profile.model ? (
                <>
                  {' '}
                  · <span>{profile.model}</span>
                </>
              ) : null}
              {!profile.apiKey && preset?.keyUrl ? (
                <>
                  {' · '}
                  <a
                    className={styles.inlineLink}
                    href={preset.keyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('classicProviderGetKey')}
                  </a>
                </>
              ) : null}
            </p>
            {draft?.id === profile.id ? (
              editor
            ) : (
              <div className={`${styles.actions} ${styles.cardActions}`}>
                {!active ? (
                  <Button
                    size="s"
                    aria-label={t('classicApiProfileActivateNamed', named)}
                    disabled={Boolean(draft)}
                    onClick={() => {
                      activateApiProfile(profile.id)
                      setConfirmDelete(null)
                    }}
                  >
                    {t('classicApiProfileActivate')}
                  </Button>
                ) : null}
                <Button
                  size="s"
                  variant="outlined"
                  disabled={!profile.apiKey || testingId !== null || Boolean(draft)}
                  title={!profile.apiKey ? t('classicApiProfileKeyMissing') : undefined}
                  onClick={() =>
                    void runTest(
                      {
                        origin: profile.apiOrigin,
                        path: profile.apiPath,
                        apiKey: profile.apiKey ?? '',
                        model: profile.model,
                      },
                      profile.id
                    )
                  }
                >
                  {testingId === profile.id ? t('apiTesting') : t('apiTest')}
                </Button>
                <Button
                  size="s"
                  variant="outlined"
                  aria-label={t('classicApiProfileEditNamed', named)}
                  disabled={Boolean(draft)}
                  onClick={() => openDraft(profile)}
                >
                  {t('classicApiProfileEdit')}
                </Button>
                <Button
                  size="s"
                  variant="outlined"
                  aria-label={t('classicApiProfileCopyNamed', named)}
                  disabled={Boolean(draft)}
                  onClick={() => openDraft(profile, true)}
                >
                  {t('classicApiProfileCopy')}
                </Button>
                <Button
                  size="s"
                  variant="dangerOutlined"
                  aria-label={t('classicApiProfileDeleteNamed', named)}
                  disabled={active || Boolean(draft)}
                  title={active ? t('classicApiProfileActiveDeleteHint') : undefined}
                  onClick={() => setConfirmDelete(profile.id)}
                >
                  {t('classicApiProfileDelete')}
                </Button>
              </div>
            )}
            {confirmDelete === profile.id ? (
              <div
                className={styles.deleteConfirm}
                role="group"
                aria-label={t('classicApiProfileDeleteConfirm', named)}
              >
                <p>{t('classicApiProfileDeletePrompt', named)}</p>
                <div className={styles.actions}>
                  <Button
                    size="s"
                    variant="danger"
                    aria-label={t('classicApiProfileDeleteConfirm', named)}
                    onClick={() => {
                      removeApiProfile(profile.id)
                      setConfirmDelete(null)
                    }}
                  >
                    {t('classicApiProfileDelete')}
                  </Button>
                  <Button size="s" variant="outlined" onClick={() => setConfirmDelete(null)}>
                    {t('cancel')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        )
      })}
      {onOpenGuide && !draft ? (
        <p className={styles.guideHint}>
          {t('classicProviderGuideHint')}
          <button type="button" className={styles.guideLink} onClick={onOpenGuide}>
            {t('classicProviderGuideLink')}
          </button>
        </p>
      ) : null}
    </section>
  )
}
