import clsx from 'clsx'
import { useMemo } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  setNewChatWorldbookBooks,
  setWorldbookEnabled,
  useSettings,
} from '../../services/settings.js'
import { setSessionWorldbookBooks } from '../../services/chat/store.js'
import type { Session } from '../../services/chat/types.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconCheckOutline16, IconSettingsOutline16 } from '../base/icons.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { useWorldbook } from './worldbookStore.js'
import styles from '../cards/PersonaChip.module.css'

type Book = { id: string; name: string; count: number; avatar?: string; pinned: boolean }

/** 世界书入口：会话里绑定这一场用哪几本；新对话（欢迎页）选好之后带进新会话 */
export const WorldbookChip = ({ session }: { session?: Session }) => {
  const t = useTranslate()
  const visible = useSettings((state) => state.worldbookChip)
  const enabled = useSettings((state) => state.worldbookEnabled)
  const newChatBooks = useSettings((state) => state.newChatWorldbookBookIds)
  const entries = useWorldbook((state) => state.entries)
  const books = useMemo(() => {
    const map = new Map<string, Book>()
    for (const entry of entries) {
      if (!entry.bookId) {
        continue
      }
      const current = map.get(entry.bookId)
      if (current) {
        current.count += 1
        // 头像存在同一本书的所有条目上；旧数据里可能只有部分条目带，取第一个非空
        current.avatar ??= entry.bookAvatar
      } else {
        map.set(entry.bookId, {
          id: entry.bookId,
          name: entry.bookName || t('worldbookUntitledBook'),
          count: 1,
          avatar: entry.bookAvatar,
          pinned: entry.bookPinned === true,
        })
      }
    }
    return [...map.values()].sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || a.name.localeCompare(b.name)
    )
  }, [entries, t])
  // 会话里：undefined 是旧会话（默认全部书籍生效）；[] 才是明确不绑定。
  // 新对话：还没进会话，用「新对话默认世界书」作为待生效选择（null = 没选）。
  const bound = session?.worldbookBookIds
  const selected =
    bound === undefined && session ? books.map((book) => book.id) : (bound ?? newChatBooks ?? [])
  const selectedBooks = books.filter((book) => selected.includes(book.id))
  const triggerAvatar = selectedBooks.find((book) => book.avatar)?.avatar
  // 太长的书名会把新对话那一行挤爆：未启用/未绑定显示灰「世界书」，启用后只显示第一个书名并截到 3 个字
  const label = (() => {
    if (!enabled) {
      return t('worldbookChip')
    }
    // 启用但一本都没绑：以前和「没开世界书」长得一模一样，用户根本发现不了
    if (selected.length === 0) {
      return books.length > 0 ? t('worldbookUnused') : t('worldbookChip')
    }
    const first = selectedBooks[0]?.name ?? t('worldbookUntitledBook')
    const chars = [...first]
    return chars.length > 3 ? `${chars.slice(0, 3).join('')}…` : first
  })()
  const applyBooks = (ids: string[]) => {
    if (ids.length > 0) {
      if (session) {
        setSessionWorldbookBooks(session.id, ids)
      } else {
        setNewChatWorldbookBooks(ids)
      }
      return
    }
    if (session) {
      setSessionWorldbookBooks(session.id, [])
    } else {
      setNewChatWorldbookBooks(null)
    }
  }
  const toggleBook = (bookId: string) => {
    applyBooks(
      selected.includes(bookId)
        ? selected.filter((id) => id !== bookId)
        : [...selected, bookId]
    )
  }
  const options: MenuOption[] = []
  for (const book of books) {
    const active = selected.includes(book.id)
    options.push({
      key: `book:${book.id}`,
      label: `${book.name}（${book.count}）`,
      icon: active ? (
        <IconCheckOutline16 />
      ) : book.avatar ? (
        <img className={styles.menuAvatar} src={book.avatar} alt="" />
      ) : (
        <span className={styles.blank} />
      ),
      onSelect: () => toggleBook(book.id),
    })
  }
  if (selected.length > 0) {
    options.push({
      key: 'unbind',
      label: t('worldbookUnbind'),
      icon: <span className={styles.blank} />,
      onSelect: () => applyBooks([]),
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
          {triggerAvatar ? (
            <img className={styles.avatar} src={triggerAvatar} alt="" />
          ) : (
            <span className={styles.icon}>书</span>
          )}
          <span className={styles.label}>{label}</span>
        </button>
      )}
    </Menu>
  )
}
