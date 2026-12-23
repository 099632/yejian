import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  PROFILE_FIELDS,
  PROFILE_LABELS,
  emptyProfile,
  type CharacterProfile,
  type ProfileField,
} from '../../services/cards.js'
import { extractSettingText } from '../../services/settingDocs.js'
import { extractProfile } from '../../services/profileExtractor.js'
import { useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './ProfileEditor.module.css'

/** 详细档案：AI 或手动整理的 11 个核心栏目 */
export const ProfileEditor = ({
  profile,
  onSave,
  onClose,
}: {
  profile?: CharacterProfile
  onSave: (profile: CharacterProfile | undefined) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const current = profile ?? emptyProfile()
  const fileRef = useRef<HTMLInputElement>(null)
  const [enabled, setEnabled] = useState(current.enabled)
  const [enabledFields, setEnabledFields] = useState<ProfileField[]>(current.enabledFields)
  const [fields, setFields] = useState<Partial<Record<ProfileField, string>>>(current.fields)
  const [busy, setBusy] = useState(false)
  const apiKey = useSettings((state) => state.apiKey)

  const toggleField = (key: ProfileField, on: boolean) =>
    setEnabledFields((list) => (on ? [...new Set([...list, key])] : list.filter((item) => item !== key)))

  const aiImport = async (file: File) => {
    if (!apiKey) {
      showToast(t('profileAiNoKey'))
      return
    }
    setBusy(true)
    try {
      const text = await extractSettingText(file)
      const extracted = await extractProfile(text)
      if (Object.keys(extracted).length === 0) {
        showToast(t('profileAiEmpty'))
        return
      }
      setFields((old) => ({ ...old, ...extracted }))
      setEnabledFields(PROFILE_FIELDS.filter((key) => Boolean(extracted[key] ?? fields[key])))
      setEnabled(true)
      showToast(t('profileAiDone'))
    } catch {
      showToast(t('profileAiFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('profileTitle')}
      closable
      onClose={onClose}
      className={styles.modal}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            size="m"
            onClick={() => onSave(enabled ? { enabled, enabledFields, fields } : undefined)}
          >
            {t('save')}
          </Button>
        </>
      }
    >
      <p className={styles.hint}>{t('profileHint')}</p>
      <div className={styles.aiRow}>
        <Button size="s" variant="outlined" disabled={busy} onClick={() => fileRef.current?.click()}>
          {busy ? t('profileAiBusy') : t('profileAiImport')}
        </Button>
        <span className={styles.aiHint}>{t('profileAiHint')}</span>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.md,.markdown,.docx"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              void aiImport(file)
            }
          }}
        />
      </div>
      <label className={styles.enable}>
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        <span>{t('profileEnable')}</span>
      </label>
      <div className={styles.list}>
        {PROFILE_LABELS.map(([key, label]) => (
          <div key={key} className={styles.field}>
            <label className={styles.fieldHead}>
              <input
                type="checkbox"
                checked={enabledFields.includes(key)}
                onChange={(event) => toggleField(key, event.target.checked)}
              />
              <span>{label}</span>
            </label>
            <textarea
              rows={2}
              value={fields[key] ?? ''}
              onChange={(event) => setFields((old) => ({ ...old, [key]: event.target.value }))}
            />
          </div>
        ))}
      </div>
    </Modal>
  )
}
