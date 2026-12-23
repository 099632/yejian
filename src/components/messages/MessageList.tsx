import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import {
  deleteMessages,
  getSession,
  restoreSession,
  selectMessageVersion,
} from '../../services/chat/store.js'
import { useSettings } from '../../services/settings.js'
import { useCards } from '../cards/cardsStore.js'
import { useScrollLatest } from './scrollLatestState.js'
import { useSearchJump } from '../search/searchJumpState.js'
import { usePersonas } from '../personas/personasStore.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { confirm } from '../base/confirmState.js'
import { IconCheckOutline16, IconCloseOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { pushMessagesTrash } from '../../services/trash.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import { useMessageSelection } from './selectionState.js'
import { SelectionExportDialog } from './SelectionExportDialog.js'
import { getRoundMessageIds } from './roundSelection.js'
import { useMessageUndo } from './messageUndoState.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }
/** 一次只渲染最近这么多条；超大导入会话先加载最近一页，避免一次建几千个 DOM */
const PAGE_SIZE = 60
/**
 * DOM 里最多同时保留的消息条数。
 * 以前没有上限：每点一次「加载更早」visibleLimit 就 +60，点十几次后几千条消息全在 DOM 里。
 * 到上限后改为窗口平移，始终只保留两页。
 */
const MAX_RENDERED = PAGE_SIZE * 2

/** 头像：用户右侧、助手左侧；来源可设为「同步角色卡/人设卡」或「自定义」 */
const MessageAvatar = ({ role, cardId }: { role: 'user' | 'assistant'; cardId?: string }) => {
  const show = useSettings((state) => state.appearance.showAvatars)
  const appearance = useSettings((state) => state.appearance)
  const cards = useCards((state) => state.cards)
  const personas = usePersonas((state) => state.personas)
  const activePersonaId = useSettings((state) => state.roleplay.activePersonaId)
  const card = role === 'assistant' && cardId ? cards.find((item) => item.id === cardId) : undefined
  // 用户头像优先跟随当前「我的人设」：换人设/改头像后立即生效。
  const persona =
    role === 'user' && activePersonaId
      ? personas.find((item) => item.id === activePersonaId)
      : undefined
  const source =
    role === 'user' ? appearance.userAvatarSource : appearance.assistantAvatarSource
  const custom =
    source === 'custom'
      ? role === 'user'
        ? appearance.userAvatar
        : appearance.assistantAvatar
      : null
  // 自定义图优先；没传图时回落到同步头像，避免空白。
  const image = custom ?? (role === 'user' ? persona?.avatar : card?.avatar)
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    setBroken(false)
  }, [image])
  if (!show) {
    return null
  }
  const label = role === 'user' ? '我的头像' : `${card?.name ?? 'AI'}的头像`
  return (
    <div className={clsx(styles.avatar, role === 'user' && styles.userAvatar)}>
      {image && !broken ? (
        <img src={image} alt={label} onError={() => setBroken(true)} />
      ) : role === 'user' ? (
        '我'
      ) : (
        card?.name.slice(0, 1) || '夜'
      )}
    </div>
  )
}

const pad2 = (n: number) => String(n).padStart(2, '0')

/** 消息时间：当天只给 HH:mm；跨天给「昨天 / 月-日 / 年-月-日」 */
const MessageTimestamp = ({ at, user }: { at: number; user: boolean }) => {
  const show = useSettings((state) => state.appearance.showMessageTime)
  const t = useTranslate()
  if (!show || !Number.isFinite(at) || at <= 0) {
    return null
  }
  const date = new Date(at)
  const now = new Date()
  const clock = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  const sameDay = date.toDateString() === now.toDateString()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const text = sameDay
    ? clock
    : date.toDateString() === yesterday.toDateString()
      ? `${t('sessionHistoryTimelineLabelYesterday')} ${clock}`
      : date.getFullYear() === now.getFullYear()
        ? `${date.getMonth() + 1}-${date.getDate()} ${clock}`
        : `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${clock}`
  return (
    <time
      className={clsx(styles.messageTime, user && styles.userTime)}
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
    >
      {text}
    </time>
  )
}

