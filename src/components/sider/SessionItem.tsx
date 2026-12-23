import clsx from 'clsx'
import { memo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconPinOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { renameSession, selectSession, togglePinSession } from '../../services/chat/store.js'
import { exportSingleSession } from '../../services/chat/backup.js'
import { showToast } from '../base/toastState.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { closeMobileSider } from './mobileSiderState.js'
import styles from './SessionItem.module.css'
import { getMode } from '../../core/modes/registry.js'
import { useSettings } from '../../services/settings.js'
import type { TranslationKey } from '../../i18n/index.js'

export const SessionItem = memo(function SessionItem({
  session,
  active,
  snippet,
  onDelete,
  onSelect,
}: {
  session: SessionSummary
  active: boolean
  snippet?: string
  onDelete: () => void
  onSelect?: () => void
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const displayTitle = session.title || t('untitledChat')
  // 非聊天模式才显示小胶囊，避免每行都挂一个「对戏」显得吵
  const mode = session.mode && session.mode !== 'chat' ? getMode(session.mode) : undefined
  const modeLabel = mode ? t(mode.labelKey as TranslationKey) : ''
  const showSessionMode = useSettings((state) => state.showSessionMode)

  if (editing) {
    const finish = (title: string) => {
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div
      className={clsx(styles.item, active && styles.active)}
      data-session-id={session.id}
      onClick={() => {
        selectSession(session.id)
        closeMobileSider()
        onSelect?.()
      }}
    >
      <div className={styles.main}>
        <div className={styles.titleRow}>
          <div className={styles.title}>{displayTitle}</div>
          {session.forkedFrom ? (
            <span
              className={styles.forkBadge}
              title={session.forkedFromTitle ? `IF · ${session.forkedFromTitle}` : 'IF'}
            >
              IF
            </span>
          ) : null}
          {mode && showSessionMode ? <span className={styles.modeBadge}>{modeLabel}</span> : null}
        </div>
        {snippet ? <div className={styles.snippet}>{snippet}</div> : null}
      </div>
      <div className={styles.action} onClick={(event) => event.stopPropagation()}>
        <Menu
          options={[
            {
              key: 'pin',
              label: session.pinned ? t('sessionUnpin') : t('sessionPin'),
              icon: <IconPinOutline16 />,
              onSelect: () => togglePinSession(session.id),
            },
            {
              key: 'export',
              label: t('sessionExport'),
              icon: <IconDownloadOutline16 />,
              onSelect: () => {
                void exportSingleSession(session.id)
                  .then(({ name, blob }) => {
                    const url = URL.createObjectURL(blob)
                    const link = document.createElement('a')
                    link.href = url
                    link.download = name
                    link.click()
                    setTimeout(() => URL.revokeObjectURL(url), 10_000)
                  })
                  .catch(() => showToast({ key: 'sessionExportFailed', type: 'error' }))
              },
            },
            {
              key: 'rename',
              label: t('sessionItemMenuRenameOption'),
              icon: <IconEditOutline16 />,
              onSelect: () => setEditing(true),
            },
            {
              key: 'delete',
              label: t('delete'),
              icon: <IconTrashOutline16 />,
              danger: true,
              onSelect: onDelete,
            },
          ]}
        >
          {({ toggle }) => (
            <IconButton icon={<IconEllipsisOutline16 />} aria-label={t('more')} onClick={toggle} />
          )}
        </Menu>
      </div>
    </div>
  )
})
