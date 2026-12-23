import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import { resolveAppearanceAvatar, useSettings } from '../../services/settings.js'
import { useCards } from '../cards/cardsStore.js'
import { usePersonas } from '../personas/personasStore.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel } from '../search/searchPanelState.js'
import { useSearchJump } from '../search/searchJumpState.js'
import { showToast } from '../base/toastState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { Button } from '../base/Button.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { UserMessage } from './UserMessage.js'
import { useMessageSelection } from './selectionState.js'
import { SelectionExportDialog } from './SelectionExportDialog.js'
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
 * 以前没有上限：每点一次「加载更早」visibleLimit 就 +60，点十几次后几千条消息全在 DOM 里
 * （实测 5460 条 = 16.9 万节点，再点一次要 10 秒）。到上限后改为窗口平移，始终只保留两页。
 */
const MAX_RENDERED = PAGE_SIZE * 2

/** 头像：用户右侧、助手左侧。 */
const MessageAvatar = ({
  role,
  cardId,
}: {
  role: 'user' | 'assistant'
  cardId?: string | null
}) => {
  const appearance = useSettings((state) => state.appearance)
  const activePersonaId = useSettings((state) => state.roleplay.activePersonaId)
  const card = useCards((state) =>
    role === 'assistant' && cardId ? state.cards.find((item) => item.id === cardId) : undefined
  )
  const persona = usePersonas((state) =>
    role === 'user' && activePersonaId
      ? state.personas.find((item) => item.id === activePersonaId)
      : undefined
  )
  const [failedImages, setFailedImages] = useState<string[]>([])
  if (!appearance.showAvatars) {
    return null
  }
  const { images } = resolveAppearanceAvatar(appearance, role, persona?.avatar ?? card?.avatar)
  const image = images.find((candidate) => !failedImages.includes(candidate))
  const fallback = role === 'user' ? '我' : card?.name.slice(0, 1) || '夜'
  return (
    <div className={clsx(styles.avatar, role === 'user' && styles.userAvatar)}>
      {image ? (
        <img
          key={image}
          src={image}
          alt=""
          onError={() => setFailedImages((current) => [...current, image])}
        />
      ) : fallback}
    </div>
  )
}

