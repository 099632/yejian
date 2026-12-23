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
import { groupSessions, pinnedGroupView } from '../../services/chat/sessionGroups.js'
import { ModePill } from '../session/ModePill.js'
import { useWelcomeView } from '../session/welcomeViewState.js'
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
import { closeMobileSider, openMobileSider, useMobileSider } from './mobileSiderState.js'
import { useOverlayBack } from '../base/overlayBack.js'
import { useSessionFilter } from './sessionFilterState.js'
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
  const modeFilter = useSessionFilter((state) => state.filter)
  const devModes = useSettings((state) => state.devModes)
  const setModeFilter = useSessionFilter((state) => state.setFilter)
  const filteredByMode = useMemo(
    () =>
      modeFilter === 'all'
        ? sessions
        : sessions.filter((session) => (session.mode ?? 'chat') === modeFilter),
    [sessions, modeFilter]
  )
  const allGroups = useMemo(
    () => groupSessions(filteredByMode, now, t),
    [filteredByMode, now, t]
  )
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
  const cards = useSettings((state) => state.apiCards)
  const activeCardId = useSettings((state) => state.activeCardId)
  const activeCard = cards.find((card) => card.id === activeCardId) ?? cards[0]
  const balance = useBalance((state) => state.data)
  const loadBalance = useBalance((state) => state.load)
  const [query, setQuery] = useState('')
  const [searchScope, setSearchScope] = useState<'all' | 'current' | '7d' | '30d'>('all')
  const [results, setResults] = useState<SessionSearchResult[]>([])
  const [searching, setSearching] = useState(false)
  const searchSeq = useRef(0)
  const filteredSessions = useMemo(() => {
    const day = 24 * 3600_000
    if (searchScope === 'current') {
      return sessions.filter((session) => session.id === activeId)
    }
    if (searchScope === '7d' || searchScope === '30d') {
      const cutoff = Date.now() - (searchScope === '7d' ? 7 : 30) * day
      return sessions.filter((session) => session.updatedAt >= cutoff)
    }
    return sessions
  }, [sessions, activeId, searchScope])

  useEffect(() => {
    if (activeCard?.apiKey.trim()) {
      loadBalance(activeCard)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard?.id, activeCard?.origin, activeCard?.path, activeCard?.apiKey, loadBalance])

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
      void searchSessions(q, filteredSessions, useChatStore.getState().sessionCache)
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
  }, [query, filteredSessions])

  return (
    <div className={clsx(styles.sider, mobile && styles.mobile)}>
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
          useWelcomeView.getState().setView(null)
          closeMobileSider()
        }}
      >
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <div className={styles.modeFilter}>
        <ModePill active={modeFilter === 'all'} onClick={() => setModeFilter('all')}>
          {t('filterAll')}
        </ModePill>
        <ModePill active={modeFilter === 'chat'} onClick={() => setModeFilter('chat')}>
          {t('modeChat')}
        </ModePill>
        {devModes ? (
          <>
            <ModePill active={modeFilter === 'world'} onClick={() => setModeFilter('world')}>
              {t('modeWorld')}
            </ModePill>
            <ModePill active={modeFilter === 'write'} onClick={() => setModeFilter('write')}>
              {t('modeWrite')}
            </ModePill>
          </>
        ) : null}
      </div>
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
      {query.trim() ? <p className={styles.searchHint}>{t('searchOlderHint')}</p> : null}
      {query.trim() ? (
        <div className={styles.searchScope}>
          <select
            value={searchScope}
            aria-label={t('searchScope')}
            onChange={(event) => setSearchScope(event.target.value as 'all' | 'current' | '7d' | '30d')}
          >
            <option value="all">{t('searchScopeAll')}</option>
            <option value="current">{t('searchScopeCurrent')}</option>
            <option value="7d">{t('searchScope7d')}</option>
            <option value="30d">{t('searchScope30d')}</option>
          </select>
        </div>
      ) : null}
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
          {balance ? (
            <span className={styles.settingsBalance} title={t('balanceTitle')}>
              {balance.text}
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

  // 左边缘右划打开、抽屉上左划关闭。避开悬浮球和弹窗，避免和拖拽/点击冲突。
  useEffect(() => {
    let start: { x: number; y: number; id: number } | null = null
    const isFloatingBall = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('[data-floating-ball]'))
    const nearFloatingBall = (x: number, y: number) => {
      const ball = document.querySelector('[data-floating-ball]')
      if (!ball) {
        return false
      }
      const rect = ball.getBoundingClientRect()
      return x >= rect.left - 8 && x <= rect.right + 8 && y >= rect.top - 8 && y <= rect.bottom + 8
    }
    const isDialog = () => Boolean(document.querySelector('[role="dialog"]'))
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') {
        return
      }
      if (isFloatingBall(event.target) || nearFloatingBall(event.clientX, event.clientY) || isDialog()) {
        return
      }
      const target = event.target as Element | null
      if (!open) {
        if (event.clientX > 24) {
          return
        }
      } else if (!target?.closest('[data-mobile-drawer]')) {
        return
      }
      start = { x: event.clientX, y: event.clientY, id: event.pointerId }
    }
    const onPointerUp = (event: PointerEvent) => {
      if (!start || start.id !== event.pointerId) {
        return
      }
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      start = null
      if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 1.4) {
        return
      }
      if (!open && dx > 0) {
        openMobileSider()
      } else if (open && dx < 0) {
        closeMobileSider()
      }
    }
    const reset = () => {
      start = null
    }
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointerup', onPointerUp, { passive: true })
    window.addEventListener('pointercancel', reset, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', reset)
    }
  }, [open])

  useOverlayBack(open, closeMobileSider)

  if (!open) {
    return null
  }
  return (
    <>
      <div className={styles.drawerMask} onClick={closeMobileSider} />
      <div className={styles.drawer} data-mobile-drawer>
        <Sider mobile />
      </div>
    </>
  )
}
