import clsx from 'clsx'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  IconGlobeLanguageOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconChevronDownOutline14,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import {
  setSearch,
  setThinking,
  setThinkingEffort,
  useSettings,
} from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import { sendMessage, stopReply, useChatStore } from '../../services/chat/store.js'
import {
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  retryDraftAttachment,
  setDraftText,
  useDrafts,
} from '../../services/chat/drafts.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { IconButton } from '../base/IconButton.js'
import { Button } from '../base/Button.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureApiKey, openSettings } from '../settings/settingsDialogState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { recordDiagnostic } from '../../services/diagnostics.js'
import { Modal } from '../base/Modal.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { ModelPicker } from './ModelPicker.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate } from '../../i18n/index.js'
import styles from './ChatInput.module.css'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const ChatInput = memo(function ChatInput({ sessionId }: { sessionId: string | null }) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return <Input key={sessionId === null ? 'new' : `session:${sessionId}`} sessionId={sessionId} />
})

const Input = ({ sessionId }: { sessionId: string | null }) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(sessionId) ?? EMPTY_DRAFT)
  const { text, attachments } = draft
  const setText = (value: string) => setDraftText(sessionId, value)
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useChatStore(
    (state) => sessionId !== null && Object.hasOwn(state.streaming, sessionId)
  )
  const thinking = useSettings((state) => state.thinking)
  const model = useSettings((state) => state.model)
  const thinkingEffort = useSettings((state) => state.thinkingEffort)
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [modelPickerOpen, setModelPickerOpen] = useState(false)
  const importingHistory = useChatStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const search = useSettings((state) => state.search)
  const modelLabel =
    model === 'deepseek-v4-pro'
      ? 'V4 Pro'
      : model === 'deepseek-flash'
        ? 'Flash'
        : model.length > 10
          ? model.slice(0, 10) + '…'
          : model
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const acceptFiles = (files: File[]) => {
    if (files.length === 0 || useChatStore.getState().importingHistory || !ensureApiKey()) {
      return
    }
    // 上传会立即产生解析/存储费用；V4 Pro 不支持附件，先拦住，避免白传一轮。
    if (useSettings.getState().model === 'deepseek-v4-pro') {
      showToast(t('modelNoAttachment'))
      return
    }
    const error = addDraftFiles(sessionId, files, useSettings.getState().apiKey ?? '')
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory && ensureApiKey()) {
        retryDraftAttachment(sessionId, id, useSettings.getState().apiKey ?? '')
      }
    },
    [sessionId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useChatStore.getState().importingHistory) {
        removeDraftAttachment(sessionId, id)
      }
    },
    [sessionId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput((transcript) => {
    const textarea = textareaRef.current
    const current = getDraft(sessionId).text
    const start = textarea?.selectionStart ?? current.length
    const end = textarea?.selectionEnd ?? current.length
    setText(current.slice(0, start) + transcript + current.slice(end))
    requestAnimationFrame(() => {
      textarea?.focus({ preventScroll: true })
      textarea?.setSelectionRange(start + transcript.length, start + transcript.length)
    })
  })

  // 欢迎页导入后会话 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useChatStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && voice.status === 'idle' && draftReady

  const send = () => {
    if (model === 'deepseek-v4-pro' && attachments.length > 0) {
      showToast(t('modelNoAttachment'))
      return
    }
    if (useChatStore.getState().importingHistory) {
      showToast(t('sendBlockedImporting'))
      recordDiagnostic('info', 'send-blocked reason=importing')
      return
    }
    if (voice.status !== 'idle') {
      showToast(t('sendBlockedVoice'))
      recordDiagnostic('info', `send-blocked reason=voice status=${voice.status}`)
      return
    }
    if (!prepareDraftMessage(getDraft(sessionId), useUploads.getState().tasks)) {
      const tasks = useUploads.getState().tasks
      const pending = attachments.filter((a) => tasks[a.id]?.status === 'uploading').length
      const failed = attachments.filter((a) => tasks[a.id]?.status === 'error').length
      const missing = attachments.filter((a) => !tasks[a.id]).length
      showToast(t('sendBlockedAttachments'))
      recordDiagnostic(
        'info',
        `send-blocked reason=attachments pending=${pending} failed=${failed} missing=${missing} total=${attachments.length}`
      )
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (!ensureApiKey()) {
      return
    }
    if (!sendMessage(sessionId)) {
      const st = useChatStore.getState()
      showToast(t('sendBlockedNotReady'))
      recordDiagnostic(
        'info',
        `send-blocked reason=sendmessage-false ready=${st.ready} streaming=${sessionId ? Object.hasOwn(st.streaming, sessionId) : false}`
      )
      return
    }
    stopReadAloud()
    // 发送后保持输入框焦点：移动端键盘不收起，按钮也不会因为 focusout 引起布局跳动。
    textareaRef.current?.focus({ preventScroll: true })
  }

  return (
    <div
      data-yj-surface="composer"
      className={clsx(styles.wrapper, sessionId === null ? styles.home : styles.session)}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          textareaRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      <div className={styles.textareaWrapper}>
        <textarea
          ref={textareaRef}
          className={clsx(styles.textarea, recording && isMobile && styles.textareaHidden)}
          placeholder={t('chatInputPlaceholderChat')}
          rows={2}
          // 移动端不自动聚焦，避免一打开就弹出键盘
          autoFocus={!isMobile}
          disabled={importingHistory}
          value={text}
          onChange={(event) => setText(event.target.value)}
          enterKeyHint="enter"
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
              return
            }
            // 手动插入换行，不依赖浏览器/输入法的默认行为，也阻止任何快捷发送。
            event.preventDefault()
            event.stopPropagation()
            const textarea = event.currentTarget
            const start = textarea.selectionStart
            const end = textarea.selectionEnd
            setText(`${text.slice(0, start)}\n${text.slice(end)}`)
            requestAnimationFrame(() => {
              textarea.selectionStart = start + 1
              textarea.selectionEnd = start + 1
            })
          }}
          onMouseDown={(event) => {
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
            }
          }}
        />
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
        <div className={styles.mirror} aria-hidden>
          {`${text}\n`}
        </div>
      </div>
      <div className={styles.functionRow}>
        {isMobile ? (
          <button
            type="button"
            className={styles.optionsButton}
            aria-label={t('composerOptionsTitle')}
            onClick={() => setOptionsOpen(true)}
          >
            <span>{modelLabel}</span>
            <IconChevronDownOutline14 />
            {thinking || search ? <span className={styles.optionsDot} /> : null}
          </button>
        ) : (
          <div className={styles.toggles}>
            <button
              type="button"
              className={styles.toggle}
              aria-label={`${t('settingsModel')}：${modelLabel}`}
              onClick={() => setModelPickerOpen(true)}
            >
              <span className={styles.toggleLabel}>{modelLabel}</span>
            </button>
            <Tooltip content={t('deactivatedThinkTooltip')}>
              <button
                type="button"
                className={clsx(styles.toggle, thinking && styles.selected)}
                aria-label={t('thinkingSwitch')}
                aria-pressed={thinking}
                onClick={() => setThinking(!thinking)}
              >
                <IconThinkOutline14 />
                <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
              </button>
            </Tooltip>
            <Tooltip content={t('deactivatedSearchTooltip')}>
              <button
                type="button"
                className={clsx(styles.toggle, search && styles.selected)}
                aria-label={t('search')}
                aria-pressed={search}
                onClick={() => setSearch(!search)}
              >
                <IconGlobeLanguageOutline14 />
                <span className={styles.toggleLabel}>{t('search')}</span>
              </button>
            </Tooltip>
          </div>
        )}
        <div className={styles.right}>
          <VoiceButton
            status={voice.status}
            disabled={!voice.available}
            seconds={voice.seconds}
            onClick={() => {
              if (
                voice.status !== 'idle' ||
                (!useChatStore.getState().importingHistory && ensureApiKey())
              ) {
                void voice.toggle()
              }
            }}
          />
          <IconButton
            size="m"
            tone="primary"
            icon={<IconPaperclipOutline16 />}
            tooltip={t('uploadFile')}
            disabled={importingHistory}
            onClick={() => ensureApiKey() && fileInputRef.current?.click()}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(event) => {
              acceptFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {streaming && sessionId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('chatInputStopButtonTooltip')}
              onClick={() => {
                stopReadAloud()
                stopReply(sessionId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              onPointerDown={(event) => {
                // 只保持输入框焦点，阻止键盘收起导致按钮移动；发送必须等到 click，
                // 否则 pointerdown 后按钮会立刻变成「停止」，同一次点击可能把流停掉。
                event.preventDefault()
              }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {dragging ? <DragMask /> : null}
      {isMobile && optionsOpen ? (
        <Modal
          title={t('composerOptionsTitle')}
          closable
          onClose={() => setOptionsOpen(false)}
          className={styles.optionsModal}
          footer={
            <Button variant="outlined" size="m" onClick={() => setOptionsOpen(false)}>
              {t('composerDone')}
            </Button>
          }
        >
          <div className={styles.optionGroup}>
            <span className={styles.optionLabel}>{t('composerModel')}</span>
            <button
              type="button"
              className={styles.optionChoice}
              onClick={() => {
                setOptionsOpen(false)
                setModelPickerOpen(true)
              }}
            >
              {modelLabel}
            </button>
          </div>
          <button
            type="button"
            className={clsx(styles.optionToggle, thinking && styles.optionToggleOn)}
            onClick={() => setThinking(!thinking)}
          >
            <IconThinkOutline14 />
            <span>{t('thinkingSwitch')}</span>
            <b>{thinking ? t('composerOn') : t('composerOff')}</b>
          </button>
          <button
            type="button"
            className={clsx(styles.optionToggle, search && styles.optionToggleOn)}
            onClick={() => setSearch(!search)}
          >
            <IconGlobeLanguageOutline14 />
            <span>{t('search')}</span>
            <b>{search ? t('composerOn') : t('composerOff')}</b>
          </button>
          {thinking ? (
            <div className={styles.effort}>
              <div className={styles.effortTop}>
                <span>{t('settingsThinkingEffort')}</span>
                <b>
                  {thinkingEffort === 'low'
                    ? t('settingsThinkingLow')
                    : thinkingEffort === 'high'
                      ? t('settingsThinkingHigh')
                      : t('settingsThinkingMax')}
                </b>
              </div>
              <input
                className={styles.effortRange}
                type="range"
                min={0}
                max={2}
                step={1}
                value={thinkingEffort === 'low' ? 0 : thinkingEffort === 'high' ? 1 : 2}
                aria-label={t('settingsThinkingEffort')}
                onChange={(event) =>
                  setThinkingEffort((['low', 'high', 'max'] as const)[Number(event.target.value)])
                }
              />
              <div className={styles.effortTicks}>
                <span>{t('settingsThinkingLow')}</span>
                <span>{t('settingsThinkingHigh')}</span>
                <span>{t('settingsThinkingMax')}</span>
              </div>
            </div>
          ) : null}
          <button
            type="button"
            className={styles.optionMore}
            onClick={() => {
              setOptionsOpen(false)
              openSettings('general')
            }}
          >
            {t('composerMore')}
          </button>
        </Modal>
      ) : null}
      <ModelPicker open={modelPickerOpen} onClose={() => setModelPickerOpen(false)} />
    </div>
  )
}
