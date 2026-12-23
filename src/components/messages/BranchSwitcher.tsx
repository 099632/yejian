import { useTranslate } from '../../i18n/index.js'
import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import type { MessageVersions } from '../../services/chat/branches.js'
import { IconChevronRightOutline14 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import styles from './BranchSwitcher.module.css'

export type { MessageVersions } from '../../services/chat/branches.js'
export type SelectMessageVersion = (messageId: string, anchorTop: number) => void

/**
 * 消息版本切换器：‹ 1 / N ›，点中间的数字展开版本列表，可以一次跳到任意一版。
 * 停在最后一版时右箭头变成「生成新版本」（canCreate）。
 */
export const BranchSwitcher = ({
  versions,
  disabled,
  onSelect,
  /** 最后一条回复在最后一版时，右箭头可以生成新版本 */
  canCreate = false,
  onCreate,
}: {
  versions: MessageVersions
  disabled: boolean
  onSelect: SelectMessageVersion
  canCreate?: boolean
  onCreate?: () => void
}) => {
  const t = useTranslate()
  const anchorRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const {
    anchorRef: countRef,
    floatingRef,
    position,
  } = useAnchoredPosition<HTMLButtonElement, HTMLDivElement>(open, {
    side: 'bottom',
    align: 'start',
    offset: 6,
    measureKey: versions.ids.length,
  })
  useDismiss(open, [countRef, floatingRef], () => setOpen(false))
  const { ids, index } = versions
  if (ids.length === 0) {
    return null
  }
  const select = (messageId: string) => {
    setOpen(false)
    if (anchorRef.current) {
      onSelect(messageId, anchorRef.current.getBoundingClientRect().top)
    }
  }
  if (ids.length <= 1 && !canCreate) {
    return null
  }
  const atLast = index >= ids.length - 1
  return (
    <div
      ref={anchorRef}
      className={styles.switcher}
      aria-label={t('messageVersions')}
      data-message-version={ids[index]}
    >
      <IconButton
        icon={<IconChevronRightOutline14 />}
        className={styles.previous}
        aria-label={t('previousVersion')}
        tooltip={t('previousVersion')}
        tooltipPlacement="bottom"
        disabled={disabled || index <= 0}
        onClick={() => select(ids[index - 1])}
      />
      <button
        ref={countRef}
        type="button"
        className={styles.count}
        title={t('jumpToVersion')}
        aria-label={t('jumpToVersion')}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        {index + 1} / {ids.length}
      </button>
      <IconButton
        icon={<IconChevronRightOutline14 />}
        aria-label={atLast && canCreate ? t('newVersion') : t('nextVersion')}
        tooltip={atLast && canCreate ? t('newVersion') : t('nextVersion')}
        tooltipPlacement="bottom"
        disabled={disabled || (atLast && !canCreate)}
        onClick={() => {
          if (atLast) {
            onCreate?.()
            return
          }
          select(ids[index + 1])
        }}
      />
      {open
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.popover}
              style={position ?? undefined}
              role="menu"
              aria-label={t('messageVersions')}
            >
              {ids.map((id, option) => (
                <button
                  key={id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={option === index}
                  className={clsx(styles.version, option === index && styles.current)}
                  onClick={() => select(id)}
                >
                  {option + 1}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </div>
  )
}
