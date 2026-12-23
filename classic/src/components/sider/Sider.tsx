import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  IconCloseOutline16,
  IconDownloadOutline16,
  IconPanelLeftOutline16,
  IconSearchOutline16,
  IconSettingsOutline16,
  NewChatIcon,
} from '../base/icons.js'
import { setSiderCollapsed, useSettings } from '../../services/settings.js'
import { useBalance } from '../../services/balanceStore.js'
import { formatBalance } from '../../services/api/balance.js'
import { groupSessions, pinnedGroupView } from '../../services/chat/sessionGroups.js'
import { newChat, removeSession, useChatStore } from '../../services/chat/store.js'
import { searchSessions, type SessionSearchResult } from '../../services/chat/sessionSearch.js'
import { useSearchJump } from '../search/searchJumpState.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { isInstalledApp } from '../../services/platform.js'
import { closeMobileSider, useMobileSider } from './mobileSiderState.js'
import { SessionItem } from './SessionItem.js'
import styles from './Sider.module.css'

/** 展开的侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表、底部设置；移动端放在抽屉里，收起按钮关闭抽屉 */
export const Sider = ({ mobile = false }: { mobile?: boolean }) => {
  const t = useTranslate()
  const sessions = useChatStore((state) => state.sessions)
  const activeId = useChatStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  // 导入大量会话后，OPPO 等机型的 WebView 一次渲染几千行会直接白屏；先渲染前 80 条，按需加载。
  const [visibleLimit, setVisibleLimit] = useState(80)
  const allGroups = useMemo(() => groupSessions(sessions, now, t), [sessions, now, t])
  const groups = useMemo(() => {
    let remaining = visibleLimit
    return allGroups.map((group) => {
      if (remaining <= 0) {
        return { ...group, sessions: [] }
      }
      const shown = group.sessions.slice(0, remaining)
      remaining -= shown.length
      return { ...group, sessions: shown }
    })
  }, [allGroups, visibleLimit])
  const hiddenSessions = Math.max(0, sessions.length - visibleLimit)
  const [pinnedExpanded, setPinnedExpanded] = useState(false)
  const pinCollapse = useSettings((state) => state.appearance.pinCollapse)
  const [deleting, setDeleting] = useState<SessionSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)
  const apiKey = useSettings((state) => state.apiKey)
  const apiProvider = useSettings((state) => state.apiProvider)
  const apiRevision = useSettings((state) => state.apiConnectionRevision)
  const balance = useBalance((state) => state.data)
  const balanceLoading = useBalance((state) => state.loading)
  const balanceError = useBalance((state) => state.error)
  const loadBalance = useBalance((state) => state.load)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SessionSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const searchSeq = useRef(0)

  useEffect(() => {
    if (apiProvider === 'deepseek' && apiKey && !balance && !balanceLoading && !balanceError) {
      loadBalance(apiKey)
    }
  }, [apiKey, apiProvider, apiRevision, balance, balanceLoading, balanceError, loadBalance])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setResults([])
      setSearching(false)
      return
    }
    const seq = ++searchSeq.current
    setSearching(true)
    const timer = setTimeout(() => {
      void searchSessions(q, sessions, useChatStore.getState().sessionCache)
        .then((next) => {
          if (seq === searchSeq.current) {
            setResults(next)
            setSearching(false)
          }
        })
        .catch(() => {
          if (seq === searchSeq.current) {
            setResults([])
            setSearching(false)
          }
        })
    }, 160)
    return () => clearTimeout(timer)
  }, [query, sessions])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)} data-yj-surface="sider">
      <div className={styles.top}>
        <div className={styles.appName}>{t('appName')}</div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => (mobile ? closeMobileSider() : setSiderCollapsed(true))}
        />
      </div>
      <button
        type="button"
        className={styles.newChat}
        onClick={() => {
          newChat()
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <div className={styles.search}>
        <IconSearchOutline16 />
        <input
          value={query}
          placeholder={t('searchChatsPlaceholder')}
          aria-label={t('searchChats')}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setQuery('')
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className={styles.searchClear}
            aria-label={t('searchClear')}
            onClick={() => setQuery('')}
          >
            <IconCloseOutline16 />
          </button>
        ) : null}
      </div>
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {query.trim() ? (
            <div className={styles.section}>
              <div className={styles.sectionHeader}>{t('searchResults')}</div>
              {searching ? (
                <div className={styles.searchStatus}>{t('searching')}</div>
              ) : results.length > 0 ? (
                results.map((result) => (
                  <SessionItem
                    key={result.session.id}
                    session={result.session}
                    active={result.session.id === activeId}
                    snippet={result.snippet}
                    onDelete={() => setDeleting(result.session)}
                    onSelect={() => {
                      if (result.messageId) {
                        useSearchJump.getState().jump(result.session.id, result.messageId)
                      }
                    }}
                  />
                ))
              ) : (
                <div className={styles.searchStatus}>{t('searchNoResults')}</div>
              )}
            </div>
          ) : groups.map((group) => {
            const pinnedView =
              group.key === 'pinned'
                ? pinnedGroupView(group.sessions, {
                    activeId,
                    collapse: pinCollapse,
                    expanded: pinnedExpanded,
                  })
                : { collapsible: false, visible: group.sessions, hiddenCount: 0 }
            const visible = pinnedView.visible
            return (
              <div key={group.key} className={styles.section}>
                <div className={styles.sectionHeader}>{group.label}</div>
                {visible.map((session) => (
                  <SessionItem
                    key={session.id}
                    session={session}
                    active={session.id === activeId}
                    onDelete={() => setDeleting(session)}
                  />
                ))}
                {pinnedView.collapsible ? (
                  <button
                    type="button"
                    className={styles.pinnedToggle}
                    onClick={() => setPinnedExpanded((value) => !value)}
                  >
                    {pinnedExpanded
                      ? t('sessionPinnedCollapse')
                      : t('sessionPinnedExpand', { count: pinnedView.hiddenCount })}
                  </button>
                ) : null}
              </div>
            )
          })}
          {!query.trim() && hiddenSessions > 0 ? (
            <button
              type="button"
              className={styles.pinnedToggle}
              onClick={() => setVisibleLimit((value) => value + 80)}
            >
              {t('sessionsLoadMore', { count: hiddenSessions })}
            </button>
          ) : null}
        </div>
      </div>
      <div className={styles.bottom}>
        {isInstalledApp() ? null : (
          <a
            className={styles.settings}
            href="https://github.com/099632/yejian"
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className={styles.settingsIcon}>
              <IconDownloadOutline16 />
            </span>
            <span className={styles.settingsLabel}>{t('downloadApp')}</span>
          </a>
        )}
        <button type="button" className={styles.settings} onClick={() => openSettings('general')}>
          <span className={styles.settingsIcon}>
            <IconSettingsOutline16 />
          </span>
          <span className={styles.settingsLabel}>{t('settings')}</span>
          {apiProvider === 'deepseek' && balance ? (
            <span className={styles.settingsBalance} title={t('balanceTitle')}>
              {formatBalance(balance.balance_infos.find((item) => item.currency === 'CNY') ?? balance.balance_infos[0])}
            </span>
          ) : null}
        </button>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeSession(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </div>
  )
}

/** 移动端抽屉：浮在页面上方，点空白区域关闭。 */
export const MobileSider = () => {
  const open = useMobileSider((state) => state.open)
  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer}>
        <Sider mobile />
      </div>
    </>
  )
}
