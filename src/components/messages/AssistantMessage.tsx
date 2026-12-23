import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useState } from 'react'
import {
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconEditOutline16,
  IconRefreshOutline16,
  IconSelectOutline16,
  IconTrashOutline16,
  IconWarningOutline16,
} from '../base/icons.js'
import { describeReply } from '../../services/chat/describe.js'
import { countContentChars, replyTargetRange } from '../../services/chat/replyTarget.js'
import { canContinueReply } from '../../services/chat/reply.js'
import {
  continueReply,
  deleteMessage,
  undoLastMessageDelete,
  editReplyText,
  regenerateReply,
  useChatStore,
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
import { PluginStatusBar } from './PluginStatusBar.js'
import { useReplyView } from './useReplyView.js'
import { startMessageSelection } from './selectionState.js'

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
  const sessionTarget = useChatStore(
    (state) => state.sessionCache[sessionId]?.replyMinChars as number | undefined
  )
  // 只有显式设置过目标才提示「字数不足」；默认只保证下限，不判短
  const replyMinChars = sessionTarget ?? 0
  const officialDeepSeek = useSettings((state) => {
    const card = state.apiCards.find((item) => item.id === state.activeCardId) ?? state.apiCards[0]
    return Boolean(card && !card.origin && card.provider === 'deepseek')
  })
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
  const showChars = useSettings((state) => state.appearance.showMessageChars)
  const assistantBubble = useSettings((state) => state.appearance.assistantBubble)
  const usage = streaming || !showUsage ? null : getUsageStats(message)
  // 安全拒绝：已下发的思考与正文按协议丢弃，只显示模板答复。
  const refused = message.stopReason === 'refusal'
  const answer = refused ? null : view.answer
  const responseText = [answer?.text, notice?.presentation === 'response' ? notice.text : null]
    .filter(Boolean)
    .join('\n\n')
  const copyText = responseText || notice?.text
  const answerChars = responseText ? responseText.replace(/\s+/g, '').length : 0
  const waiting = streaming && view.steps.length === 0 && !view.answer && !message.thinking
  const summaryEntry = `${message.id}-summary`
  // 多版本时把切换器常驻在回复上方，滚动到下面几轮也还能随时切回任意一版。
  // 注意：安全拒绝（refused）也必须显示切换条，否则用户切到拒绝版后会被困住、无法切回其他版本。
  const showVersionBar = !streaming && versions.ids.length > 1
  // ReplyArea 没有思考/工具步骤时自己返回 null；先算出来，避免气泡里出现一块空壳。
  const showReplyArea = view.steps.length > 0 || (Boolean(message.thinking) && streaming)
  // 模板答复按正文样式展示，属于「回答正文」的一部分。
  const templateText = notice?.presentation === 'response' ? notice.text : null
  // 对方气泡只包回答正文这一层：思考/搜索时间线 + 回答正文（含模板答复）。
  // 角色名、版本切换条、编辑器、等待点、提示、操作菜单都留在气泡外。
  const answerBody = (
    <>
      {refused ? null : (
        <ReplyArea
          message={message}
          view={view}
          streaming={streaming}
          hasResponse={!!responseText}
        />
      )}
      {editing ? null : answer ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={answer.markdown}
          loading={streaming}
          cacheKey={message.id}
          disableLink={false}
          sources={view.sources}
        />
      ) : null}
      {templateText ? (
        <Markdown
          className="ds-assistant-message-main-content"
          content={templateText}
          loading={false}
          cacheKey={`${message.id}-template`}
          disableLink={false}
        />
      ) : null}
    </>
  )
  const showAnswerBubble =
    assistantBubble &&
    ((!refused && (showReplyArea || (!editing && Boolean(answer)))) || Boolean(templateText))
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
      {showAnswerBubble ? <div className={styles.bubble}>{answerBody}</div> : answerBody}
      {!editing ? <PluginStatusBar sessionId={sessionId} /> : null}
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
      ) : null}
      {waiting ? (
        <div className={styles.waiting}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={styles.waitingDot} />
          ))}
        </div>
      ) : null}
      {notice?.presentation === 'response' ? null : notice ? (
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
                {officialDeepSeek ? (
                  <a
                    className={styles.noticeAction}
                    href={TOP_UP_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t('topUp')}
                  </a>
                ) : (
                  <button
                    type="button"
                    className={styles.noticeAction}
                    onClick={() => openSettings('api')}
                  >
                    {t('topUpAtProvider')}
                  </button>
                )}
              </>
            ) : null}
          </span>
        </div>
      ) : null}
      {usage || (!streaming && showChars && answerChars > 0) ? (
        <div className={styles.usage} title={t('messageUsageTitle')}>
          {[
            !streaming && showChars && answerChars > 0
              ? t('messageUsageChars', { count: answerChars })
              : null,
            usage ? t('messageUsageTokens', { tokens: fmtTokens(usage.total) }) : null,
            usage?.cacheHit === null
              ? null
              : usage
                ? t('messageUsageCache', { percent: usage.cacheHit })
                : null,
            usage?.cost === null
              ? null
              : usage
                ? t('messageUsageCost', { cost: fmtCost(usage.cost) })
                : null,
          ]
            .filter(Boolean)
            .join(' · ')}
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
                icon={<IconSelectOutline16 />}
                tooltip={t('selectMessages')}
                tooltipPlacement="bottom"
                disabled={busy}
                onClick={() => {
                  setActionsOpen(false)
                  startMessageSelection(message.id)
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
      {isLast &&
      replyMinChars > 0 &&
      !streaming &&
      message.status === 'done' &&
      countContentChars(responseText) < replyTargetRange(replyMinChars).min ? (
        <div className={styles.lengthNotice}>
          <span>
            {t('replyLengthShortHint', {
              current: countContentChars(responseText),
              target: replyMinChars,
            })}
          </span>
          <Button
            variant="outlined"
            size="s"
            disabled={busy}
            onClick={() => {
              stopReadAloud()
              continueReply(sessionId, message.id, true)
            }}
          >
            {t('continueGenerating')}
          </Button>
        </div>
      ) : null}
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
                    showToast(
                      { key: 'deleteMessageDone' },
                      {
                        action: {
                          label: { key: 'undo' },
                          onClick: () => {
                            if (undoLastMessageDelete(sessionId)) {
                              showToast({ key: 'undoDone' })
                            }
                          },
                        },
                      }
                    )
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
