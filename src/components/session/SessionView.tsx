import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { Session } from '../../services/chat/types.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import { ScrollToLatestButton } from '../messages/ScrollToLatestButton.js'
import { MobileHeader } from './MobileHeader.js'
import { ModeBadge } from './ModeBadge.js'
import { ContextMeter } from '../memory/ContextMeter.js'
import { CONTEXT_WARN_RATIO, contextPercent, getContextUsage } from '../../services/chat/context.js'
import { openMemoryPanel } from '../memory/memoryUi.js'
import { IconButton } from '../base/IconButton.js'
import { Button } from '../base/Button.js'
import { IconBookOutline20, IconEditOutline16 } from '../base/icons.js'
import { WriteReader } from '../write/WriteReader.js'
import { WriteWorkspace } from '../write/WriteWorkspace.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { WorldProgress } from '../world/WorldProgress.js'
import { WorldStatusBar } from '../world/WorldStatusBar.js'
import { WorldOpening } from '../world/WorldOpening.js'
import { ModePill } from './ModePill.js'
import { leaveSession } from '../../services/chat/store.js'
import { setDefaultMode } from '../../services/settings.js'
import { useMessageEditing } from '../messages/messageEditing.js'

import { MemoryPanel } from '../memory/MemoryPanel.js'
import { PersonaChip } from '../cards/PersonaChip.js'
import { UserPersonaChip } from '../personas/UserPersonaChip.js'
import { WorldbookChip } from '../worldbook/WorldbookChip.js'
import { PluginsChip } from './PluginsChip.js'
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
  const nearLimit = usage.ratio >= CONTEXT_WARN_RATIO
  // 不要一打开老会话就弹整理提醒：用户发过消息后才提示，且可手动关掉
  const [chipsExpanded, setChipsExpanded] = useState(false)
  const [structureOpen, setStructureOpen] = useState(false)
  const [workspaceOpen, setWorkspaceOpen] = useState(false)
  const [workspaceBusy, setWorkspaceBusy] = useState(false)
  const [contextWarnDismissed, setContextWarnDismissed] = useState(false)
  const [hasInteracted, setHasInteracted] = useState(false)
  useEffect(() => {
    if (streaming) {
      setHasInteracted(true)
    }
  }, [streaming])
  useEffect(() => {
    setStructureOpen(false)
  }, [session.id])
  const showContextWarn = nearLimit && !streaming && hasInteracted && !contextWarnDismissed
  const title = session.title || t('untitledChat')
  const scrollToFirst = () => {
    document.querySelectorAll<HTMLElement>('[data-message-scroll]').forEach((element) => {
      element.scrollTo({ top: 0, behavior: 'smooth' })
    })
  }
  const toggleWorkspace = () => {
    if (workspaceOpen) {
      setWorkspaceOpen(false)
      return
    }
    const projectId = session.writeProjectId
    if (!projectId) {
      return
    }
    setWorkspaceBusy(true)
    void useWriteStore
      .getState()
      .openProject(projectId)
      .then(() => setWorkspaceOpen(true))
      .finally(() => setWorkspaceBusy(false))
  }

  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader
          title={title}
          identity={<SessionInfoChip session={session} />}
          context={
            !session.mode || session.mode === 'chat' ? <ContextMeter session={session} /> : undefined
          }
          mode={<ModeBadge session={session} />}
          structure={
            session.mode === 'world' || session.mode === 'write' ? (
              <>
                {session.mode === 'write' ? (
                  <IconButton
                    icon={<IconEditOutline16 />}
                    aria-label={t('writeWorkspace')}
                    onClick={toggleWorkspace}
                  />
                ) : null}
                <IconButton
                  icon={<IconBookOutline20 />}
                  aria-label={session.mode === 'write' ? t('modeReader') : t('modeProgress')}
                  onClick={() => setStructureOpen((value) => !value)}
                />
              </>
            ) : null
          }
          onDoubleClick={scrollToFirst}
        />
      ) : (
        <div className={styles.header} onDoubleClick={scrollToFirst}>
          <div className={styles.titleRow}>
            <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
              {title}
            </div>
            {session.groupCardIds && session.groupCardIds.length > 1 ? (
              <span className={styles.groupBadge}>{t('cardsGroupChat')}</span>
            ) : null}
            {!session.mode || session.mode === 'chat' ? (
              <>
                <div className={styles.chipBar}>
                  <PersonaChip session={session} />
                  <UserPersonaChip />
                  <ReplyLengthChip session={session} />
                  <div className={clsx(styles.chipMore, chipsExpanded && styles.chipMoreExpanded)}>
                    <WorldbookChip session={session} />
                    <AuthorNoteChip session={session} />
                    <PluginsChip session={session} />
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.chipToggle}
                  onClick={() => setChipsExpanded((value) => !value)}
                >
                  {chipsExpanded ? t('sessionChipsLess') : t('sessionChipsMore')}
                </button>
              </>
            ) : null}
          </div>
          <div className={styles.headerActions}>
            {session.mode === 'world' || session.mode === 'write' ? (
              <SessionInfoChip session={session} />
            ) : null}
            {session.mode === 'world' || session.mode === 'write' ? (
              <IconButton
                icon={<IconBookOutline20 />}
                aria-label={session.mode === 'write' ? t('modeReader') : t('modeProgress')}
                onClick={() => setStructureOpen((value) => !value)}
              />
            ) : null}
            {session.mode === 'write' ? (
              <Button
                size="s"
                variant="outlined"
                disabled={workspaceBusy}
                onClick={toggleWorkspace}
              >
                {workspaceOpen ? t('writeBackToChat') : t('writeWorkspace')}
              </Button>
            ) : null}
            {session.mode === 'world' || session.mode === 'write' ? (
              <ModePill
                onClick={() => {
                  setDefaultMode(session.mode as 'world' | 'write')
                  setStructureOpen(false)
                  leaveSession()
                }}
              >
                {session.mode === 'world' ? t('worldLibrary') : t('writeLibrary')}
              </ModePill>
            ) : null}
            <ModeBadge session={session} />
            {!session.mode || session.mode === 'chat' ? <ContextMeter session={session} /> : null}
          </div>
        </div>
      )}
      {workspaceOpen ? (
        <WriteWorkspace embedded onClose={() => setWorkspaceOpen(false)} />
      ) : structureOpen ? (
        session.mode === 'write' ? (
          <WriteReader
            session={session}
            onClose={() => setStructureOpen(false)}
            onBackToChat={() => setStructureOpen(false)}
          />
        ) : (
          <WorldProgress
            session={session}
            onClose={() => setStructureOpen(false)}
            onBackToChat={() => setStructureOpen(false)}
          />
        )
      ) : (
        <>
          {session.mode === 'world' && session.messages.length === 0 ? (
            <WorldOpening session={session} />
          ) : null}
          <MessageList
            session={session}
            streaming={streaming}
            footer={
              editingMessage
                ? undefined
                : ({ showToLatest, scrollToLatest }) => (
                    <div className={styles.inputContainer}>
                      {showToLatest ? <ScrollToLatestButton onClick={scrollToLatest} /> : null}
                      {showContextWarn ? (
                        <div className={styles.contextWarn}>
                          <span>{t('contextWarnText', { percent: contextPercent(usage) })}</span>
                          <button
                            type="button"
                            className={styles.contextWarnAction}
                            onClick={openMemoryPanel}
                          >
                            {t('contextWarnAction')}
                          </button>
                          <button
                            type="button"
                            className={styles.contextWarnClose}
                            aria-label={t('close')}
                            onClick={() => setContextWarnDismissed(true)}
                          >
                            ×
                          </button>
                        </div>
                      ) : null}
                      {session.mode === 'world' ? (
                        <WorldStatusBar
                          session={session}
                          onOpenProgress={() => setStructureOpen(true)}
                        />
                      ) : null}
                      <ChatInput sessionId={session.id} />
                      <div className={styles.caveat}>{t('contentCaveat')}</div>
                    </div>
                  )
            }
          />
        </>
      )}
      {!session.mode || session.mode === 'chat' ? <MemoryPanel session={session} /> : null}
    </div>
  )
}
