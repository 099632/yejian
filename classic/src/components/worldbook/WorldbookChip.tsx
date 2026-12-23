import clsx from 'clsx'
import { useMemo } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setWorldbookEnabled, useSettings } from '../../services/settings.js'
import { setSessionWorldbookBooks } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { useWorldbook } from './worldbookStore.js'
import styles from '../cards/PersonaChip.module.css'

/** 世界书入口：会话级绑定哪本书，未绑定时明确提示；是否展示由设置里的 worldbookChip 控制 */
export const WorldbookChip = ({ session }: { session?: Session }) => {
  const t = useTranslate()
  const visible = useSettings((state) => state.worldbookChip)
  const enabled = useSettings((state) => state.worldbookEnabled)
  const entries = useWorldbook((state) => state.entries)
  const books = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>()
    for (const entry of entries) {
      if (!entry.bookId) {
        continue
      }
      const current = map.get(entry.bookId)
      if (current) {
        current.count += 1
      } else {
        map.set(entry.bookId, {
          id: entry.bookId,
          name: entry.bookName || t('worldbookUntitledBook'),
          count: 1,
        })
      }
    }
    return [...map.values()].sort(
      (a, b) =>
        Number(
          entries.some((entry) => entry.bookId === b.id && entry.bookPinned) ? 1 : 0
        ) -
          Number(entries.some((entry) => entry.bookId === a.id && entry.bookPinned) ? 1 : 0) ||
        a.name.localeCompare(b.name)
    )
  }, [entries, t])
  // undefined 是旧会话（默认全部书籍生效）；[] 才是明确不绑定
  const bound = session?.worldbookBookIds
  const selected = bound === undefined ? books.map((book) => book.id) : bound
  const label = (() => {
    if (books.length === 0) {
      return `${t('worldbookChip')} ${entries.length}`
    }
    if (!session) {
      return t('worldbookUnbound')
    }
    if (bound === undefined && selected.length === books.length) {
      return t('worldbookAllBooks')
    }
    if (selected.length === 0) {
      return t('worldbookUnbound')
    }
    const names = books
      .filter((book) => selected.includes(book.id))
      .map((book) => book.name)
    return names.length <= 1 ? names[0] ?? t('worldbookUnbound') : `${names[0]} +${names.length - 1}`
  })()
  const toggleBook = (bookId: string) => {
    if (!session) {
      return
    }
    const next = selected.includes(bookId)
      ? selected.filter((id) => id !== bookId)
      : [...selected, bookId]
    setSessionWorldbookBooks(session.id, next)
  }
  const options: MenuOption[] = []
  for (const book of session ? books : []) {
    options.push({
      key: `book:${book.id}`,
      label: `${book.name}（${book.count}）`,
      icon: selected.includes(book.id) ? <IconCheckOutline16 /> : <span className={styles.blank} />,
      onSelect: () => toggleBook(book.id),
    })
  }
  if (session && selected.length > 0) {
    options.push({
      key: 'unbind',
      label: t('worldbookUnbind'),
      icon: <span className={styles.blank} />,
      onSelect: () => setSessionWorldbookBooks(session.id, []),
    })
  }
  options.push(
    {
      key: 'enabled',
      label: enabled ? t('worldbookDisable') : t('worldbookEnable'),
      icon: enabled ? <IconCheckOutline16 /> : <span className={styles.blank} />,
      onSelect: () => setWorldbookEnabled(!enabled),
    },
    {
      key: 'manage',
      label: t('worldbookManage'),
      icon: <IconSettingsOutline16 />,
      onSelect: () => openSettings('world'),
    }
  )
  if (!visible) {
    return null
  }
  return (
    <Menu options={options}>
      {({ toggle }) => (
        <button
          type="button"
          className={clsx(styles.chip, (!enabled || selected.length === 0) && styles.chipOff)}
          title={t('worldbookChipTitle')}
          onClick={toggle}
        >
          <span className={styles.icon}>书</span>
          <span className={styles.label}>{label}</span>
        </button>
      )}
    </Menu>
  )
}
