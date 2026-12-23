import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Toggle } from '../base/Toggle.js'
import type { WorldCastMember, WorldLocation, WorldModuleId, WorldPack } from '../../core/world/types.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import styles from './WorldDetail.module.css'
import formStyles from './WorldCreateDialog.module.css'

type CastDraft = { name: string; public: string; speech: string }
type LocationDraft = { name: string; description: string }

const DRAFT_KEY = 'yejian:world-create-draft'

const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`

/** 新建世界包：最小可用向导（标题/类型/基调 + 地点 + 角色 + 模组），建完进详情继续补 */
export const WorldCreateDialog = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const t = useTranslate()
  const importPack = useWorldStore((state) => state.importPack)
  const [title, setTitle] = useState('')
  const [genre, setGenre] = useState('')
  const [tone, setTone] = useState('')
  const [description, setDescription] = useState('')
  const [modules, setModules] = useState<Record<WorldModuleId, boolean>>({
    affinity: false,
    schedule: true,
    economy: false,
  })
  const [locations, setLocations] = useState<LocationDraft[]>([{ name: '', description: '' }])
  const [cast, setCast] = useState<CastDraft[]>([{ name: '', public: '', speech: '' }])
  const [error, setError] = useState('')

  const clearDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {
      // 忽略
    }
  }

  useEffect(() => {
    if (!open) {
      return
    }
    try {
      const raw = localStorage.getItem(DRAFT_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, unknown>
        if (typeof saved.title === 'string') {setTitle(saved.title)}
        if (typeof saved.genre === 'string') {setGenre(saved.genre)}
        if (typeof saved.tone === 'string') {setTone(saved.tone)}
        if (typeof saved.description === 'string') {setDescription(saved.description)}
        if (saved.modules && typeof saved.modules === 'object') {
          const modules = saved.modules as Partial<Record<WorldModuleId, boolean>>
          setModules({
            affinity: modules.affinity === true,
            schedule: modules.schedule !== false,
            economy: modules.economy === true,
          })
        }
        if (Array.isArray(saved.locations)) {setLocations(saved.locations as LocationDraft[])}
        if (Array.isArray(saved.cast)) {setCast(saved.cast as CastDraft[])}
      }
    } catch {
      // 草稿坏了就当没有
    }
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ title, genre, tone, description, modules, locations, cast })
      )
    } catch {
      // 忽略
    }
  }, [open, title, genre, tone, description, modules, locations, cast])

  if (!open) {
    return null
  }

  const reset = () => {
    setTitle('')
    setGenre('')
    setTone('')
    setDescription('')
    setModules({ affinity: false, schedule: true, economy: false })
    setLocations([{ name: '', description: '' }])
    setCast([{ name: '', public: '', speech: '' }])
    setError('')
  }

  const submit = async () => {
    if (!title.trim()) {
      setError(t('worldCreateNeedTitle'))
      return
    }
    const locationList: WorldLocation[] = locations
      .filter((item) => item.name.trim())
      .map((item) => ({
        id: uid('loc'),
        name: item.name.trim(),
        ...(item.description.trim() ? { description: item.description.trim() } : {}),
      }))
    if (locationList.length === 0) {
      setError(t('worldCreateNeedLocation'))
      return
    }
    const castList: WorldCastMember[] = cast
      .filter((item) => item.name.trim())
      .map((item) => ({
        id: uid('cast'),
        name: item.name.trim(),
        role: 'resident',
        persona: {
          public: item.public.trim() || t('worldCreateDefaultPersona'),
          speech: item.speech.trim() || t('worldCreateDefaultSpeech'),
        },
        home: locationList[0].id,
      }))
    const pack: WorldPack = {
      schemaVersion: 1,
      id: uid('world'),
      title: title.trim(),
      ...(genre.trim() ? { genre: genre.trim() } : {}),
      ...(tone.trim() ? { tone: tone.trim() } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      rules: { timeUnit: 'slot', modules },
      playerRoles: ['protagonist', 'observer'],
      defaultRole: 'protagonist',
      cast: castList,
      locations: locationList,
      activities: [],
      hooks: [],
    }
    const result = await importPack(pack)
    if (!result.ok) {
      setError(result.errors.join('；') || t('worldImportFailed'))
      return
    }
    clearDraft()
    reset()
    onClose()
  }

  return (
    <Modal
      title={t('worldCreateTitle')}
      closable
      onClose={onClose}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="m" onClick={() => void submit()}>
            {t('worldCreateSubmit')}
          </Button>
        </>
      }
    >
      <div className={formStyles.form}>
        <label className={styles.card}>
          <div className={styles.meta}>{t('worldCreateName')}</div>
          <input
            style={{ width: '100%', padding: '8px 10px', marginTop: 6, borderRadius: 10, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t('worldCreateNamePlaceholder')}
          />
        </label>
        <div style={{ display: 'flex', gap: 8 }}>
          <label className={styles.card} style={{ flex: 1 }}>
            <div className={styles.meta}>{t('worldCreateGenre')}</div>
            <input
              style={{ width: '100%', padding: '6px 10px', marginTop: 6, borderRadius: 10, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
              value={genre}
              onChange={(event) => setGenre(event.target.value)}
              placeholder={t('worldCreateGenrePlaceholder')}
            />
          </label>
          <label className={styles.card} style={{ flex: 1 }}>
            <div className={styles.meta}>{t('worldCreateTone')}</div>
            <input
              style={{ width: '100%', padding: '6px 10px', marginTop: 6, borderRadius: 10, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
              value={tone}
              onChange={(event) => setTone(event.target.value)}
              placeholder={t('worldCreateTonePlaceholder')}
            />
          </label>
        </div>
        <label className={styles.card}>
          <div className={styles.meta}>{t('worldCreateDescription')}</div>
          <textarea
            style={{ width: '100%', minHeight: 60, padding: '8px 10px', marginTop: 6, borderRadius: 10, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('worldCreateDescriptionPlaceholder')}
          />
        </label>
        <div className={styles.card}>
          <div className={styles.meta}>{t('worldCreateModules')}</div>
          <div style={{ display: 'flex', gap: 16, marginTop: 8, flexWrap: 'wrap' }}>
            {(['affinity', 'schedule', 'economy'] as WorldModuleId[]).map((id) => (
              <label key={id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Toggle
                  label={id}
                  checked={modules[id]}
                  onChange={(checked) => setModules({ ...modules, [id]: checked })}
                />
                {t(id === 'affinity' ? 'worldModuleAffinity' : id === 'schedule' ? 'worldModuleSchedule' : 'worldModuleEconomy')}
              </label>
            ))}
          </div>
        </div>
        <div className={styles.card}>
          <div className={styles.cardTitle}>{t('worldCreateLocations')}</div>
          {locations.map((item, index) => (
            <div key={index} style={{ display: 'flex', gap: 6, marginTop: 6 }}>
              <input
                style={{ flex: 1, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
                value={item.name}
                placeholder={t('worldCreateLocationName')}
                onChange={(event) =>
                  setLocations(locations.map((row, i) => (i === index ? { ...row, name: event.target.value } : row)))
                }
              />
              <input
                style={{ flex: 2, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
                value={item.description}
                placeholder={t('worldCreateLocationDesc')}
                onChange={(event) =>
                  setLocations(locations.map((row, i) => (i === index ? { ...row, description: event.target.value } : row)))
                }
              />
              <Button
                size="s"
                variant="outlined"
                onClick={() => setLocations(locations.filter((_, i) => i !== index))}
              >
                ×
              </Button>
            </div>
          ))}
          <Button size="s" variant="outlined" onClick={() => setLocations([...locations, { name: '', description: '' }])}>
            {t('worldCreateAddLocation')}
          </Button>
        </div>
        <div className={styles.card}>
          <div className={styles.cardTitle}>{t('worldCreateCast')}</div>
          {cast.map((item, index) => (
            <div key={index} style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
              <input
                style={{ flex: 1, minWidth: 90, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
                value={item.name}
                placeholder={t('worldCreateCastName')}
                onChange={(event) =>
                  setCast(cast.map((row, i) => (i === index ? { ...row, name: event.target.value } : row)))
                }
              />
              <input
                style={{ flex: 2, minWidth: 120, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
                value={item.public}
                placeholder={t('worldCreateCastPublic')}
                onChange={(event) =>
                  setCast(cast.map((row, i) => (i === index ? { ...row, public: event.target.value } : row)))
                }
              />
              <input
                style={{ flex: 1, minWidth: 90, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
                value={item.speech}
                placeholder={t('worldCreateCastSpeech')}
                onChange={(event) =>
                  setCast(cast.map((row, i) => (i === index ? { ...row, speech: event.target.value } : row)))
                }
              />
              <Button size="s" variant="outlined" onClick={() => setCast(cast.filter((_, i) => i !== index))}>
                ×
              </Button>
            </div>
          ))}
          <Button size="s" variant="outlined" onClick={() => setCast([...cast, { name: '', public: '', speech: '' }])}>
            {t('worldCreateAddCast')}
          </Button>
        </div>
        {error ? <div className={styles.empty} style={{ color: 'var(--dsw-alias-label-error)' }}>{error}</div> : null}
      </div>
    </Modal>
  )
}
