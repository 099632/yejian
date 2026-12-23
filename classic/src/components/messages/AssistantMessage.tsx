import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useState } from 'react'
import {
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconEditOutline16,
  IconRefreshOutline16,
  IconTrashOutline16,
  IconWarningOutline16,
} from '../base/icons.js'
import { describeReply } from '../../services/chat/describe.js'
import { canContinueReply } from '../../services/chat/reply.js'
import {
  continueReply,
  deleteMessage,
  editReplyText,
  regenerateReply,
} from '../../services/chat/store.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import type { AssistantMessage as AssistantMessageType } from '../../services/chat/types.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { IconButton } from '../base/IconButton.js'
import { IconBranchOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { Markdown } from '../markdown/Markdown.js'
import { SiteThumbnails } from '../search/SiteLogo.js'
import { toggleSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import { ReadAloudButton } from './ReadAloudButton.js'
import { CopyButton } from './CopyButton.js'
import { fmtCost, fmtTokens, getUsageStats } from '../../services/chat/usage.js'
import { ReplyArea } from './ReplyArea.js'
import { useReplyView } from './useReplyView.js'

import { forkSession, undoForkSession } from '../../services/chat/store.js'
import { useCards } from '../cards/cardsStore.js'
import { useSettings } from '../../services/settings.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import styles from './AssistantMessage.module.css'

const TOP_UP_URL = 'https://platform.deepseek.com/top_up'

export const AssistantMessage = memo(function AssistantMessage({
  sessionId,
  message,
  isLast,
  streaming,
  busy,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: AssistantMessageType
  isLast: boolean
  streaming: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  const cards = useCards((state) => state.cards)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteMode, setDeleteMode] = useState<'subtree' | 'only'>('subtree')
  const card = message.cardId ? cards.find((item) => item.id === message.cardId) : undefined
  const view = useReplyView(message, streaming)
  const panelEntry = useSearchPanel((state) => state.entry)
  const notice = streaming ? null : describeReply(message)
  const showUsage = useSettings((state) => state.appearance.showMessageUsage)
  const showLength = useSettings((state) => state.appearance.showMessageLength)
  const usage = streaming || !showUsage ? null : getUsageStats(message)
  // 安全拒绝：已下发的思考与正文按协议丢弃，只显示模板答复。
  const refused = message.stopReason === 'refusal'
  const answer = refused ? null : view.answer
  const responseText = [answer?.text, notice?.presentation === 'response' ? notice.text : null]
    .filter(Boolean)
    .join('\n\n')
  const characterCount =
    streaming || !showLength
      ? null
      : Array.from((responseText || notice?.text || '').replace(/\s/g, '')).length
  const copyText = responseText || notice?.text
  const waiting = streaming && view.steps.length === 0 && !view.answer && !message.thinking
  const summaryEntry = `${message.id}-summary`
  // 多版本时把切换器常驻在回复上方，滚动到下面几轮也还能随时切回任意一版。
  // 注意：安全拒绝（refused）也必须显示切换条，否则用户切到拒绝版后会被困住、无法切回其他版本。
  const showVersionBar = !streaming && versions.ids.length > 1
  return (
    <div className={styles.message}>
      {card ? <div className={styles.speaker}>{card.name}</div> : null}
      {showVersionBar ? (
        <div className={styles.versionBar}>
          <BranchSwitcher
            versions={versions}
            disabled={busy}
            onSelect={onSelectVersion}
            canCreate={!busy}
            onCreate={() => {
              stopReadAloud()
              regenerateReply(sessionId, message.id)
            }}
          />
        </div>
      ) : null}
      {refused ? null : (
        <ReplyArea
          message={message}
          view={view}
          streaming={streaming}
          hasResponse={!!responseText}
        />
      )}
      {editing ? (
        <div className={styles.editor}>
          <textarea
            className={styles.editorInput}
            rows={8}
            value={draft}
            autoFocus
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className={styles.editorActions}>
            <Button variant="outlined" size="s" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button
              size="s"
              disabled={!draft.trim()}
              onClick={() => {
                if (editReplyText(sessionId, message.id, draft)) {
                  setEditing(false)
                  showToast({ key: 'replyEdited' })
                }
              }}
            >
              {t('save')}
            </Button>
          </div>
        </div>
      ) : answer ? (
        <Markdown
          className={clsx('ds-assistant-message-main-content', styles.replyBubble)}
          content={answer.markdown}
          loading={streaming}
          cacheKey={message.id}
          disableLink={false}
          sources={view.sources}
        />
      ) : null}
      {waiting ? (
        <div className={styles.waiting}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={styles.waitingDot} />
          ))}
        </div>
      ) : null}
      {notice?.presentation === 'response' ? (
        <Markdown
          className={clsx('ds-assistant-message-main-content', styles.replyBubble)}
          content={notice.text}
          loading={false}
          cacheKey={`${message.id}-template`}
          disableLink={false}
        />
      ) : notice ? (
        <div className={styles.notice}>
          <IconWarningOutline16 />
          <span>
            {notice.text}
            {notice.action === 'apiKey' ? (
              <>
                {' '}
                <button
                  type="button"
                  className={styles.noticeAction}
                  onClick={() => openSettings('api')}
                >
                  {t('changeApiKey')}
                </button>
              </>
            ) : null}
            {notice.action === 'topUp' ? (
              <>
                {' '}
                <a
                  className={styles.noticeAction}
                  href={TOP_UP_URL}
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('topUp')}
                </a>
              </>
            ) : null}
          </span>
        </div>
      ) : null}
      {usage || characterCount !== null ? (
        <div className={styles.usage} title={t('messageUsageTitle')}>
          {usage
            ? [
                t('messageUsageTokens', { tokens: fmtTokens(usage.total) }),
                usage.cacheHit === null
                  ? t('messageUsageCacheUnknown')
                  : t('messageUsageCache', { percent: usage.cacheHit }),
                usage.cost === null
                  ? t('messageUsageCostUnknown')
                  : t('messageUsageCost', { cost: fmtCost(usage.cost) }),
              ].join(' · ')
            : null}
          {usage && characterCount !== null ? ' · ' : null}
          {characterCount !== null ? t('messageLength', { count: characterCount }) : null}
        </div>
      ) : null}
      {!streaming && !refused && view.searchResults.length > 0 ? (
        <div
          className={clsx(styles.summary, panelEntry === summaryEntry && styles.summaryActive)}
          onClick={() => toggleSearchPanel(summaryEntry, view.searchResults)}
        >
          <SiteThumbnails sources={view.searchResults} />
          <span>
            {t(
              view.searchResults.length === 1 ? 'messageSearchSummary' : 'messageSearchSummaries',
              { count: view.searchResults.length }
            )}
          </span>
        </div>
      ) : null}
      {streaming ? null : (
        <div className={styles.bottom}>
          <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
            {copyText ? <CopyButton text={copyText} /> : null}
            <IconButton
              icon={<IconRefreshOutline16 />}
              tooltip={t('regenerate')}
              tooltipPlacement="bottom"
              aria-label={t('regenerate')}
              disabled={busy || refused}
              onClick={() => {
                stopReadAloud()
                regenerateReply(sessionId, message.id)
              }}
            />
            <IconButton
              icon={actionsOpen ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
              tooltip={actionsOpen ? t('collapseActions') : t('expandActions')}
              tooltipPlacement="bottom"
              aria-label={actionsOpen ? t('collapseActions') : t('expandActions')}
              onClick={() => setActionsOpen((value) => !value)}
            />
            {actionsOpen && responseText && !refused ? (
              <ReadAloudButton messageId={message.id} text={responseText} />
            ) : null}
            {actionsOpen ? (
              <IconButton
                icon={<IconBranchOutline16 />}
                tooltip={t('forkFromHere')}
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => {
                  void forkSession(sessionId, message.id).then((id) => {
                    if (id) {
                      showToast(
                        { key: 'forkCreated' },
                        {
                          action: {
                            label: { key: 'undo' },
                            onClick: () => {
                              void undoForkSession(id, sessionId).then((ok) => {
                                if (ok) {
                                  showToast({ key: 'forkUndone' })
                                }
                              })
                            },
                          },
                        }
                      )
                    }
                  })
                }}
              />
            ) : null}
            {actionsOpen ? (
              <IconButton
                icon={<IconEditOutline16 />}
                tooltip={t('editMessage')}
                tooltipPlacement="bottom"
                disabled={busy || streaming || !responseText}
                onClick={() => {
                  setDraft(responseText)
                  setEditing(true)
                }}
              />
            ) : null}
            {actionsOpen ? (
              <IconButton
                icon={<IconTrashOutline16 />}
                tooltip={t('deleteMessage')}
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => {
                  setDeleteMode('subtree')
                  setDeleteOpen(true)
                }}
              />
            ) : null}
          </div>
          {isLast && canContinueReply(message) ? (
            <Button
              variant="outlined"
              size="s"
              className={styles.continueButton}
              disabled={busy}
              onClick={() => {
                stopReadAloud()
                continueReply(sessionId, message.id)
              }}
            >
              {t('continueGenerating')}
            </Button>
          ) : null}
        </div>
      )}
      {deleteOpen ? (
        <Modal
          title={t('deleteMessageTitle')}
          onClose={() => setDeleteOpen(false)}
          footer={
            <>
              <Button variant="outlined" onClick={() => setDeleteOpen(false)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (deleteMessage(sessionId, message.id, deleteMode)) {
                    showToast({ key: 'deleteMessageDone' })
                  } else {
                    showToast({ key: 'deleteMessageFailed', type: 'error' })
                  }
                  setDeleteOpen(false)
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          <p className={styles.deleteHint}>{t('deleteAssistantDescription')}</p>
          <div className={styles.deleteOptions}>
            <label className={styles.deleteOption}>
              <input
                type="radio"
                checked={deleteMode === 'subtree'}
                onChange={() => setDeleteMode('subtree')}
              />
              {t('deleteSubtree')}
            </label>
            <label className={styles.deleteOption}>
              <input
                type="radio"
                checked={deleteMode === 'only'}
                onChange={() => setDeleteMode('only')}
              />
              {t('deleteOnlyThis')}
            </label>
          </div>
        </Modal>
      ) : null}
    </div>
  )
})