export type MessageListFooter = (props: {
  showToLatest: boolean
  scrollToLatest: () => void
}) => React.ReactNode

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer?: MessageListFooter
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const selecting = useMessageSelection((state) => state.active)
  const selectedIds = useMessageSelection((state) => state.ids)
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const stopSelection = useMessageSelection((state) => state.stop)
  const [exportOpen, setExportOpen] = useState(false)
  useEffect(() => {
    if (!selecting) {
      setExportOpen(false)
    }
  }, [selecting])
  const byRound = useMessageSelection((state) => state.byRound)
  const pendingUndo = useMessageUndo((state) => state.pending)
  const [undoBusy, setUndoBusy] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  /**
   * 删除/撤销消息后保持阅读位置：记录当前可见消息及其视口偏移（按 DOM 顺序）。
   * 删掉视口里的某一轮时，用「第一条仍存在的行」的位移补偿 scrollTop，
   * 让下面的内容停在原处，而不是被浏览器钳到顶部。
   */
  const scrollAnchorRef = useRef<Array<{ messageId: string; top: number }>>([])
  const messages = getVisibleMessages(session)
  const [atBottom, setAtBottom] = useState(true)
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  /** 跳到很旧消息时的窗口起点（null = 跟随最新）：只渲染目标附近，避免把几千条一起塞进 DOM */
  const [windowStart, setWindowStart] = useState<number | null>(null)
  const [searchHitId, setSearchHitId] = useState<string | null>(null)

  /** 把某条消息放到视口中间：直接算 scrollTop，避免平滑滚动被「跟随底部」抢走 */
  const placeMessage = useCallback((element: HTMLElement) => {
    const scroll = scrollRef.current
    if (!scroll) {
      return
    }
    stickyRef.current = false
    const scrollBox = scroll.getBoundingClientRect()
    const rowBox = element.getBoundingClientRect()
    const target =
      scroll.scrollTop + (rowBox.top - scrollBox.top) - (scroll.clientHeight - rowBox.height) / 2
    scroll.scrollTop = Math.max(0, Math.min(target, scroll.scrollHeight - scroll.clientHeight))
    scrollTopRef.current = scroll.scrollTop
    setAtBottom(false)
  }, [])

  const searchTarget = useSearchJump((state) => state.target)
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const tailStart = Math.max(0, messages.length - visibleLimit)
  const sliceStart = windowStart === null ? tailStart : Math.max(0, Math.min(windowStart, tailStart))
  const visibleMessages = messages.slice(sliceStart, sliceStart + visibleLimit)
  const hiddenCount = sliceStart
  const hiddenAfter = messages.length - (sliceStart + visibleMessages.length)
  const firstVisibleIndex = sliceStart
  // 窗口后面还有内容时不算「在底部」；否则「回到最新」按钮可能不出现
  useEffect(() => {
    if (hiddenAfter > 0) {
      setAtBottom(false)
    }
  }, [hiddenAfter])
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE)
    setWindowStart(null)
    setAtBottom(true)
  }, [session.id])
  // 多选只属于当前会话：切换会话时退出，避免跨会话误删
  useEffect(() => {
    stopSelection()
  }, [session.id, stopSelection])
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])

  /** 点「回到最新」：清掉旧消息窗口、平滑滚到底并恢复跟随；过程中不把它当成用户上滑 */
  const scrollToLatest = useCallback(() => {
    stickyRef.current = true
    setAtBottom(true)
    if (windowStart !== null) {
      setWindowStart(null)
      window.setTimeout(() => {
        const el = scrollRef.current
        if (el) {
          el.scrollTop = el.scrollHeight
        }
      }, 50)
      return
    }
    const el = scrollRef.current
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
    }
  }, [windowStart])

  // 发送 / 流式生成时切回最新
  useEffect(() => {
    if (streaming && windowStart !== null) {
      setWindowStart(null)
    }
  }, [streaming, windowStart])

  const hiddenAfterRef = useRef(hiddenAfter)
  hiddenAfterRef.current = hiddenAfter
  const windowStartRef = useRef<number | null>(windowStart)
  windowStartRef.current = windowStart

  useEffect(() => {
    useScrollLatest.getState().set(!atBottom && messages.length > 0, scrollToLatest)
  }, [atBottom, messages.length, scrollToLatest])

  /**
   * 搜索结果跳转：切换会话是异步加载的，刚点进来时 messages 可能还是空的。
   * 以前这里 index < 0 就直接判「不在当前分支」并清掉目标，导致用户只看到会话、
   * 看不到那条消息。现在空会话先等加载（最多 5 秒），加载完再定位、展开分页并滚动高亮。
   */
  const jumpWaitRef = useRef(0)
  useEffect(() => {
    if (!searchTarget || searchTarget.sessionId !== session.id) {
      return
    }
    const clearWait = () => {
      if (jumpWaitRef.current) {
        window.clearTimeout(jumpWaitRef.current)
        jumpWaitRef.current = 0
      }
    }
    const index = messages.findIndex((message) => message.id === searchTarget.messageId)
    if (index < 0) {
      if (session.messages.length === 0) {
        // 会话还在加载：等 messages 变化后重跑，超时才提示
        if (!jumpWaitRef.current) {
          jumpWaitRef.current = window.setTimeout(() => {
            jumpWaitRef.current = 0
            const current = useSearchJump.getState().target
            if (current?.nonce !== searchTarget.nonce) {
              return
            }
            useSearchJump.getState().clear()
            showToast({ key: 'searchJumpUnavailable', type: 'error' })
          }, 5000)
        }
        return
      }
      clearWait()
      useSearchJump.getState().clear()
      showToast({ key: 'searchJumpUnavailable', type: 'error' })
      return
    }
    clearWait()
    if (index < sliceStart || index >= sliceStart + visibleMessages.length) {
      setWindowStart(Math.max(0, index - Math.floor(visibleLimit / 2)))
      return
    }
    const selector = `[data-message-id="${CSS.escape(searchTarget.messageId)}"]`
    const element = scrollRef.current?.querySelector<HTMLElement>(selector)
    if (!element) {
      // 分页刚展开、DOM 还没提交：下一帧再试一次，避免静默失败
      const frame = window.requestAnimationFrame(() => {
        const retry = scrollRef.current?.querySelector<HTMLElement>(selector)
        if (retry) {
          placeMessage(retry)
          setSearchHitId(searchTarget.messageId)
          useSearchJump.getState().clear()
          window.setTimeout(() => setSearchHitId(null), 2200)
        }
      })
      return () => window.cancelAnimationFrame(frame)
    }
    placeMessage(element)
    setSearchHitId(searchTarget.messageId)
    useSearchJump.getState().clear()
    const timer = window.setTimeout(() => setSearchHitId(null), 2200)
    return () => window.clearTimeout(timer)
  }, [searchTarget, session.id, messages, session.messages.length, visibleLimit, sliceStart, visibleMessages.length, placeMessage])
  useEffect(() => () => {
    if (jumpWaitRef.current) {
      window.clearTimeout(jumpWaitRef.current)
      jumpWaitRef.current = 0
    }
  }, [])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(scrollToBottom)
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  /**
   * 点整行切换选中；消息里的按钮 / 链接 / 菜单不拦截，保证多选时操作菜单仍可用。
   * 用捕获阶段拦截，避免误触消息内部的可点击块（如思考区折叠）。
   */
  const handleRowClick = (event: MouseEvent<HTMLDivElement>, messageId: string) => {
    const target = event.target as HTMLElement | null
    if (
      target?.closest(
        'button, a, input, select, textarea, label, [role="menu"], [role="listbox"], [contenteditable="true"]'
      )
    ) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const selection = useMessageSelection.getState()
    // 按轮模式：点任意一条消息选中它所在的整轮（提问 + 当前可见回答）
    if (selection.byRound) {
      selection.toggleMany(getRoundMessageIds(session, messageId))
    } else {
      selection.toggle(messageId)
    }
  }

  /** 二次确认后批量删除；删除前存整段会话快照用于撤销 */
  const deleteSelected = async () => {
    const ids = useMessageSelection.getState().ids
    if (ids.length === 0 || streaming) {
      return
    }
    const ok = await confirm({
      title: t('batchDeleteConfirmTitle', { count: ids.length }),
      description: t('batchDeleteConfirmDesc'),
      confirmLabel: t('delete'),
      danger: true,
    })
    if (!ok) {
      return
    }
    const snapshot = getSession(session.id)
    if (!snapshot) {
      return
    }
    if (!deleteMessages(session.id, ids)) {
      showToast({ key: 'batchDeleteFailed', type: 'error' })
      return
    }
    useMessageSelection.getState().stop()
    // 快照放到组件外的 store：切换会话/组件重建都不会丢，10 秒后自动释放
    useMessageUndo.getState().arm({ sessionId: session.id, snapshot, count: ids.length })
    // 同时进回收站（设置 → 数据管理 → 回收站可恢复）；快照太大/空间不足时只保留上面的 10 秒撤销
    pushMessagesTrash(session.title.trim() || t('untitledChat'), session.id, snapshot, ids.length)
  }

  /** 撤销批量删除：先把会话按需读回内存，再整段写回并落盘；结果用 toast 明确反馈 */
  const undoDelete = async () => {
    const pending = useMessageUndo.getState().pending
    if (!pending || undoBusy) {
      return
    }
    setUndoBusy(true)
    const ok = await restoreSession(pending.sessionId, pending.snapshot)
    setUndoBusy(false)
    if (ok) {
      useMessageUndo.getState().clear()
      showToast({ key: 'undoDone' })
    } else {
      showToast({ key: 'batchDeleteFailed', type: 'error' })
    }
  }

  // 跨移动端断点时切换滚动层，并保持输入框及当前阅读位置。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const containerTop = el.getBoundingClientRect().top
      const anchors: Array<{ messageId: string; top: number }> = []
      for (const row of el.querySelectorAll<HTMLElement>('[data-message-id]')) {
        const rect = row.getBoundingClientRect()
        if (rect.bottom <= containerTop + 1) {
          continue
        }
        anchors.push({ messageId: row.dataset.messageId ?? '', top: rect.top })
        if (anchors.length >= 8) {
          break
        }
      }
      scrollAnchorRef.current = anchors
      const nearBottom =
        hiddenAfterRef.current === 0 &&
        el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      scrollTopRef.current = el.scrollTop
      setAtBottom((previous) => (previous === nearBottom ? previous : nearBottom))
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile, scrollToBottom])


  // 删除/撤销中间的消息后，内容高度变化会把视口顶上去（浏览器只保留 scrollTop 绝对值），
  // 表现为「删掉上面一轮就跳回顶部」。这里按视口顶部那条消息的偏移补偿 scrollTop。
  const prevMessageCountRef = useRef(messages.length)
  useLayoutEffect(() => {
    const previous = prevMessageCountRef.current
    prevMessageCountRef.current = messages.length
    if (previous === messages.length) {
      return
    }
    const scroll = scrollRef.current
    const anchors = scrollAnchorRef.current
    if (!scroll || anchors.length === 0) {
      return
    }
    // 找到第一条「删除后仍然存在」的可见消息，用它的位移补偿
    for (const anchor of anchors) {
      if (!anchor.messageId) {
        continue
      }
      const row = scroll.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(anchor.messageId)}"]`
      )
      if (!row) {
        continue
      }
      const delta = row.getBoundingClientRect().top - anchor.top
      if (Math.abs(delta) >= 1) {
        scroll.scrollTop += delta
        scrollTopRef.current = scroll.scrollTop
      }
      return
    }
  }, [messages.length])

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div className={styles.root}>
        {pendingUndo && pendingUndo.sessionId === session.id ? (
          <div className={styles.undoBar} role="status">
            <span>{t('batchDeleted', { count: pendingUndo.count })}</span>
            <button
              type="button"
              className={styles.undoAction}
              disabled={undoBusy}
              onClick={() => void undoDelete()}
            >
              {t('undo')}
            </button>
          </div>
        ) : null}
        {selecting ? (
          <div className={styles.selectionBar} role="toolbar" aria-label={t('selectMessages')}>
            <IconButton
              icon={<IconCloseOutline16 />}
              tooltip={t('selectionExit')}
              onClick={stopSelection}
            />
            <span className={styles.selectionCount}>
              {t('selectionSelectedCount', { count: selectedIds.length })}
            </span>
            <div className={styles.selectionActions}>
              <Button
                size="s"
                variant={byRound ? 'primary' : 'outlined'}
                aria-pressed={byRound}
                onClick={() => useMessageSelection.getState().setByRound(!byRound)}
              >
                {t('selectionByRound')}
              </Button>
              <Button
                size="s"
                variant="outlined"
                onClick={() =>
                  useMessageSelection.getState().selectAll(messages.map((item) => item.id))
                }
              >
                {t('selectionSelectAll')}
              </Button>
              <Button
                size="s"
                variant="outlined"
                disabled={selectedIds.length === 0}
                onClick={() => setExportOpen(true)}
              >
                {t('selectionExportTitle')}
              </Button>
              <Button
                size="s"
                variant="danger"
                disabled={selectedIds.length === 0 || streaming}
                onClick={() => void deleteSelected()}
              >
                {t('delete')}
              </Button>
            </div>
          </div>
        ) : null}
        <div
          ref={isMobile ? undefined : scrollRef}
          data-message-scroll
          className={styles.container}
        >
          <div ref={isMobile ? scrollRef : undefined} data-message-scroll className={styles.scroll}>
            <div ref={contentRef} className={styles.column}>
              {hiddenCount > 0 ? (
                <div className={styles.loadEarlier}>
                  <Button
                    size="s"
                    variant="outlined"
                    onClick={() => {
                      if (windowStartRef.current !== null) {
                        setWindowStart(Math.max(0, windowStartRef.current - PAGE_SIZE))
                      } else if (visibleLimit < MAX_RENDERED) {
                        setVisibleLimit((value) => Math.min(MAX_RENDERED, value + PAGE_SIZE))
                      } else {
                        // 已到渲染上限：不再增加 DOM，改为把窗口往前平移一页（最新一段仍可「回到最新」）
                        setWindowStart(Math.max(0, messages.length - visibleLimit - PAGE_SIZE))
                      }
                    }}
                  >
                    {t('loadEarlierMessages', { count: Math.min(hiddenCount, PAGE_SIZE) })}
                  </Button>
                </div>
              ) : null}
              {visibleMessages.map((message, index) => {
                const fullIndex = firstVisibleIndex + index
                const user = message.role === 'user'
                const selected = selecting && selectedSet.has(message.id)
                return (
                  <div
                    key={message.id}
                    data-message-id={message.id}
                    className={clsx(
                      styles.row,
                      user && styles.userRow,
                      searchHitId === message.id && styles.searchHit,
                      selecting && styles.selectable,
                      selected && styles.selected
                    )}
                    onClickCapture={
                    selecting ? (event) => handleRowClick(event, message.id) : undefined
                  }
                  >
                    {selecting ? (
                      <span
                        className={clsx(
                          styles.selectionCircle,
                          selected && styles.selectionCircleChecked
                        )}
                        aria-hidden="true"
                      >
                        {selected ? <IconCheckOutline16 /> : null}
                      </span>
                    ) : null}
                    <MessageAvatar
                      role={user ? 'user' : 'assistant'}
                      cardId={user ? undefined : message.cardId}
                    />
                    <div className={styles.body}>
                      {user ? (
                        <UserMessage
                          sessionId={session.id}
                          message={message}
                          retryUploadId={uploadRetryId}
                          isFirst={fullIndex === 0}
                          isLast={fullIndex === lastIndex || fullIndex === lastIndex - 1}
                          busy={streaming}
                          versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                          onSelectVersion={selectVersion}
                        />
                      ) : (
                        <AssistantMessage
                          sessionId={session.id}
                          message={message}
                          isLast={fullIndex === lastIndex}
                          streaming={streaming && fullIndex === lastIndex}
                          busy={streaming}
                          versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                          onSelectVersion={selectVersion}
                        />
                      )}
                      <MessageTimestamp at={message.createdAt} user={user} />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          {exportOpen ? (
          <SelectionExportDialog
            session={session}
            ids={selectedIds}
            onClose={() => setExportOpen(false)}
          />
        ) : null}
        {footer?.({
            showToLatest: !atBottom && messages.length > 0,
            scrollToLatest,
          })}
        </div>
      </div>
    </ScrollToBottomContext.Provider>
  )
}
