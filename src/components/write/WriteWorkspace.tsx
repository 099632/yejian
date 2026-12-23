import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { ModeChip } from '../session/ModeChip.js'
import { KnowledgePanel } from '../knowledge/KnowledgePanel.js'
import { WriteSettingsPanel } from './WriteSettingsPanel.js'
import { SiderMenuButton } from '../session/SiderMenuButton.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { beatsDone, countWriteChars, validateChapterDraft } from '../../core/write/pipeline.js'
import { useSettings } from '../../services/settings.js'
import styles from './Write.module.css'

/** 写作工作台：章节列表 + 正文编辑 + 生成 */
export const WriteWorkspace = ({
  onClose,
  embedded = false,
}: {
  onClose?: () => void
  embedded?: boolean
} = {}) => {
  const t = useTranslate()
  const project = useWriteStore((state) => state.activeProject)
  const chapters = useWriteStore((state) => state.chapters)
  const chapter = useWriteStore((state) => state.chapter)
  const draft = useWriteStore((state) => state.draft)
  const streaming = useWriteStore((state) => state.streaming)
  const error = useWriteStore((state) => state.error)
  const addChapter = useWriteStore((state) => state.addChapter)
  const openChapter = useWriteStore((state) => state.openChapter)
  const generate = useWriteStore((state) => state.generate)
  const saveDraft = useWriteStore((state) => state.saveDraft)
  const updateChapterTarget = useWriteStore((state) => state.updateChapterTarget)
  const generateBeat = useWriteStore((state) => state.generateBeat)
  const closeProject = useWriteStore((state) => state.closeProject)
  const [text, setText] = useState('')
  const defaultTarget = useSettings((state) => state.write.defaultTargetChars)
  const [target, setTarget] = useState(String(defaultTarget))
  const [knowledgeOpen, setKnowledgeOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [batchWorking, setBatchWorking] = useState(false)

  useEffect(() => {
    setText(chapter?.content ?? '')
  }, [chapter?.id, chapter?.content])

  if (!project) {
    return <div className={styles.empty}>{t('writeLoading')}</div>
  }

  const issues = chapter ? validateChapterDraft({ ...chapter, content: text }) : []

  const generateRemaining = async () => {
    if (!chapter || batchWorking || streaming) {
      return
    }
    setBatchWorking(true)
    try {
      for (const [index, beat] of chapter.beats.entries()) {
        if (useWriteStore.getState().chapter?.beatTexts?.[beat.id]) {
          continue
        }
        await useWriteStore.getState().generateBeat(index)
        if (useWriteStore.getState().error) {
          break
        }
      }
    } finally {
      setBatchWorking(false)
    }
  }

  return (
    <div className={styles.view}>
      {!embedded ? (
        <div className={styles.header}>
          <SiderMenuButton />
          <ModeChip />
          <div className={styles.title}>{project.title}</div>
          <Button
            size="s"
            variant="outlined"
            onClick={() => (onClose ? onClose() : closeProject())}
          >
            {t('writeBack')}
          </Button>
        </div>
      ) : null}
      <WriteSettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <KnowledgePanel
        open={knowledgeOpen}
        scope={{ kind: 'project', id: project.id }}
        onClose={() => setKnowledgeOpen(false)}
      />
      <div className={styles.body}>
        <div className={styles.side}>
          <div className={styles.actions}>
            <input
              className={styles.hint}
              style={{
                width: 72,
                padding: '6px 8px',
                borderRadius: 10,
                border: '1px solid var(--dsw-alias-border-l2)',
                background: 'transparent',
                color: 'inherit',
              }}
              value={target}
              inputMode="numeric"
              onChange={(event) => setTarget(event.target.value.replace(/\D/g, ''))}
            />
            <Button size="s" onClick={() => void addChapter(Math.max(500, Number(target) || 2000))}>
              {t('writeNewChapter')}
            </Button>
          </div>
          {chapters.length === 0 ? (
            <div className={styles.empty}>{t('writeNoChapters')}</div>
          ) : null}
          {chapters.map((item) => (
            <button
              key={item.id}
              type="button"
              className={clsx(styles.chapter, chapter?.id === item.id && styles.chapterActive)}
              onClick={() => void openChapter(item.id)}
            >
              {item.title}
              <div className={styles.meta}>
                {countWriteChars(item.content)} / {item.targetChars} 字
              </div>
            </button>
          ))}
        </div>
        <div className={styles.main}>
          {!chapter ? (
            <div className={styles.empty}>{t('writeNoChapter')}</div>
          ) : (
            <>
              <div className={styles.actions}>
                <Button size="s" disabled={streaming} onClick={() => void generate('replace')}>
                  {streaming ? t('writeGenerating') : t('writeGenerate')}
                </Button>
                <Button
                  size="s"
                  variant="outlined"
                  disabled={streaming}
                  onClick={() => void generate('append')}
                >
                  {t('writeContinue')}
                </Button>
                {[2000, 3000, 5000].map((value) => (
                  <Button
                    key={value}
                    size="s"
                    variant="outlined"
                    disabled={streaming}
                    onClick={() => void updateChapterTarget(value)}
                  >
                    {t('writeCharsPreset', { count: value })}
                  </Button>
                ))}
                <span className={styles.meta}>
                  {countWriteChars(text)} /{' '}
                  <input
                    style={{
                      width: 64,
                      padding: '2px 6px',
                      borderRadius: 8,
                      border: '1px solid var(--dsw-alias-border-l2)',
                      background: 'transparent',
                      color: 'inherit',
                    }}
                    value={chapter.targetChars}
                    inputMode="numeric"
                    onChange={(event) =>
                      void updateChapterTarget(Number(event.target.value) || 200)
                    }
                  />{' '}
                  字
                </span>
              </div>
              {error ? <div className={styles.error}>{error}</div> : null}
              {chapter.beats.length > 0 ? (
                <div className={styles.card} style={{ marginTop: 8 }}>
                  <div className={styles.cardTitle}>
                    <span>{t('writeSegments')}</span>
                    <span className={styles.meta}>
                      {beatsDone(chapter)}/{chapter.beats.length}
                    </span>
                  </div>
                  <div className={styles.beatTrack}>
                    <div
                      className={styles.beatFill}
                      style={{
                        width: `${Math.round((beatsDone(chapter) / chapter.beats.length) * 100)}%`,
                      }}
                    />
                  </div>
                  <div className={styles.actions} style={{ marginTop: 6 }}>
                    <Button
                      size="s"
                      disabled={
                        streaming || batchWorking || beatsDone(chapter) >= chapter.beats.length
                      }
                      onClick={() => void generateRemaining()}
                    >
                      {batchWorking ? t('writeBatchWorking') : t('writeGenerateRemaining')}
                    </Button>
                  </div>
                  {chapter.beats.map((beat, index) => {
                    const done = Boolean(chapter.beatTexts?.[beat.id])
                    return (
                      <div key={beat.id} className={styles.beatRow}>
                        <span className={done ? styles.beatDoneMark : styles.beatPendingMark}>
                          {done ? '✓' : index + 1}
                        </span>
                        <span className={styles.beatSummary}>{beat.summary}</span>
                        <span className={styles.meta}>
                          {done ? t('writeBeatDone') : `${beat.targetChars} 字`}
                        </span>
                        <Button
                          size="s"
                          variant="outlined"
                          disabled={streaming || batchWorking}
                          onClick={() => void generateBeat(index)}
                        >
                          {done ? t('writeBeatRewrite') : t('writeBeatGenerate')}
                        </Button>
                      </div>
                    )
                  })}
                </div>
              ) : null}
              {issues.length > 0 ? (
                <div className={styles.hint}>{issues.map((issue) => issue.detail).join('；')}</div>
              ) : null}
              {draft ? <div className={styles.stream}>{draft}</div> : null}
              <textarea
                className={styles.editor}
                value={text}
                placeholder={t('writeContentPlaceholder')}
                onChange={(event) => setText(event.target.value)}
                onBlur={() => void saveDraft(text)}
              />
              <div className={styles.actions} style={{ marginTop: 8 }}>
                <Button size="s" variant="outlined" onClick={() => setSettingsOpen(true)}>
                  {t('writeSettingsPanel')}
                </Button>
                <Button size="s" variant="outlined" onClick={() => setKnowledgeOpen(true)}>
                  {t('knowledgePanelTitle')}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
