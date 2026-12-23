import clsx from 'clsx'
import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { newPersona, type UserPersona } from '../../services/personas.js'
import { setRoleplay, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconEditOutline16, IconPinOutline16, IconTrashOutline16 } from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { pushTrash } from '../../services/trash.js'
import { ImageCropper } from '../base/ImageCropper.js'
import { usePersonas, setPersonas } from './personasStore.js'
import styles from './PersonaSettings.module.css'

const emptyForm = (persona?: UserPersona) => ({
  name: persona?.name ?? '',
  avatar: persona?.avatar ?? null,
  description: persona?.description ?? '',
  personality: persona?.personality ?? '',
  appearance: persona?.appearance ?? '',
  relationship: persona?.relationship ?? '',
  extra: persona?.extra ?? '',
})

export const PersonaSettings = () => {
  const t = useTranslate()
  const personas = usePersonas((state) => state.personas)
  const activeId = useSettings((state) => state.roleplay.activePersonaId)
  const [editing, setEditing] = useState<UserPersona | null>(null)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const [cropFile, setCropFile] = useState<File | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const start = (persona?: UserPersona) => {
    setEditing(persona ?? newPersona())
    setForm(emptyForm(persona))
    setOpen(true)
  }

  const save = () => {
    const name = form.name.trim()
    if (!name) {
      return
    }
    const persona: UserPersona = {
      ...(editing ?? newPersona()),
      name,
      avatar: form.avatar,
      description: form.description.trim(),
      personality: form.personality.trim(),
      appearance: form.appearance.trim(),
      relationship: form.relationship.trim(),
      extra: form.extra.trim(),
    }
    const exists = personas.some((item) => item.id === persona.id)
    const next = exists
      ? personas.map((item) => (item.id === persona.id ? persona : item))
      : [persona, ...personas]
    setPersonas(next)
    if (!activeId) {
      setRoleplay({ activePersonaId: persona.id })
    }
    setOpen(false)
  }

  const remove = (persona: UserPersona) => {
    pushTrash('persona', persona.name || '未命名人设', persona)
    setPersonas(personas.filter((item) => item.id !== persona.id))
    if (activeId === persona.id) {
      setRoleplay({ activePersonaId: null })
    }
  }

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <div>
          <div className={styles.title}>{t('personaTitle')}</div>
          <p className={styles.hint}>{t('personaHint')}</p>
          <p className={styles.hint}>{t('personaSharedHint')}</p>
        </div>
        <Button size="s" variant="primary" onClick={() => start()}>
          {t('personaNew')}
        </Button>
      </div>
      {personas.length === 0 ? <div className={styles.empty}>{t('personaEmpty')}</div> : null}
      <div className={styles.list}>
        {personas.map((persona) => (
          <div key={persona.id} className={styles.item}>
            {persona.avatar ? (
              <img className={styles.avatar} src={persona.avatar} alt="" />
            ) : (
              <div className={styles.avatar}>{persona.name.slice(0, 1)}</div>
            )}
            <div className={styles.info}>
              <div className={styles.name}>{persona.name}</div>
              <div className={styles.desc}>
                {persona.description || persona.personality || persona.extra}
              </div>
            </div>
            <Button
              size="s"
              variant={activeId === persona.id ? 'primary' : 'outlined'}
              onClick={() => setRoleplay({ activePersonaId: persona.id })}
            >
              {activeId === persona.id ? t('personaActive') : t('personaUse')}
            </Button>
            <button
              type="button"
              className={clsx(styles.iconButton, persona.pinned && styles.iconButtonActive)}
              onClick={() =>
                setPersonas(
                  personas.map((item) =>
                    item.id === persona.id ? { ...item, pinned: !item.pinned } : item
                  )
                )
              }
              aria-label={persona.pinned ? t('personaUnpin') : t('personaPin')}
            >
              <IconPinOutline16 />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => start(persona)}
              aria-label={t('personaEdit')}
            >
              <IconEditOutline16 />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => remove(persona)}
              aria-label={t('personaDelete')}
            >
              <IconTrashOutline16 />
            </button>
          </div>
        ))}
      </div>

      {open && editing ? (
        <Modal
          title={editing.name ? t('personaEdit') : t('personaNew')}
          closable
          onClose={() => setOpen(false)}
          className={styles.modal}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button size="m" disabled={!form.name.trim()} onClick={save}>
                {t('personaSave')}
              </Button>
            </>
          }
        >
          <div className={styles.avatarRow}>
            {form.avatar ? (
              <img className={styles.avatarPreview} src={form.avatar} alt="" />
            ) : (
              <div className={styles.avatarPreview}>{form.name.slice(0, 1) || '我'}</div>
            )}
            <Button size="s" variant="outlined" onClick={() => fileRef.current?.click()}>
              {t('personaAvatar')}
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={async (event) => {
                const file = event.target.files?.[0]
                event.target.value = ''
                if (file) {
                  setCropFile(file)
                }
              }}
            />
            {cropFile ? (
              <ImageCropper
                file={cropFile}
                title={t('cropAvatarTitle')}
                aspect={1}
                outputWidth={320}
                onCancel={() => setCropFile(null)}
                onCrop={(avatar) => {
                  setForm({ ...form, avatar })
                  setCropFile(null)
                }}
              />
            ) : null}
          </div>
          <label className={styles.field}>
            <span>{t('personaNameLabel')}</span>
            <input
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>{t('personaDescription')}</span>
            <textarea
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <details className={styles.advanced}>
            <summary>{t('personaAdvanced')}</summary>
            <label className={styles.field}>
              <span>{t('personaPersonality')}</span>
              <textarea
                rows={2}
                value={form.personality}
                onChange={(event) => setForm({ ...form, personality: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>{t('personaAppearance')}</span>
              <textarea
                rows={2}
                value={form.appearance}
                onChange={(event) => setForm({ ...form, appearance: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>{t('personaRelationship')}</span>
              <textarea
                rows={2}
                value={form.relationship}
                onChange={(event) => setForm({ ...form, relationship: event.target.value })}
              />
            </label>
            <label className={styles.field}>
              <span>{t('personaExtra')}</span>
              <textarea
                rows={3}
                value={form.extra}
                onChange={(event) => setForm({ ...form, extra: event.target.value })}
              />
            </label>
          </details>
        </Modal>
      ) : null}
    </div>
  )
}