const MessageTimestamp = ({ at, user }: { at: number; user: boolean }) => {
  const show = useSettings((state) => state.appearance.showMessageTime === true)
  const t = useTranslate()
  if (!show || !Number.isFinite(at) || at <= 0) {
    return null
  }
  const date = new Date(at)
  if (!Number.isFinite(date.getTime())) {
    return null
  }
  const now = new Date()
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  const monthDay = `${date.getMonth() + 1}-${date.getDate()}`
  let day = ''
  if (date.toDateString() === yesterday.toDateString()) {
    day = t('sessionHistoryTimelineLabelYesterday')
  } else if (date.toDateString() !== now.toDateString()) {
    day = date.getFullYear() === now.getFullYear() ? monthDay : `${date.getFullYear()}-${monthDay}`
  }
  return (
    <time
      className={clsx(styles.messageTime, user && styles.userTime)}
      dateTime={date.toISOString()}
      title={date.toLocaleString()}
    >
      {`${day ? `${day} ` : ''}${hours}:${minutes}`}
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
  const defaultCardId = useSettings((state) => state.roleplay.activeCardId)
  const sessionCardId = session.cardId === undefined ? defaultCardId : session.cardId
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const messages = getVisibleMessages(session)
  const [atBottom, setAtBottom] = useState(true)
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE)
  /**
   * 跳到很旧的消息时的窗口起点（null = 跟随最新）。
   * 以前跳转会把 visibleLimit 撑到「目标到结尾」的全部消息——几千条一起渲染，滑动卡死。
   * 现在只渲染目标附近一屏的数量，来回用「加载更早 / 回到最新」。
   */
  const [windowStart, setWindowStart] = useState<number | null>(null)
  const [searchHitId, setSearchHitId] = useState<string | null>(null)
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
  /**
   * 搜索结果跳转：切换会话是异步加载的，刚点进来时 messages 可能还是空的。
   * 旧逻辑会立刻判「不在当前分支」并清掉目标，用户只看到会话、看不到那条消息。
   * 现在空会话先等加载（最多 5 秒），加载完再展开分页、滚动并高亮。
   */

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
      // 等窗口切回最新一段后再滚到底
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

  // 发送 / 流式生成时切回最新，别把用户留在旧消息窗口里
  useEffect(() => {
    if (streaming && windowStart !== null) {
      setWindowStart(null)
    }
  }, [streaming, windowStart])

  // 预览窗口模式时「到窗口底」不等于「到最新」；用 ref 给 scroll 监听读取
  const hiddenAfterRef = useRef(hiddenAfter)
  hiddenAfterRef.current = hiddenAfter
  const windowStartRef = useRef<number | null>(windowStart)
  windowStartRef.current = windowStart

  // 悬浮球等外部入口请求回到最新；用事件避免把滚动状态提升到全局 store。
  useEffect(() => {
    const onLatest = () => scrollToLatest()
    window.addEventListener('yejian:scroll-latest', onLatest)
    return () => window.removeEventListener('yejian:scroll-latest', onLatest)
  }, [scrollToLatest])

  // 双击空白处回到第一条；双击文字/按钮时不打断选择与操作。
  const onDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    if (
      target.closest('button,a,input,textarea,select,img,video,[contenteditable="true"]') ||
      window.getSelection()?.toString()
    ) {
      return
    }
    const element = scrollRef.current
    if (!element) {
      return
    }
    element.scrollTo({ top: 0, behavior: 'smooth' })
  }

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
      // 旧消息窗口模式下，滚到窗口底不代表到了最新（后面还有内容不能算「跟随底部」）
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
  const onMessageClick = (event: ReactMouseEvent<HTMLDivElement>, messageId: string) => {
    const target = event.target as HTMLElement
    if (target.closest('button, a, input, textarea, select, [role="button"], [role="menu"], [role="listbox"]')) {
      return
    }
    useMessageSelection.getState().toggle(messageId)
  }

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={isMobile ? undefined : scrollRef} data-message-scroll className={styles.container} onDoubleClick={onDoubleClick}>
        <div ref={isMobile ? scrollRef : undefined} data-message-scroll className={styles.scroll} onDoubleClick={onDoubleClick}>
          <div ref={contentRef} className={styles.column}>
            {!selecting && messages.length > 0 ? (
              <div className={styles.selectEntry}>
                <Button size="s" variant="outlined" onClick={() => useMessageSelection.getState().start()}>
                  {t('selectMessages')}
                </Button>
              </div>
            ) : null}
            {selecting ? (
              <div className={styles.selectionBar} role="toolbar" aria-label={t('selectMessages')}>
                <Button size="s" variant="outlined" onClick={stopSelection}>
                  {t('selectionExit')}
                </Button>
                <span className={styles.selectionCount}>
                  {t('selectionSelectedCount', { count: selectedIds.length })}
                </span>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => useMessageSelection.getState().selectAll(messages.map((item) => item.id))}
                >
                  {t('selectionSelectAll')}
                </Button>
                <Button
                  size="s"
                  variant="primary"
                  disabled={selectedIds.length === 0}
                  onClick={() => setExportOpen(true)}
                >
                  {t('selectionExportTitle')}
                </Button>
              </div>
            ) : null}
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
              const cardId = user
                ? undefined
                : message.cardId ?? (session.groupCardIds?.length ? null : sessionCardId)
              return (
                <div
                  key={message.id}
                  data-message-id={message.id}
                  className={clsx(
                    styles.row,
                    user && styles.userRow,
                    searchHitId === message.id && styles.searchHit,
                    selecting && styles.rowSelecting,
                    selecting && selectedSet.has(message.id) && styles.rowSelected
                  )}
                  onClick={selecting ? (event) => onMessageClick(event, message.id) : undefined}
                >
                  {selecting ? (
                    <span className={clsx(styles.selectMark, selectedSet.has(message.id) && styles.selectMarkOn)}>
                      {selectedSet.has(message.id) ? '✓' : ''}
                    </span>
                  ) : null}
                  <MessageAvatar
                    role={user ? 'user' : 'assistant'}
                    cardId={cardId}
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
        {footer?.({
          showToLatest: !atBottom && messages.length > 0,
          scrollToLatest,
        })}
        {exportOpen ? (
          <SelectionExportDialog
            session={session}
            ids={selectedIds}
            onClose={() => setExportOpen(false)}
          />
        ) : null}
      </div>
    </ScrollToBottomContext.Provider>
  )
}
