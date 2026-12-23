import { useTranslate } from '../../i18n/index.js'
import clsx from 'clsx'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  IconBranchOutline16,
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconEditOutline16,
  IconPinOutline16,
  IconSelectOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import {
  addMemoryNote,
  editMessage,
  editUserTextInPlace,
  forkSession,
  removeMessageFile,
  removeMessageImages,
  retryUpload,
  deleteMessage,
  undoLastMessageDelete,
  undoForkSession,
} from '../../services/chat/store.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import type { UserMessage as UserMessageType } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { IconButton } from '../base/IconButton.js'
import { ensureApiKey } from '../settings/settingsDialogState.js'
import {
  BranchSwitcher,
  type MessageVersions,
  type SelectMessageVersion,
} from './BranchSwitcher.js'
import { MessageFile } from './MessageFile.js'
import { useMessageEditing } from './messageEditing.js'
import { CopyButton } from './CopyButton.js'
import { startMessageSelection } from './selectionState.js'
import styles from './UserMessage.module.css'

export const UserMessage = memo(function UserMessage({
  sessionId,
  message,
  retryUploadId,
  isFirst,
  isLast,
  busy,
  versions,
  onSelectVersion,
}: {
  sessionId: string
  message: UserMessageType
  /** 回答因补传附件失败可重试时为该回答 id */
  retryUploadId: string | null
  isFirst: boolean
  isLast: boolean
  busy: boolean
  versions: MessageVersions
  onSelectVersion: SelectMessageVersion
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const editingKey = `${sessionId}:${message.id}`
  const [actionsOpen, setActionsOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteMode, setDeleteMode] = useState<'round' | 'only' | 'subtree'>('round')
  const [draft, setDraft] = useState(message.content)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const canSend = !busy && (draft.trim() !== '' || message.files.length > 0)

  useEffect(() => {
    if (editing) {
      useMessageEditing.getState().begin(editingKey)
    } else {
      useMessageEditing.getState().end(editingKey)
    }
    return () => useMessageEditing.getState().end(editingKey)
  }, [editing, editingKey])

  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (editing && textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 202)}px`
    }
  }, [editing, draft])

  const sendEdit = () => {
    if (canSend && ensureApiKey() && editMessage(sessionId, message.id, draft.trim())) {
      stopReadAloud()
      setEditing(false)
    }
  }

  return (
    <div className={clsx(styles.container, isFirst && styles.isFirst)}>
      {message.files.length > 0 ? (
        <div
          className={clsx(
            styles.files,
            message.files.some((file) => !file.isImage) && styles.filesWithDocuments
          )}
        >
          {message.files.map((file) => (
            <MessageFile
              key={file.id}
              file={file}
              onRetry={retryUploadId ? () => retryUpload(sessionId, retryUploadId) : null}
              onRemove={() => {
                if (removeMessageFile(sessionId, message.id, file.id)) {
                  showToast({ key: 'attachmentRemoved' })
                }
              }}
            />
          ))}
        </div>
      ) : null}
      {editing ? (
        <div className={styles.editor}>
          <textarea
            ref={textareaRef}
            className={styles.textarea}
            aria-label={t('editMessage')}
            autoFocus
            rows={1}
            value={draft}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setEditing(false)
                return
              }
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
                return
              }
              event.preventDefault()
              event.stopPropagation()
              const textarea = event.currentTarget
              const start = textarea.selectionStart
              const end = textarea.selectionEnd
              setDraft(`${draft.slice(0, start)}\n${draft.slice(end)}`)
              requestAnimationFrame(() => {
                textarea.selectionStart = start + 1
                textarea.selectionEnd = start + 1
              })
            }}
          />
          <div className={styles.editorActions}>
            <Button size="s" variant="outlined" onClick={() => setEditing(false)}>
              {t('cancel')}
            </Button>
            <Button
              size="s"
              variant="outlined"
              disabled={!canSend}
              onClick={() => {
                if (editUserTextInPlace(sessionId, message.id, draft.trim())) {
                  setEditing(false)
                }
              }}
            >
              {t('saveOnly')}
            </Button>
            <Button size="s" disabled={!canSend} onClick={sendEdit}>
              {t('send')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          {message.content ? <div className={styles.bubble}>{message.content}</div> : null}
          <div className={styles.bottom}>
            <div className={clsx(styles.actions, isLast && styles.alwaysShow)}>
              <IconButton
                icon={actionsOpen ? <IconChevronDownOutline14 /> : <IconChevronRightOutline14 />}
                tooltip={actionsOpen ? t('collapseActions') : t('expandActions')}
                tooltipPlacement="bottom"
                aria-label={actionsOpen ? t('collapseActions') : t('expandActions')}
                onClick={() => setActionsOpen((value) => !value)}
              />
              {actionsOpen && message.content ? (
                <IconButton
                  icon={<IconPinOutline16 />}
                  tooltip={t('memoryRemember')}
                  tooltipPlacement="bottom"
                  onClick={() => {
                    addMemoryNote(sessionId, `用户偏好：${message.content.trim()}`)
                    showToast(t('memoryRemembered'))
                  }}
                />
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
                disabled={busy}
                onClick={() => {
                  setDraft(message.content)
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
                    setDeleteMode('round')
                    setDeleteOpen(true)
                  }}
                />
              ) : null}
              {actionsOpen && message.files.some((file) => file.isImage) ? (
                <IconButton
                  icon={<IconTrashOutline16 />}
                  tooltip={t('removeMessageImages')}
                  tooltipPlacement="bottom"
                  disabled={busy}
                  onClick={() => {
                    if (removeMessageImages(sessionId, message.id)) {
                      showToast(t('messageImagesRemoved'))
                    }
                  }}
                />
              ) : null}
              {message.content ? <CopyButton text={message.content} /> : null}
            </div>
            <BranchSwitcher versions={versions} disabled={busy} onSelect={onSelectVersion} />
          </div>
        </>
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
          <p className={styles.deleteHint}>{t('deleteUserMessageDescription')}</p>
          <div className={styles.deleteOptions}>
            <label className={styles.deleteOption}>
              <input
                type="radio"
                checked={deleteMode === 'round'}
                onChange={() => setDeleteMode('round')}
              />
              {t('deleteThisRound')}
            </label>
            <label className={styles.deleteOption}>
              <input
                type="radio"
                checked={deleteMode === 'only'}
                onChange={() => setDeleteMode('only')}
              />
              {t('deleteOnlyThis')}
            </label>
            {deleteMode === 'only' ? (
              <span className={styles.deleteNote}>{t('deleteOnlyUserHint')}</span>
            ) : null}
            <label className={styles.deleteOption}>
              <input
                type="radio"
                checked={deleteMode === 'subtree'}
                onChange={() => setDeleteMode('subtree')}
              />
              {t('deleteSubtree')}
            </label>
          </div>
        </Modal>
      ) : null}
    </div>
  )
})
