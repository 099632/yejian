import { useRef, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import type { LoreEntry } from '../../core/world/types.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { extractSettingText, splitSettingText } from '../../services/settingDocs.js'
import { showToast } from '../base/toastState.js'
import styles from './Write.module.css'

const CATEGORIES = [
  { id: 'character', label: 'writeCatCharacter' },
  { id: 'world', label: 'writeCatWorld' },
  { id: 'relation', label: 'writeCatRelation' },
  { id: 'timeline', label: 'writeCatTimeline' },
  { id: 'style', label: 'writeCatStyle' },
  { id: 'outline', label: 'writeCatOutline' },
] as const

type CategoryId = (typeof CATEGORIES)[number]['id']

/** 写作设定：人物/世界观/关系/时间线/风格/大纲 分类卡片，可增删改 */
export const WriteSettingsPanel = ({ open, onClose }: { open: boolean; onClose: () => void }) => {
  const t = useTranslate()
  const project = useWriteStore((state) => state.activeProject)
  const updateProject = useWriteStore((state) => state.updateProject)
  const [tab, setTab] = useState<CategoryId>('character')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const importRef = useRef<HTMLInputElement>(null)

  if (!open || !project) {
    return null
  }
  const entries = project.entries ?? []
  const visible = entries.filter((entry) => entry.category === tab)

  const persist = (next: LoreEntry[]) => void updateProject({ entries: next })

  const reset = () => {
    setTitle('')
    setContent('')
    setEditingId(null)
  }

  const save = () => {
    if (!title.trim()) {
      return
    }
    const now = Date.now()
    if (editingId) {
      persist(
        entries.map((entry) =>
          entry.id === editingId
            ? { ...entry, title: title.trim(), content, category: tab, updatedAt: now }
            : entry
        )
      )
    } else {
      persist([
        ...entries,
        {
          id: `entry-${now.toString(36)}`,
          kind: 'longform',
          title: title.trim(),
          content,
          category: tab,
          tags: [],
          enabled: true,
          order: entries.length,
          updatedAt: now,
        },
      ])
    }
    reset()
  }

  return (
    <Modal
      title={t('writeSettingsPanel')}
      closable
      onClose={onClose}
      footer={
        <Button size="m" onClick={onClose}>
          {t('composerDone')}
        </Button>
      }
    >
      <div className={styles.card} style={{ marginBottom: 10 }}>
        <div className={styles.cardTitle}>{t('writeProjectInfo')}</div>
        <div className={styles.row} style={{ display: 'flex', gap: 6, marginTop: 6 }}>
          <input
            style={{ flex: 1, minWidth: 80, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
            defaultValue={project.genre ?? ''}
            placeholder={t('writeGenre')}
            onBlur={(event) => void updateProject({ genre: event.target.value })}
          />
          <input
            style={{ flex: 1, minWidth: 80, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
            defaultValue={project.tone ?? ''}
            placeholder={t('writeTone')}
            onBlur={(event) => void updateProject({ tone: event.target.value })}
          />
        </div>
        <div className={styles.cardTitle} style={{ marginTop: 8 }}>{t('writePremise')}</div>
        <textarea
          style={{ width: '100%', marginTop: 6, minHeight: 44, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
          defaultValue={project.premise}
          placeholder={t('writePremisePlaceholder')}
          onBlur={(event) => void updateProject({ premise: event.target.value })}
        />
        <div className={styles.cardTitle} style={{ marginTop: 8 }}>{t('writeNotes')}</div>
        <textarea
          style={{ width: '100%', marginTop: 6, minHeight: 60, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
          defaultValue={project.notes}
          placeholder={t('writeNotesPlaceholder')}
          onBlur={(event) => void updateProject({ notes: event.target.value })}
        />
      </div>
      <div className={styles.actions} style={{ marginBottom: 10, marginTop: 0 }}>
        <Button size="s" variant="outlined" onClick={() => importRef.current?.click()}>
          {t('writeImportSettings')}
        </Button>
        <input
          ref={importRef}
          type="file"
          accept=".txt,.md,.markdown,.docx"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file) {
              return
            }
            void (async () => {
              try {
                const text = await extractSettingText(file)
                const chunks = splitSettingText(text, t('writeSettingsPanel')).slice(0, 200)
                if (chunks.length === 0) {
                  showToast({ key: 'writeImportFailed', type: 'error' })
                  return
                }
                const now = Date.now()
                const imported: LoreEntry[] = chunks.map((chunk, index) => ({
                  id: `entry-${now.toString(36)}-${index}`,
                  kind: 'longform',
                  title: chunk.title,
                  content: chunk.content,
                  category: tab,
                  tags: chunk.keys.slice(0, 4),
                  enabled: true,
                  order: entries.length + index,
                  updatedAt: now,
                }))
                persist([...entries, ...imported])
                showToast({ key: 'writeImportOk', params: { count: imported.length } })
              } catch {
                showToast({ key: 'writeImportFailed', type: 'error' })
              }
            })()
          }}
        />
        {CATEGORIES.map((category) => (
          <button
            key={category.id}
            type="button"
            className={clsx(styles.chapter, '')}
            style={{
              width: 'auto',
              borderRadius: 999,
              padding: '4px 10px',
              ...(tab === category.id
                ? { borderColor: 'var(--dsw-alias-brand-primary)', color: 'var(--dsw-alias-brand-text)' }
                : {}),
            }}
            onClick={() => {
              setTab(category.id)
              reset()
            }}
          >
            {t(category.label)}
          </button>
        ))}
      </div>

      {visible.length === 0 ? <div className={styles.empty}>{t('writeEntryEmpty')}</div> : null}
      {visible.map((entry) => (
        <div key={entry.id} className={styles.card} style={{ marginBottom: 8 }}>
          <div className={styles.cardTitle}>{entry.title}</div>
          {entry.content ? <p style={{ margin: '6px 0 0', fontSize: 13, whiteSpace: 'pre-wrap' }}>{entry.content}</p> : null}
          <div className={styles.actions}>
            <Button
              size="s"
              variant="outlined"
              onClick={() => {
                setEditingId(entry.id)
                setTitle(entry.title)
                setContent(entry.content)
              }}
            >
              {t('writeEntryEdit')}
            </Button>
            <Button
              size="s"
              variant="outlined"
              onClick={() => persist(entries.filter((item) => item.id !== entry.id))}
            >
              {t('writeDelete')}
            </Button>
          </div>
        </div>
      ))}

      <div className={styles.card} style={{ marginTop: 10 }}>
        <input
          style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
          value={title}
          placeholder={t('writeEntryTitle')}
          onChange={(event) => setTitle(event.target.value)}
        />
        <textarea
          style={{ width: '100%', marginTop: 6, minHeight: 72, padding: '6px 8px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit', font: 'inherit' }}
          value={content}
          placeholder={t('writeEntryContent')}
          onChange={(event) => setContent(event.target.value)}
        />
        <div className={styles.actions}>
          <Button size="s" onClick={save}>
            {editingId ? t('writeEntrySave') : t('writeEntryAdd')}
          </Button>
          {editingId ? (
            <Button size="s" variant="outlined" onClick={reset}>
              {t('cancel')}
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  )
}
