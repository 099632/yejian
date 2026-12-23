import clsx from 'clsx'
import { useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  newWorldbookBookId,
  newWorldbookEntry,
  parseWorldbookKeys,
  type WorldbookEntry,
} from '../../services/worldbook.js'
import { Button } from '../base/Button.js'
import {
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconPinOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { Menu } from '../base/Menu.js'
import { Modal } from '../base/Modal.js'
import { pushTrash } from '../../services/trash.js'
import { useWorldbook, setWorldbook, setWorldbookBookAvatar } from './worldbookStore.js'
import { setWorldbookChip, useSettings } from '../../services/settings.js'
import { extractSettingText, splitSettingText } from '../../services/settingDocs.js'
import {
  fromAppEntry,
  parseWorldbook,
  parseWorldbookMarkdown,
  toAppFields,
  worldbookToJson,
  worldbookToMarkdown,
  type WorldBook,
  type WorldWrite,
} from '../../services/worldbookFormat.js'
import { downloadWorldbook, downloadWorldbookTemplateDocx } from '../../services/templates.js'
import { showToast } from '../base/toastState.js'
import { ImageCropper } from '../base/ImageCropper.js'
import styles from './WorldbookSettings.module.css'

const emptyForm = (entry?: WorldbookEntry) => ({
  name: entry?.name ?? '',
  keys: entry?.keys.join('，') ?? '',
  secondaryKeys: entry?.secondaryKeys.join('，') ?? '',
  content: entry?.content ?? '',
  constant: entry?.constant ?? false,
  wholeWord: entry?.wholeWord ?? false,
  caseSensitive: entry?.caseSensitive ?? false,
  order: String(entry?.order ?? 100),
  priority: String(entry?.priority ?? 50),
  probability: String(entry?.probability ?? 100),
  group: entry?.group ?? '',
  groupWeight: String(entry?.groupWeight ?? 50),
  sticky: String(entry?.sticky ?? 0),
  cooldown: String(entry?.cooldown ?? 0),
})

/** 世界书：关键词命中的条目才会进入 system prompt，不是整本常驻上下文。 */
export const WorldbookSettings = () => {
  const t = useTranslate()
  const entries = useWorldbook((state) => state.entries)
  const showChip = useSettings((state) => state.worldbookChip)
  const [editing, setEditing] = useState<WorldbookEntry | null>(null)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState(emptyForm())
  const importRef = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  // 整本世界书的头像：先记下要改哪本，选图后进裁剪器，确认后写到这本书的所有条目上
  const avatarRef = useRef<HTMLInputElement>(null)
  const [avatarBookId, setAvatarBookId] = useState<string | null>(null)
  const [avatarFile, setAvatarFile] = useState<File | null>(null)

  const start = (entry?: WorldbookEntry) => {
    setEditing(entry ?? newWorldbookEntry())
    setForm(emptyForm(entry))
    setOpen(true)
  }

  const importDoc = async (file: File) => {
    setImporting(true)
    try {
      const bookId = newWorldbookBookId()
      const fallbackName = file.name.replace(/\.[^.]+$/, '').trim() || t('worldbookTitle')
      const lower = file.name.toLowerCase()
      let book: WorldBook | null = null
      if (lower.endsWith('.json')) {
        // 酒馆独立世界书 / 角色卡 character_book / 条目数组都认
        book = parseWorldbook(JSON.parse((await file.text()).replace(/^\uFEFF/, '')), fallbackName)
      } else {
        const text = await extractSettingText(file)
        // 优先按「## 条目 + 关键词：」的夜笺 Markdown 格式解析，没有结构再退回按标题拆分
        book = parseWorldbookMarkdown(text, fallbackName)
        if (!book) {
          const chunks = splitSettingText(text, fallbackName)
          book =
            chunks.length > 0
              ? {
                  name: fallbackName,
                  description: '',
                  entries: chunks.map((chunk) => ({
                    name: chunk.title,
                    keys: chunk.keys,
                    secondaryKeys: [],
                    content: chunk.content,
                    enabled: true,
                    constant: false,
                    order: 100,
                    priority: 50,
                  })),
                }
              : null
        }
      }
      if (!book || book.entries.length === 0) {
        showToast(t('settingDocFailed'))
        return
      }
      const bookName = book.name || fallbackName
      const added = book.entries.map((entry) => ({
        ...newWorldbookEntry(),
        bookId,
        bookName,
        name: entry.name,
        keys: entry.keys.length > 0 ? entry.keys : [entry.name],
        secondaryKeys: entry.secondaryKeys,
        content: entry.content,
        enabled: entry.enabled,
        constant: entry.constant,
        order: entry.order,
        priority: entry.priority,
        ...toAppFields(entry),
      }))
      setWorldbook([...added, ...entries])
      const skipped = book.skipped ?? 0
      showToast(
        skipped > 0
          ? t('worldbookImportedBookSkipped', {
              name: bookName,
              count: added.length,
              skipped,
            })
          : t('worldbookImportedBook', { name: bookName, count: added.length })
      )
    } catch (error) {
      showToast(
        t('cardsImportFailed', {
          message: error instanceof Error ? error.message : String(error),
        })
      )
    } finally {
      setImporting(false)
    }
  }

  /** 导出整本世界书：JSON 给酒馆/夜笺互导，Markdown 给人读和在外面改 */
  const exportBook = (
    group: { name: string; entries: WorldbookEntry[] },
    format: 'json' | 'markdown'
  ) => {
    const name = group.name.trim() || t('worldbookUntitledBook')
    const book: WorldWrite = {
      name,
      entries: group.entries.map(fromAppEntry),
    }
    downloadWorldbook(
      name,
      format === 'json' ? worldbookToJson(book) : worldbookToMarkdown(book),
      format
    )
    showToast(t('worldbookExported', { name }))
  }

  const save = () => {
    const name = form.name.trim()
    const content = form.content.trim()
    if (!name || !content) {
      return
    }
    const keys = parseWorldbookKeys(form.keys)
    const secondaryKeys = parseWorldbookKeys(form.secondaryKeys)
    const entry: WorldbookEntry = {
      ...(editing ?? newWorldbookEntry()),
      name,
      keys: keys.length > 0 ? keys : [name],
      secondaryKeys,
      content,
      constant: form.constant,
      wholeWord: form.wholeWord,
      caseSensitive: form.caseSensitive,
      order: Number(form.order) || 0,
      priority: Number(form.priority) || 0,
      probability: Math.max(0, Math.min(100, Number(form.probability) || 0)),
      group: form.group.trim() || undefined,
      groupWeight: Number(form.groupWeight) || 0,
      sticky: Math.max(0, Number(form.sticky) || 0),
      cooldown: Math.max(0, Number(form.cooldown) || 0),
    }
    const exists = entries.some((item) => item.id === entry.id)
    setWorldbook(
      exists ? entries.map((item) => (item.id === entry.id ? entry : item)) : [entry, ...entries]
    )
    setOpen(false)
    setEditing(null)
  }

  const toggle = (entry: WorldbookEntry) => {
    setWorldbook(
      entries.map((item) => (item.id === entry.id ? { ...item, enabled: !item.enabled } : item))
    )
  }

  const remove = (entry: WorldbookEntry) => {
    pushTrash('worldbook', entry.name || '未命名条目', entry)
    setWorldbook(entries.filter((item) => item.id !== entry.id))
  }

  const groups: { id: string; name: string; entries: WorldbookEntry[] }[] = []
  const groupIndex = new Map<string, number>()
  for (const entry of entries) {
    const key = entry.bookId ?? ''
    const existing = groupIndex.get(key)
    if (existing !== undefined) {
      groups[existing].entries.push(entry)
      continue
    }
    groupIndex.set(key, groups.length)
    groups.push({ id: key, name: entry.bookName ?? '', entries: [entry] })
  }
  groups.sort(
    (a, b) =>
      Number(b.entries.some((entry) => entry.bookPinned)) -
      Number(a.entries.some((entry) => entry.bookPinned))
  )
  const toggleBookPin = (group: { entries: WorldbookEntry[] }) => {
    const pinned = !group.entries.some((entry) => entry.bookPinned)
    const ids = new Set(group.entries.map((entry) => entry.id))
    setWorldbook(
      entries.map((entry) => (ids.has(entry.id) ? { ...entry, bookPinned: pinned } : entry))
    )
  }
  /** 同一本书的所有条目共用头像；旧数据里可能只有部分条目带，取第一个非空 */
  const bookAvatar = (group: { entries: WorldbookEntry[] }) =>
    group.entries.find((entry) => entry.bookAvatar)?.bookAvatar
  const toggleBook = (group: { entries: WorldbookEntry[] }) => {
    const next = !group.entries.every((entry) => entry.enabled)
    const ids = new Set(group.entries.map((entry) => entry.id))
    setWorldbook(entries.map((entry) => (ids.has(entry.id) ? { ...entry, enabled: next } : entry)))
  }
  const removeBook = (group: { entries: WorldbookEntry[] }) => {
    for (const entry of group.entries) {
      pushTrash('worldbook', entry.name || '未命名条目', entry)
    }
    const ids = new Set(group.entries.map((entry) => entry.id))
    setWorldbook(entries.filter((entry) => !ids.has(entry.id)))
  }
  const renderEntry = (entry: WorldbookEntry) => (
    <div key={entry.id} className={styles.item}>
      <input
        type="checkbox"
        checked={entry.enabled}
        onChange={() => toggle(entry)}
        aria-label={entry.name}
        className={styles.check}
      />
      <div className={styles.info}>
        <div className={styles.name}>{entry.name}</div>
        <div className={styles.keys}>{entry.keys.join(' · ') || t('worldbookNoKeys')}</div>
        <div className={styles.preview}>{entry.content}</div>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => start(entry)}
          aria-label={t('worldbookEdit')}
        >
          <IconEditOutline16 />
        </button>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => remove(entry)}
          aria-label={t('worldbookDelete')}
        >
          <IconTrashOutline16 />
        </button>
      </div>
    </div>
  )

  return (
    <div className={styles.panel}>
      <div className={styles.head}>
        <div>
          <div className={styles.title}>{t('worldbookTitle')}</div>
          <p className={styles.hint}>{t('worldbookHint')}</p>
          <p className={styles.hint}>{t('worldbookScopeHint')}</p>
        </div>
        <div className={styles.headActions}>
          <Button
            size="s"
            variant="outlined"
            disabled={importing}
            onClick={() => importRef.current?.click()}
          >
            {t('worldbookImportDoc')}
          </Button>
          <Button size="s" variant="primary" onClick={() => start()}>
            {t('worldbookNew')}
          </Button>
          <input
            ref={importRef}
            type="file"
            accept=".txt,.md,.markdown,.docx,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                void importDoc(file)
              }
            }}
          />
          <input
            ref={avatarRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) {
                setAvatarFile(file)
              }
            }}
          />
        </div>
      </div>
      {avatarFile && avatarBookId ? (
        <ImageCropper
          file={avatarFile}
          title={t('worldbookBookAvatar')}
          aspect={1}
          outputWidth={320}
          onCancel={() => {
            setAvatarFile(null)
            setAvatarBookId(null)
          }}
          onCrop={(avatar) => {
            setWorldbookBookAvatar(avatarBookId, avatar)
            setAvatarFile(null)
            setAvatarBookId(null)
          }}
        />
      ) : null}

      <div className={styles.templateRow}>
        <span className={styles.templateHint}>{t('worldbookTemplateHint')}</span>
        <div className={styles.templateActions}>
          <Button size="s" variant="outlined" onClick={downloadWorldbookTemplateDocx}>
            {t('worldbookTemplateWord')}
          </Button>
        </div>
      </div>

      <label className={styles.showChip}>
        <input
          type="checkbox"
          checked={showChip}
          onChange={(event) => setWorldbookChip(event.target.checked)}
        />
        <span>{t('worldbookShowChip')}</span>
      </label>

      {entries.length === 0 ? (
        <div className={styles.empty}>{t('worldbookEmpty')}</div>
      ) : (
        <div className={styles.list}>
          {groups.map((group) =>
            group.name ? (
              <details key={group.id} className={styles.book}>
                <summary className={styles.bookHead}>
                  <input
                    type="checkbox"
                    checked={group.entries.every((entry) => entry.enabled)}
                    onChange={() => toggleBook(group)}
                    onClick={(event) => event.stopPropagation()}
                    aria-label={group.name}
                    className={styles.check}
                  />
                  <span className={styles.bookAvatar} title={t('worldbookBookAvatar')}>
                    {bookAvatar(group) ? (
                      <img src={bookAvatar(group)} alt="" />
                    ) : (
                      <span>{group.name.slice(0, 1)}</span>
                    )}
                  </span>
                  <div className={styles.bookInfo}>
                    <div className={styles.bookName}>
                      {t('worldbookBookName', { name: group.name })}
                    </div>
                    <div className={styles.bookMeta}>
                      {t('worldbookBookCount', { count: group.entries.length })}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={clsx(
                      styles.iconButton,
                      group.entries.some((entry) => entry.bookPinned) && styles.iconButtonActive
                    )}
                    onClick={(event) => {
                      event.preventDefault()
                      event.stopPropagation()
                      toggleBookPin(group)
                    }}
                    aria-label={
                      group.entries.some((entry) => entry.bookPinned)
                        ? t('worldbookUnpinBook')
                        : t('worldbookPinBook')
                    }
                  >
                    <IconPinOutline16 />
                  </button>
                  <span className={styles.bookChevron}>▾</span>
                  <span onClick={(event) => event.preventDefault()}>
                    <Menu
                      options={[
                        {
                          key: 'avatar',
                          label: bookAvatar(group)
                            ? t('worldbookBookAvatarChange')
                            : t('worldbookBookAvatarSet'),
                          icon: <IconEditOutline16 />,
                          onSelect: () => {
                            setAvatarBookId(group.id)
                            avatarRef.current?.click()
                          },
                        },
                        ...(bookAvatar(group)
                          ? [
                              {
                                key: 'avatar-remove',
                                label: t('worldbookBookAvatarRemove'),
                                icon: <IconTrashOutline16 />,
                                onSelect: () => setWorldbookBookAvatar(group.id, null),
                              },
                            ]
                          : []),
                        {
                          key: 'json',
                          label: t('worldbookExportJson'),
                          icon: <IconDownloadOutline16 />,
                          onSelect: () => exportBook(group, 'json'),
                        },
                        {
                          key: 'markdown',
                          label: t('worldbookExportMarkdown'),
                          icon: <IconDownloadOutline16 />,
                          onSelect: () => exportBook(group, 'markdown'),
                        },
                        {
                          key: 'delete',
                          label: t('worldbookDeleteBook'),
                          icon: <IconTrashOutline16 />,
                          danger: true,
                          onSelect: () => removeBook(group),
                        },
                      ]}
                    >
                      {({ toggle }) => (
                        <button
                          type="button"
                          className={styles.iconButton}
                          onClick={(event) => {
                            event.preventDefault()
                            event.stopPropagation()
                            toggle()
                          }}
                          aria-label={t('more')}
                        >
                          <IconEllipsisOutline16 />
                        </button>
                      )}
                    </Menu>
                  </span>
                </summary>
                <div className={styles.bookEntries}>{group.entries.map(renderEntry)}</div>
              </details>
            ) : (
              group.entries.map(renderEntry)
            )
          )}
        </div>
      )}

      {open && editing ? (
        <Modal
          title={editing.name ? t('worldbookEdit') : t('worldbookNew')}
          closable
          onClose={() => setOpen(false)}
          className={styles.modal}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setOpen(false)}>
                {t('cancel')}
              </Button>
              <Button size="m" disabled={!form.name.trim() || !form.content.trim()} onClick={save}>
                {t('worldbookSave')}
              </Button>
            </>
          }
        >
          <label className={styles.field}>
            <span>{t('worldbookName')}</span>
            <input
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>{t('worldbookKeys')}</span>
            <input
              value={form.keys}
              placeholder={t('worldbookKeysPlaceholder')}
              onChange={(event) => setForm({ ...form, keys: event.target.value })}
            />
            {(() => {
              // 单字关键词不再被丢弃，但命中面更大、可能误触发；保留提示不阻止使用。
              const raw = form.keys.split(/[,，、\n]/).map((item) => item.trim()).filter(Boolean)
              const singleChar = raw.filter((key) => key.length === 1).length
              return singleChar > 0 ? (
                <p className={styles.hint}>{t('worldbookKeysSingleChar', { count: singleChar })}</p>
              ) : null
            })()}
          </label>
          <details className={styles.advanced}>
            <summary>{t('worldbookAdvanced')}</summary>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={form.constant}
                onChange={(event) => setForm({ ...form, constant: event.target.checked })}
              />
              <span>{t('worldbookConstant')}</span>
            </label>
            <label className={styles.field}>
              <span>{t('worldbookSecondaryKeys')}</span>
              <input
                value={form.secondaryKeys}
                placeholder={t('worldbookSecondaryPlaceholder')}
                onChange={(event) => setForm({ ...form, secondaryKeys: event.target.value })}
              />
            </label>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={form.wholeWord}
                onChange={(event) => setForm({ ...form, wholeWord: event.target.checked })}
              />
              <span>{t('worldbookWholeWord')}</span>
            </label>
            <label className={styles.checkRow}>
              <input
                type="checkbox"
                checked={form.caseSensitive}
                onChange={(event) => setForm({ ...form, caseSensitive: event.target.checked })}
              />
              <span>{t('worldbookCaseSensitive')}</span>
            </label>
            <div className={styles.numberRow}>
              <label className={styles.field}>
                <span>{t('worldbookOrder')}</span>
                <input
                  inputMode="numeric"
                  value={form.order}
                  onChange={(event) => setForm({ ...form, order: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldbookPriority')}</span>
                <input
                  inputMode="numeric"
                  value={form.priority}
                  onChange={(event) => setForm({ ...form, priority: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldbookProbability')}</span>
                <input
                  inputMode="numeric"
                  value={form.probability}
                  onChange={(event) => setForm({ ...form, probability: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldbookGroup')}</span>
                <input
                  value={form.group}
                  onChange={(event) => setForm({ ...form, group: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldbookGroupWeight')}</span>
                <input
                  inputMode="numeric"
                  value={form.groupWeight}
                  onChange={(event) => setForm({ ...form, groupWeight: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldbookSticky')}</span>
                <input
                  inputMode="numeric"
                  value={form.sticky}
                  onChange={(event) => setForm({ ...form, sticky: event.target.value })}
                />
              </label>
              <label className={styles.field}>
                <span>{t('worldbookCooldown')}</span>
                <input
                  inputMode="numeric"
                  value={form.cooldown}
                  onChange={(event) => setForm({ ...form, cooldown: event.target.value })}
                />
              </label>
            </div>
          </details>
          <label className={styles.field}>
            <span>{t('worldbookContent')}</span>
            <textarea
              rows={8}
              value={form.content}
              onChange={(event) => setForm({ ...form, content: event.target.value })}
            />
          </label>
        </Modal>
      ) : null}
    </div>
  )
}
