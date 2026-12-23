import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { validateWorldPack } from '../../core/world/pack.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import type {
  TimeSlot,
  WorldCastMember,
  WorldLocation,
  WorldLoreEntry,
  WorldModuleId,
  WorldPack,
} from '../../core/world/types.js'
import styles from './WorldPackEditor.module.css'

type Tab = 'basic' | 'cast' | 'locations' | 'lore' | 'json'

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`

const clone = (pack: WorldPack): WorldPack => JSON.parse(JSON.stringify(pack)) as WorldPack

const SLOTS: TimeSlot[] = ['morning', 'afternoon', 'evening', 'night']

/** 世界包编辑器：人物/地点/设定/基础信息，最后留一个 JSON 兜底（钩子、活动等复杂字段直接改 JSON） */
export const WorldPackEditor = ({
  pack,
  open,
  onClose,
}: {
  pack: WorldPack
  open: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const updatePack = useWorldStore((state) => state.updatePack)
  const [tab, setTab] = useState<Tab>('basic')
  const [draft, setDraft] = useState<WorldPack>(() => clone(pack))
  const [jsonText, setJsonText] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setDraft(clone(pack))
      setTab('basic')
      setError('')
      setJsonText('')
    }
  }, [open, pack])

  if (!open) {
    return null
  }

  const slotLabel = (slot: TimeSlot) =>
    slot === 'morning'
      ? t('worldSlotMorning')
      : slot === 'afternoon'
        ? t('worldSlotAfternoon')
        : slot === 'evening'
          ? t('worldSlotEvening')
          : t('worldSlotNight')

  const updateCast = (id: string, patch: Partial<WorldCastMember>) => {
    setDraft((current) => ({
      ...current,
      cast: current.cast.map((member) => (member.id === id ? { ...member, ...patch } : member)),
    }))
  }

  const updateLocation = (id: string, patch: Partial<WorldLocation>) => {
    setDraft((current) => ({
      ...current,
      locations: current.locations.map((location) =>
        location.id === id ? { ...location, ...patch } : location
      ),
    }))
  }

  const removeLocation = (id: string) => {
    setDraft((current) => {
      const locations = current.locations.filter((location) => location.id !== id)
      if (locations.length === 0) {
        return current
      }
      const fallback = locations[0].id
      return {
        ...current,
        locations,
        cast: current.cast.map((member) => ({
          ...member,
          ...(member.home === id ? { home: fallback } : {}),
          ...(member.schedule
            ? {
                schedule: member.schedule.map((entry) =>
                  entry.locationId === id ? { ...entry, locationId: fallback } : entry
                ),
              }
            : {}),
        })),
      }
    })
  }

  const updateLore = (id: string, patch: Partial<WorldLoreEntry>) => {
    setDraft((current) => ({
      ...current,
      lore: (current.lore ?? []).map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)),
    }))
  }

  const save = async () => {
    setError('')
    let next = draft
    if (tab === 'json') {
      try {
        next = JSON.parse(jsonText) as WorldPack
      } catch {
        setError(t('worldEditJsonInvalid'))
        return
      }
    }
    const result = validateWorldPack(next)
    if (!result.ok || !result.pack) {
      setError(result.errors.join('；') || t('worldEditInvalid'))
      return
    }
    setSaving(true)
    try {
      await updatePack(pack.id, result.pack)
      showToast({ key: 'worldEditSaved' })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'basic', label: t('worldEditBasic') },
    { id: 'cast', label: t('worldTabCast') },
    { id: 'locations', label: t('worldTabLocations') },
    { id: 'lore', label: t('worldTabLore') },
    { id: 'json', label: t('worldEditJson') },
  ]

  return (
    <Modal
      title={t('worldEditTitle')}
      closable
      onClose={onClose}
      className={styles.modal}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="m" disabled={saving} onClick={() => void save()}>
            {t('worldEditSave')}
          </Button>
        </>
      }
    >
      <div className={styles.tabs}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === tab ? styles.tabActive : styles.tab}
            onClick={() => {
              if (item.id === 'json' && !jsonText) {
                setJsonText(JSON.stringify(draft, null, 2))
              }
              setTab(item.id)
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      {error ? <div className={styles.error}>{error}</div> : null}

      {tab === 'basic' ? (
        <div className={styles.form}>
          <label className={styles.field}>
            <span>{t('worldCreateName')}</span>
            <input
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
            />
          </label>
          <div className={styles.row}>
            <label className={styles.field}>
              <span>{t('worldCreateGenre')}</span>
              <input
                value={draft.genre ?? ''}
                onChange={(event) => setDraft({ ...draft, genre: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>{t('worldCreateTone')}</span>
              <input
                value={draft.tone ?? ''}
                onChange={(event) => setDraft({ ...draft, tone: event.target.value })}
              />
            </label>
          </div>
          <label className={styles.field}>
            <span>{t('worldEditDescription')}</span>
            <textarea
              value={draft.description ?? ''}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>{t('worldEditBackground')}</span>
            <textarea
              className={styles.tall}
              value={draft.background ?? ''}
              onChange={(event) => setDraft({ ...draft, background: event.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>{t('worldEditOpening')}</span>
            <textarea
              value={draft.rules.opening ?? ''}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  rules: { ...draft.rules, opening: event.target.value },
                })
              }
            />
          </label>
          <label className={styles.field}>
            <span>{t('worldEditTaboos')}</span>
            <textarea
              value={(draft.rules.taboos ?? []).join('\n')}
              onChange={(event) =>
                setDraft({
                  ...draft,
                  rules: {
                    ...draft.rules,
                    taboos: event.target.value
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean),
                  },
                })
              }
            />
          </label>
          <div className={styles.field}>
            <span>{t('worldCreateModules')}</span>
            <div className={styles.modules}>
              {(['affinity', 'schedule', 'economy'] as WorldModuleId[]).map((id) => (
                <label key={id} className={styles.checkbox}>
                  <input
                    type="checkbox"
                    checked={draft.rules.modules[id]}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        rules: {
                          ...draft.rules,
                          modules: { ...draft.rules.modules, [id]: event.target.checked },
                        },
                      })
                    }
                  />
                  {t(
                    id === 'affinity'
                      ? 'worldModuleAffinity'
                      : id === 'schedule'
                        ? 'worldModuleSchedule'
                        : 'worldModuleEconomy'
                  )}
                </label>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'cast' ? (
        <div className={styles.form}>
          {draft.cast.map((member) => (
            <div key={member.id} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemTitle}>{member.name || t('worldCreateCastName')}</span>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() =>
                    setDraft({ ...draft, cast: draft.cast.filter((item) => item.id !== member.id) })
                  }
                >
                  {t('worldEditDelete')}
                </Button>
              </div>
              <div className={styles.row}>
                <label className={styles.field}>
                  <span>{t('worldCreateCastName')}</span>
                  <input
                    value={member.name}
                    onChange={(event) => updateCast(member.id, { name: event.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  <span>{t('worldEditRole')}</span>
                  <select
                    value={member.role}
                    onChange={(event) =>
                      updateCast(member.id, { role: event.target.value as WorldCastMember['role'] })
                    }
                  >
                    <option value="companion">{t('worldRoleCompanion')}</option>
                    <option value="resident">{t('worldRoleResident')}</option>
                    <option value="npc">{t('worldRoleNpc')}</option>
                    <option value="antagonist">{t('worldRoleAntagonist')}</option>
                  </select>
                </label>
                <label className={styles.field}>
                  <span>{t('worldEditHome')}</span>
                  <select
                    value={member.home ?? draft.locations[0]?.id ?? ''}
                    onChange={(event) => updateCast(member.id, { home: event.target.value })}
                  >
                    {draft.locations.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className={styles.field}>
                <span>{t('worldCreateCastPublic')}</span>
                <textarea
                  value={member.persona.public}
                  onChange={(event) =>
                    updateCast(member.id, {
                      persona: { ...member.persona, public: event.target.value },
                    })
                  }
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldCreateCastSpeech')}</span>
                <input
                  value={member.persona.speech}
                  onChange={(event) =>
                    updateCast(member.id, {
                      persona: { ...member.persona, speech: event.target.value },
                    })
                  }
                />
              </label>
              <div className={styles.field}>
                <span>{t('worldEditSchedule')}</span>
                {(member.schedule ?? []).map((entry, index) => (
                  <div key={index} className={styles.row}>
                    <select
                      value={entry.at}
                      onChange={(event) =>
                        updateCast(member.id, {
                          schedule: member.schedule?.map((row, rowIndex) =>
                            rowIndex === index
                              ? { ...row, at: event.target.value as TimeSlot }
                              : row
                          ),
                        })
                      }
                    >
                      {SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slotLabel(slot)}
                        </option>
                      ))}
                    </select>
                    <select
                      value={entry.locationId}
                      onChange={(event) =>
                        updateCast(member.id, {
                          schedule: member.schedule?.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, locationId: event.target.value } : row
                          ),
                        })
                      }
                    >
                      {draft.locations.map((location) => (
                        <option key={location.id} value={location.id}>
                          {location.name}
                        </option>
                      ))}
                    </select>
                    <input
                      value={entry.activity ?? ''}
                      placeholder={t('worldEditActivity')}
                      onChange={(event) =>
                        updateCast(member.id, {
                          schedule: member.schedule?.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, activity: event.target.value } : row
                          ),
                        })
                      }
                    />
                    <Button
                      size="s"
                      variant="outlined"
                      onClick={() =>
                        updateCast(member.id, {
                          schedule: member.schedule?.filter((_, rowIndex) => rowIndex !== index),
                        })
                      }
                    >
                      ×
                    </Button>
                  </div>
                ))}
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() =>
                    updateCast(member.id, {
                      schedule: [
                        ...(member.schedule ?? []),
                        {
                          at: 'morning',
                          locationId: member.home ?? draft.locations[0]?.id ?? '',
                          activity: '',
                        },
                      ],
                    })
                  }
                >
                  {t('worldEditAddSchedule')}
                </Button>
              </div>
            </div>
          ))}
          <Button
            size="s"
            variant="outlined"
            onClick={() =>
              setDraft({
                ...draft,
                cast: [
                  ...draft.cast,
                  {
                    id: uid('cast'),
                    name: t('worldCreateCastName'),
                    role: 'npc',
                    persona: { public: '', speech: '' },
                    home: draft.locations[0]?.id,
                  },
                ],
              })
            }
          >
            {t('worldEditAddCast')}
          </Button>
        </div>
      ) : null}

      {tab === 'locations' ? (
        <div className={styles.form}>
          {draft.locations.map((location) => (
            <div key={location.id} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemTitle}>
                  {location.name || t('worldCreateLocationName')}
                </span>
                <Button size="s" variant="outlined" onClick={() => removeLocation(location.id)}>
                  {t('worldEditDelete')}
                </Button>
              </div>
              <div className={styles.row}>
                <label className={styles.field}>
                  <span>{t('worldCreateLocationName')}</span>
                  <input
                    value={location.name}
                    onChange={(event) => updateLocation(location.id, { name: event.target.value })}
                  />
                </label>
              </div>
              <label className={styles.field}>
                <span>{t('worldCreateLocationDesc')}</span>
                <textarea
                  value={location.description ?? ''}
                  onChange={(event) =>
                    updateLocation(location.id, { description: event.target.value })
                  }
                />
              </label>
            </div>
          ))}
          <Button
            size="s"
            variant="outlined"
            onClick={() =>
              setDraft({
                ...draft,
                locations: [
                  ...draft.locations,
                  { id: uid('loc'), name: t('worldCreateLocationName'), description: '' },
                ],
              })
            }
          >
            {t('worldEditAddLocation')}
          </Button>
        </div>
      ) : null}

      {tab === 'lore' ? (
        <div className={styles.form}>
          {(draft.lore ?? []).map((entry) => (
            <div key={entry.id} className={styles.item}>
              <div className={styles.itemHead}>
                <span className={styles.itemTitle}>{entry.title || t('worldTabLore')}</span>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      lore: (draft.lore ?? []).filter((item) => item.id !== entry.id),
                    })
                  }
                >
                  {t('worldEditDelete')}
                </Button>
              </div>
              <div className={styles.row}>
                <label className={styles.field}>
                  <span>{t('worldEditName')}</span>
                  <input
                    value={entry.title}
                    onChange={(event) => updateLore(entry.id, { title: event.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  <span>{t('worldEditTags')}</span>
                  <input
                    value={(entry.tags ?? []).join(', ')}
                    onChange={(event) =>
                      updateLore(entry.id, {
                        tags: event.target.value
                          .split(/[,，、]/)
                          .map((tag) => tag.trim())
                          .filter(Boolean),
                      })
                    }
                  />
                </label>
              </div>
              <label className={styles.field}>
                <span>{t('worldEditContent')}</span>
                <textarea
                  className={styles.tall}
                  value={entry.content}
                  onChange={(event) => updateLore(entry.id, { content: event.target.value })}
                />
              </label>
            </div>
          ))}
          <Button
            size="s"
            variant="outlined"
            onClick={() =>
              setDraft({
                ...draft,
                lore: [
                  ...(draft.lore ?? []),
                  {
                    id: uid('lore'),
                    title: t('worldTabLore'),
                    content: '',
                    tags: [],
                  },
                ],
              })
            }
          >
            {t('worldEditAddLore')}
          </Button>
        </div>
      ) : null}

      {tab === 'json' ? (
        <div className={styles.form}>
          <p className={styles.hint}>{t('worldEditJsonHint')}</p>
          <textarea
            className={styles.json}
            value={jsonText || JSON.stringify(draft, null, 2)}
            onChange={(event) => setJsonText(event.target.value)}
            spellCheck={false}
          />
        </div>
      ) : null}
    </Modal>
  )
}
