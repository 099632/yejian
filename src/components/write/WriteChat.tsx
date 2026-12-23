import { useEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { ModeChip } from '../session/ModeChip.js'
import { SiderMenuButton } from '../session/SiderMenuButton.js'
import { KnowledgePanel } from '../knowledge/KnowledgePanel.js'
import { WriteSettingsPanel } from './WriteSettingsPanel.js'
import { WriteWorkspace } from './WriteWorkspace.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { useSettings } from '../../services/settings.js'
import { countWriteChars } from '../../core/write/pipeline.js'
import styles from './WriteChat.module.css'
import writeStyles from './Write.module.css'

/** 执笔对话版：用户说"写什么"，AI 把成品作为回复；章节/成品库放后台 */
export const WriteChat = () => {
  const t = useTranslate()
  const project = useWriteStore((state) => state.activeProject)
  const chapters = useWriteStore((state) => state.chapters)
  const chapter = useWriteStore((state) => state.chapter)
  const draft = useWriteStore((state) => state.draft)
  const streaming = useWriteStore((state) => state.streaming)
  const error = useWriteStore((state) => state.error)
  const addChapter = useWriteStore((state) => state.addChapter)
  const generate = useWriteStore((state) => state.generate)
  const updateProject = useWriteStore((state) => state.updateProject)
  const openChapter = useWriteStore((state) => state.openChapter)
  const closeProject = useWriteStore((state) => state.closeProject)
  const defaultTarget = useSettings((state) => state.write.defaultTargetChars)
  const [input, setInput] = useState('')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [knowledgeOpen, setKnowledgeOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [target, setTarget] = useState(defaultTarget)
  const pending = useRef<string | null>(null)
  const messages = project?.chat ?? []

  // 生成结束 → 把成品作为一条助手回复写进对话
  useEffect(() => {
    if (streaming || !pending.current) {
      return
    }
    const content = chapter?.content ?? draft
    const chapterId = pending.current
    pending.current = null
    if (!project || !content.trim()) {
      return
    }
    void updateProject({
      chat: [
        ...(project.chat ?? []),
        {
          id: `msg-${Date.now().toString(36)}`,
          role: 'assistant',
          text: content,
          createdAt: Date.now(),
          chapterId,
        },
      ],
    })
  }, [streaming, chapter?.content, draft, project, updateProject])

  if (!project) {
    return <div className={writeStyles.empty}>{t('writeLoading')}</div>
  }

  if (editorOpen) {
    return (
      <div className={writeStyles.view}>
        <div className={writeStyles.header}>
          <Button size="s" variant="outlined" onClick={() => setEditorOpen(false)}>
            ← {t('writeBackToChat')}
          </Button>
        </div>
        <WriteWorkspace />
      </div>
    )
  }

  const send = () => {
    const text = input.trim()
    if (!text || streaming) {
      return
    }
    setInput('')
    void (async () => {
      await updateProject({
        chat: [
          ...(project.chat ?? []),
          { id: `msg-${Date.now().toString(36)}`, role: 'user', text, createdAt: Date.now() },
        ],
      })
      await addChapter(target)
      const chaptersAfter = useWriteStore.getState().chapters
      const last = chaptersAfter[chaptersAfter.length - 1]
      pending.current = last?.id ?? null
      await generate('replace')
    })()
  }

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <SiderMenuButton />
        <ModeChip />
        <div className={styles.title}>{project.title}</div>
        <Button size="s" variant="outlined" onClick={() => setLibraryOpen(true)}>
          {t('writeLibrary')}
        </Button>
        <Button size="s" variant="outlined" onClick={closeProject}>
          {t('writeBack')}
        </Button>
      </div>
      <div className={styles.messages}>
        {messages.length === 0 ? (
          <div className={styles.welcome}>
            <div className={styles.welcomeTitle}>{t('writeChatWelcomeTitle')}</div>
            <p>{t('writeChatWelcomeHint')}</p>
          </div>
        ) : null}
        {messages.map((message) => (
          <div
            key={message.id}
            className={message.role === 'user' ? styles.userBubble : styles.assistantBubble}
          >
            <div className={styles.bubbleText}>{message.text}</div>
            {message.chapterId ? (
              <div className={styles.bubbleMeta}>
                <span>{countWriteChars(message.text)} 字</span>
                <button
                  type="button"
                  className={styles.link}
                  onClick={() => {
                    if (!message.chapterId) {
                      return
                    }
                    void openChapter(message.chapterId)
                    setEditorOpen(true)
                  }}
                >
                  {t('writeEditChapter')}
                </button>
              </div>
            ) : null}
          </div>
        ))}
        {streaming ? <div className={styles.assistantBubble}>{draft || '…'}</div> : null}
        {error ? <div className={styles.error}>{error}</div> : null}
      </div>
      <div className={styles.composer}>
        <textarea
          className={styles.input}
          value={input}
          placeholder={t('writeChatPlaceholder')}
          rows={2}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              send()
            }
          }}
        />
        <div className={styles.composerActions}>
          {[2000, 3000, 5000].map((value) => (
            <Button
              key={value}
              size="s"
              variant={target === value ? 'primary' : 'outlined'}
              onClick={() => setTarget(value)}
            >
              {t('writeCharsPreset', { count: value })}
            </Button>
          ))}
          <Button size="s" variant="outlined" onClick={() => setSettingsOpen(true)}>
            {t('writeSettingsPanel')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => setKnowledgeOpen(true)}>
            {t('knowledgePanelTitle')}
          </Button>
          <Button size="s" disabled={streaming || !input.trim()} onClick={send}>
            {streaming ? t('writeGenerating') : t('writeChatSend')}
          </Button>
        </div>
      </div>
      <WriteSettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <KnowledgePanel
        open={knowledgeOpen}
        scope={{ kind: 'project', id: project.id }}
        onClose={() => setKnowledgeOpen(false)}
      />
      {libraryOpen ? (
        <Modal
          title={t('writeLibrary')}
          closable
          onClose={() => setLibraryOpen(false)}
          footer={
            <Button size="m" onClick={() => setLibraryOpen(false)}>
              {t('composerDone')}
            </Button>
          }
        >
          {chapters.length === 0 ? <div className={writeStyles.empty}>{t('writeNoChapters')}</div> : null}
          {chapters.map((item) => (
            <button
              key={item.id}
              type="button"
              className={writeStyles.chapter}
              style={{ marginBottom: 8 }}
              onClick={() => {
                void openChapter(item.id)
                setLibraryOpen(false)
                setEditorOpen(true)
              }}
            >
              {item.title}
              <div className={writeStyles.meta}>
                {countWriteChars(item.content)} / {item.targetChars} 字
              </div>
            </button>
          ))}
        </Modal>
      ) : null}
    </div>
  )
}
