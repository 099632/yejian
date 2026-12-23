import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { cardToJson, cardToJsonV3, emptyCard, type CharacterCard } from '../../services/cards.js'
import { downloadCardJson } from '../../services/templates.js'
import { CardBookEditor } from './CardBookEditor.js'
import { ProfileEditor } from './ProfileEditor.js'
import { Button } from '../base/Button.js'
import { ImageCropper } from '../base/ImageCropper.js'
import { IconDownloadOutline16 } from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import styles from './CardEditor.module.css'

const FIELDS: {
  key: keyof Pick<
    CharacterCard,
    | 'systemPrompt'
    | 'description'
    | 'personality'
    | 'style'
    | 'rules'
    | 'behavior'
    | 'scenario'
    | 'firstMessage'
    | 'exampleDialogue'
    | 'postHistory'
  >
  label: Parameters<ReturnType<typeof useTranslate>>[0]
  hint: Parameters<ReturnType<typeof useTranslate>>[0]
  rows: number
}[] = [
  { key: 'systemPrompt', label: 'cardsFieldSystem', hint: 'cardsFieldSystemHint', rows: 2 },
  {
    key: 'description',
    label: 'cardsFieldDescription',
    hint: 'cardsFieldDescriptionHint',
    rows: 4,
  },
  {
    key: 'personality',
    label: 'cardsFieldPersonality',
    hint: 'cardsFieldPersonalityHint',
    rows: 2,
  },
  { key: 'style', label: 'cardsFieldStyle', hint: 'cardsFieldStyleHint', rows: 2 },
  { key: 'rules', label: 'cardsFieldRules', hint: 'cardsFieldRulesHint', rows: 2 },
  { key: 'behavior', label: 'cardsFieldBehavior', hint: 'cardsFieldBehaviorHint', rows: 2 },
  { key: 'scenario', label: 'cardsFieldScenario', hint: 'cardsFieldScenarioHint', rows: 2 },
  {
    key: 'firstMessage',
    label: 'cardsFieldFirstMessage',
    hint: 'cardsFieldFirstMessageHint',
    rows: 2,
  },
  { key: 'exampleDialogue', label: 'cardsFieldExamples', hint: 'cardsFieldExamplesHint', rows: 4 },
  {
    key: 'postHistory',
    label: 'cardsFieldPostHistory',
    hint: 'cardsFieldPostHistoryHint',
    rows: 2,
  },
]

/** 导出卡：V2 兼容面最广，V3 带昵称 / 群聊开场等新字段 */
const downloadCard = (card: CharacterCard, spec: 'v2' | 'v3') => {
  const json = spec === 'v3' ? cardToJsonV3(card) : cardToJson(card)
  downloadCardJson(card.name, JSON.stringify(json, null, 2))
}

/** 角色卡编辑器：头像 + 10 个字段；保存后由调用方决定激活/落库。 */
export const CardEditor = ({
  card,
  onSave,
  onClose,
}: {
  card: CharacterCard | null
  onSave: (card: CharacterCard) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const [draft, setDraft] = useState<CharacterCard>(() => card ?? emptyCard())
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [bookOpen, setBookOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const patch = (value: Partial<CharacterCard>) => setDraft((current) => ({ ...current, ...value }))
  const save = () => {
    const name = draft.name.trim()
    if (!name) {
      showToast({ key: 'cardsNameRequired', type: 'error' })
      return
    }
    onSave({ ...draft, name })
  }
  return (
    <Modal
      title={t(card ? 'cardsEditorTitleEdit' : 'cardsEditorTitleNew')}
      closable
      className={styles.dialog}
      mainClassName={styles.main}
      onClose={onClose}
      footer={
        <div className={styles.footer}>
          <Menu
            options={[
              {
                key: 'v2',
                label: t('cardsExportV2'),
                icon: <IconDownloadOutline16 />,
                onSelect: () => downloadCard(draft, 'v2'),
              },
              {
                key: 'v3',
                label: t('cardsExportV3'),
                icon: <IconDownloadOutline16 />,
                onSelect: () => downloadCard(draft, 'v3'),
              },
            ]}
          >
            {({ toggle }) => (
              <Button variant="outlined" size="m" onClick={toggle}>
                {t('cardsExport')}
              </Button>
            )}
          </Menu>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="m" onClick={save}>
            {t('cardsSave')}
          </Button>
        </div>
      }
    >
      <div className={styles.avatarRow}>
        {draft.avatar ? (
          <img className={styles.avatar} src={draft.avatar} alt="" />
        ) : (
          <div className={styles.avatarPlaceholder}>{draft.name.trim().slice(0, 1) || '?'}</div>
        )}
        <div className={styles.avatarActions}>
          <Button variant="outlined" size="s" onClick={() => fileRef.current?.click()}>
            {t('cardsAvatarPick')}
          </Button>
          {draft.avatar ? (
            <Button variant="outlined" size="s" onClick={() => patch({ avatar: null })}>
              {t('cardsAvatarRemove')}
            </Button>
          ) : null}
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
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
              patch({ avatar })
              setCropFile(null)
            }}
          />
        ) : null}
      </div>
      <label className={styles.field}>
        <span className={styles.label}>
          {t('cardsFieldName')}
          <i className={styles.required}>*</i>
        </span>
        <input
          className={styles.input}
          value={draft.name}
          autoFocus
          placeholder={t('cardsFieldNamePlaceholder')}
          onChange={(event) => patch({ name: event.target.value })}
        />
      </label>
      {FIELDS.map((field) => (
        <label key={field.key} className={styles.field}>
          <span className={styles.label}>{t(field.label)}</span>
          <textarea
            className={styles.textarea}
            rows={field.rows}
            value={draft[field.key]}
            onChange={(event) => patch({ [field.key]: event.target.value })}
          />
        </label>
      ))}
      <div className={styles.bookRow}>
        <div>
          <div className={styles.label}>{t('cardBookTitle')}</div>
          <div className={styles.bookHint}>
            {t('cardBookSummary', { count: draft.characterBook.length })}
          </div>
        </div>
        <Button size="s" variant="outlined" onClick={() => setBookOpen(true)}>
          {t('cardBookManage')}
        </Button>
      </div>
      <div className={styles.bookRow}>
        <div>
          <div className={styles.label}>{t('profileTitle')}</div>
          <div className={styles.bookHint}>
            {draft.profile?.enabled
              ? t('profileSummary', { count: draft.profile.enabledFields.length })
              : t('profileHint')}
          </div>
        </div>
        <Button size="s" variant="outlined" onClick={() => setProfileOpen(true)}>
          {t('profileManage')}
        </Button>
      </div>
      {bookOpen ? (
        <CardBookEditor
          entries={draft.characterBook}
          characterName={draft.name}
          onSave={(characterBook) => {
            patch({ characterBook })
            setBookOpen(false)
          }}
          onClose={() => setBookOpen(false)}
        />
      ) : null}
      {profileOpen ? (
        <ProfileEditor
          profile={draft.profile}
          onSave={(profile) => {
            patch({ profile })
            setProfileOpen(false)
          }}
          onClose={() => setProfileOpen(false)}
        />
      ) : null}
    </Modal>
  )
}
