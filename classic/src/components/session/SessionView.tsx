import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { ScrollToLatestButton } from '../messages/ScrollToLatestButton.js'
import { MobileHeader } from './MobileHeader.js'
import { ContextMeter } from '../memory/ContextMeter.js'
import { AUTO_MEMORY_HINT_TOKENS, contextPercent, getContextUsage } from '../../services/chat/context.js'
import { showToast } from '../base/toastState.js'
import { useSettings } from '../../services/settings.js'
import { useMessageEditing } from '../messages/messageEditing.js'

import { MemoryPanel } from '../memory/MemoryPanel.js'
import { PromptPreviewPanel } from './PromptPreviewPanel.js'
import { PersonaChip } from '../cards/PersonaChip.js'
import { UserPersonaChip } from '../personas/UserPersonaChip.js'
import { WorldbookChip } from '../worldbook/WorldbookChip.js'
import { AuthorNoteChip } from './AuthorNoteChip.js'
import { ReplyLengthChip } from './ReplyLengthChip.js'
import { SessionInfoChip } from './SessionInfoChip.js'
import styles from './SessionView.module.css'

/** 会话页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const SessionView = ({
  session,
  streaming,
  siderCollapsed,
}: {
  session: Session
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const editingMessage = useMessageEditing((state) => state.ids.size > 0)
  const usage = getContextUsage(session)
  const autoMemory = useSettings((state) => state.autoMemory)
  // 不再后台静默整理：到 55% 时每个会话只轻提示一次，整理时机交给用户/发送前兜底。
  const hintedSession = useRef<string | null>(null)
  useEffect(() => {
    // 自动整理开着时由后台处理；关着时才提示一次，让用户自己决定。
    if (autoMemory || streaming || usage.usedTokens < AUTO_MEMORY_HINT_TOKENS) {
      return
    }
    if (hintedSession.current === session.id) {
      return
    }
    hintedSession.current = session.id
    showToast(
      { key: 'contextSuggestCompact', params: { percent: contextPercent(usage) } },
      { durationMs: 6000 }
    )
  }, [autoMemory, session.id, streaming, usage])
  const title = session.title || t('untitledChat')
  const scrollToFirst = () => {
    document.querySelectorAll<HTMLElement>('[data-message-scroll]').forEach((element) => {
      element.scrollTo({ top: 0, behavior: 'smooth' })
    })
  }
  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader
          title={title}
          identity={<SessionInfoChip session={session} />}
          worldbook={<WorldbookChip session={session} />}
          context={<ContextMeter session={session} />}
          onDoubleClick={scrollToFirst}
        />
      ) : (
        <div className={styles.header} onDoubleClick={scrollToFirst}>
          <div className={styles.titleRow}>
            <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
              {title}
            </div>
            <PersonaChip session={session} />
            <UserPersonaChip />
            <WorldbookChip session={session} />
            <AuthorNoteChip session={session} />
            <ReplyLengthChip session={session} />
          </div>
          <ContextMeter session={session} />
        </div>
      )}
      <MessageList
        session={session}
        streaming={streaming}
        footer={
          editingMessage
            ? undefined
            : ({ showToLatest, scrollToLatest }) => (
                <div className={styles.inputContainer}>
                  {showToLatest ? <ScrollToLatestButton onClick={scrollToLatest} /> : null}
                  <ChatInput sessionId={session.id} />
                  <div className={styles.caveat}>{t('contentCaveat')}</div>
                </div>
              )
        }
      />
      <MemoryPanel session={session} />
      <PromptPreviewPanel session={session} />
    </div>
  )
}
