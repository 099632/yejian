import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { CardLoreEntry } from '../../services/cards.js'
import { extractSettingText, splitSettingText } from '../../services/settingDocs.js'
import {
  parseWorldbook,
  parseWorldbookMarkdown,
  toAppFields,
} from '../../services/worldbookFormat.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { pushTrash } from '../../services/trash.js'
import styles from './CardBookEditor.module.css'

const toEntry = (
  chunk: { title: string; content: string; keys: string[] },
  index: number
): CardLoreEntry => ({
  name: chunk.title || `设定 ${index + 1}`,
  keys: chunk.keys,
  secondaryKeys: [],
  content: chunk.content,
  enabled: true,
  constant: false,
  order: index + 1,
  priority: 50,
})

/** 角色设定书：只属于当前角色，不混进全局世界书 */
export const CardBookEditor = ({
  entries,
  characterName,
  cardId,
  onSave,
  onClose,
}: {
  entries: CardLoreEntry[]
  characterName: string
  /** 所属角色卡 id，删除条目时写入垃圾桶，便于恢复 */
  cardId?: string
  onSave: (entries: CardLoreEntry[]) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState(entries)
  const [importing, setImporting] = useState(false)
  const update = (index: number, patch: Partial<CardLoreEntry>) =>
    setItems((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  const importFile = async (file: File) => {
    setImporting(true)
    try {
      // 酒馆世界书 JSON / 角色卡 character_book 也能直接放进角色设定书
      if (file.name.toLowerCase().endsWith('.json')) {
        const parsed = parseWorldbook(JSON.parse((await file.text()).replace(/^\uFEFF/, '')))
        if (!parsed) {
          showToast(t('settingDocEmpty'))
          return
        }
        setItems((current) => [
          ...current,
          ...parsed.entries.map((entry) => ({
            name: entry.name,
            keys: entry.keys,
            secondaryKeys: entry.secondaryKeys,
            content: entry.content,
            enabled: entry.enabled,
            constant: entry.constant,
            order: entry.order,
            priority: entry.priority,
            ...toAppFields(entry),
          })),
        ])
        showToast(t('settingDocImported', { count: parsed.entries.length }))
        return
      }
      const text = await extractSettingText(file)
      const parsed = parseWorldbookMarkdown(text, characterName || '角色设定')
      if (parsed) {
        setItems((current) => [
          ...current,
          ...parsed.entries.map((entry) => ({
            name: entry.name,
            keys: entry.keys,
            secondaryKeys: entry.secondaryKeys,
            content: entry.content,
            enabled: entry.enabled,
            constant: entry.constant,
            order: entry.order,
            priority: entry.priority,
          })),
        ])
        showToast(t('settingDocImported', { count: parsed.entries.length }))
        return
      }
      const chunks = splitSettingText(text, characterName || '角色设定')
      if (chunks.length === 0) {
        showToast(t('settingDocEmpty'))
        return
      }
      setItems((current) => [
        ...current,
        ...chunks.map((chunk, i) => toEntry(chunk, current.length + i)),
      ])
      showToast(t('settingDocImported', { count: chunks.length }))
    } catch {
      showToast(t('settingDocFailed'))
    } finally {
      setImporting(false)
    }
  }
  return (
    <Modal
      title={t('cardBookTitle')}
      closable
      onClose={onClose}
      className={styles.modal}
      footer={
        <>
          <Button variant="outlined" size="m" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button size="m" onClick={() => onSave(items)}>
            {t('save')}
          </Button>
        </>
      }
    >
      <p className={styles.hint}>{t('cardBookHint')}</p>
      <div className={styles.actions}>
        <Button
          size="s"
          variant="outlined"
          disabled={importing}
          onClick={() => fileRef.current?.click()}
        >
          {importing ? t('settingDocImporting') : t('settingDocImport')}
        </Button>
        <span className={styles.count}>{t('cardBookCount', { count: items.length })}</span>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.md,.markdown,.docx,.json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              void importFile(file)
            }
          }}
        />
      </div>
      <div className={styles.list}>
        {items.map((item, index) => (
          <div key={`${item.name}-${index}`} className={styles.item}>
            <div className={styles.itemTop}>
              <input
                type="checkbox"
                checked={item.enabled}
                aria-label={t('cardBookEnabled')}
                onChange={(event) => update(index, { enabled: event.target.checked })}
              />
              <input
                className={styles.name}
                value={item.name}
                aria-label={t('cardBookEntryName')}
                onChange={(event) => update(index, { name: event.target.value })}
              />
              <button
                type="button"
                className={styles.remove}
                onClick={() => {
                  if (cardId) {
                    pushTrash('cardBookEntry', item.name || '未命名条目', { cardId, entry: item })
                  }
                  setItems((current) => current.filter((_, i) => i !== index))
                }}
              >
                {t('delete')}
              </button>
            </div>
            <input
              className={styles.keys}
              value={item.keys.join('，')}
              placeholder={t('cardBookKeysPlaceholder')}
              aria-label={t('cardBookKeys')}
              onChange={(event) =>
                update(index, {
                  keys: event.target.value
                    .split(/[,，、\n]/)
                    .map((key) => key.trim())
                    .filter(Boolean),
                })
              }
            />
            <details className={styles.content}>
              <summary>{t('cardBookContent')}</summary>
              <textarea
                rows={4}
                value={item.content}
                onChange={(event) => update(index, { content: event.target.value })}
              />
            </details>
          </div>
        ))}
        {items.length === 0 ? <div className={styles.empty}>{t('cardBookEmpty')}</div> : null}
      </div>
    </Modal>
  )
}
