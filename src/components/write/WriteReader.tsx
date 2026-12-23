import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { listChapters, loadProject, saveChapter } from '../../services/write/store.js'
import { forkProjectFromChapter } from '../../services/write/fork.js'
import { startBoundSession, useChatStore } from '../../services/chat/store.js'
import { ForkTree } from '../session/ForkTree.js'
import { showToast } from '../base/toastState.js'
import { countWriteChars } from '../../core/write/pipeline.js'
import type { WriteChapter, WriteProject } from '../../core/write/types.js'
import type { Session } from '../../services/chat/types.js'
import {
  loadReaderSettings,
  saveReaderSettings,
  type ReaderFontSize,
  type ReaderLineHeight,
  type ReaderTheme,
} from './readerSettings.js'
import styles from './WriteReader.module.css'

const preview = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 64 ? `${flat.slice(0, 64)}…` : flat
}

const paragraphs = (text: string): string[] =>
  text
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)

/**
 * 执笔 · 阅读模式：点右上角的书进来。
 * 默认是目录（能看到每一章），点一章才进正文；读的时候可以上一章/下一章/回目录。
 */
export const WriteReader = ({
  session,
  onClose,
  onBackToChat,
}: {
  session: Session
  onClose: () => void
  onBackToChat: () => void
}) => {
  const t = useTranslate()
  const [project, setProject] = useState<WriteProject | null>(null)
  const [chapters, setChapters] = useState<WriteChapter[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(true)
  const [displayOpen, setDisplayOpen] = useState(false)
  const [reader, setReader] = useState(loadReaderSettings)
  const [treeOpen, setTreeOpen] = useState(false)
  const sessions = useChatStore((state) => state.sessions)

  useEffect(() => {
    if (!session.writeProjectId) {
      setLoading(false)
      return
    }
    const projectId = session.writeProjectId
    let alive = true
    setLoading(true)
    void (async () => {
      const loaded = await loadProject(projectId)
      if (!alive) {
        return
      }
      setProject(loaded ?? null)
      const list = await listChapters(projectId)
      if (!alive) {
        return
      }
      setChapters(list)
      setLoading(false)
    })()
    return () => {
      alive = false
    }
  }, [session.writeProjectId])

  const active = chapters.find((chapter) => chapter.id === activeId) ?? null
  const activeIndex = active ? chapters.findIndex((chapter) => chapter.id === active.id) : -1
  const previous = activeIndex > 0 ? chapters[activeIndex - 1] : null
  const next =
    activeIndex >= 0 && activeIndex < chapters.length - 1 ? chapters[activeIndex + 1] : null

  const openChapter = (chapter: WriteChapter) => {
    setActiveId(chapter.id)
    setEditing(false)
    setDraft(chapter.content)
  }

  const backToToc = () => {
    setActiveId(null)
    setEditing(false)
  }

  const saveDraft = async () => {
    if (!active) {
      return
    }
    const next: WriteChapter = { ...active, content: draft, updatedAt: Date.now() }
    await saveChapter(next)
    setChapters((list) => list.map((item) => (item.id === next.id ? next : item)))
    setEditing(false)
  }

  /** 从这一章开 IF 线：复制作品到这一章为止的正文，新会话接着写；原作品不动 */
  const forkHere = async (chapter: WriteChapter) => {
    if (!project) {
      return
    }
    const result = await forkProjectFromChapter(project.id, chapter.index)
    if (!result) {
      showToast({ key: 'forkNoCheckpoint', type: 'error' })
      return
    }
    const siblings = sessions.filter((item) => item.forkedFrom === session.id)
    const title = `IF · ${project.title}${siblings.length > 0 ? ` (${siblings.length + 1})` : ''}`
    startBoundSession('write', {
      writeProjectId: result.id,
      title,
      forkedFrom: session.id,
      forkedFromTitle: session.title,
      forkPoint: `chapter:${chapter.index}`,
    })
    showToast({ key: 'forkCreated' })
  }

  const statusText = (chapter: WriteChapter) =>
    chapter.status === 'done'
      ? t('readerStatusDone')
      : chapter.status === 'drafting'
        ? t('readerStatusDrafting')
        : t('readerStatusPlanned')

  const totalChars = chapters.reduce((sum, chapter) => sum + countWriteChars(chapter.content), 0)

  if (loading) {
    return <div className={styles.empty}>{t('writeLoading')}</div>
  }

  if (!project) {
    return (
      <div className={styles.empty}>
        <p>{t('readerEmpty')}</p>
        <Button size="s" variant="outlined" onClick={onBackToChat}>
          {t('readerBackToChat')}
        </Button>
      </div>
    )
  }

  if (!active) {
    return (
      <div className={styles.toc}>
        <div className={styles.tocHeader}>
          <div>
            <div className={styles.tocTitle}>{t('readerToc')}</div>
            <div className={styles.tocMeta}>
              {t('readerChapterCount', { count: chapters.length })} ·{' '}
              {t('readerTotalChars', { count: totalChars })}
            </div>
          </div>
          <div className={styles.tocActions}>
            <Button size="s" variant="outlined" onClick={() => setTreeOpen(true)}>
              {t('forkTreeTitle')}
            </Button>
            <Button size="s" variant="outlined" onClick={onClose}>
              {t('readerBackToChat')}
            </Button>
          </div>
        </div>
        {chapters.length === 0 ? (
          <div className={styles.empty}>
            <p>{t('readerEmpty')}</p>
            <p className={styles.hint}>{t('readerEmptyHint')}</p>
            <Button size="s" variant="outlined" onClick={onBackToChat}>
              {t('readerBackToChat')}
            </Button>
          </div>
        ) : (
          <div className={styles.chapterList}>
            {chapters.map((chapter) => (
              <div key={chapter.id} className={styles.chapterRow}>
                <button
                  type="button"
                  className={styles.chapterMain}
                  onClick={() => openChapter(chapter)}
                >
                  <span className={styles.chapterBadge}>{chapter.index + 1}</span>
                  <span className={styles.chapterText}>
                    <span className={styles.chapterTitle}>{chapter.title}</span>
                    <span className={styles.chapterMeta}>
                      {statusText(chapter)} · {countWriteChars(chapter.content)} 字
                    </span>
                    {chapter.content.trim() ? (
                      <span className={styles.chapterPreview}>{preview(chapter.content)}</span>
                    ) : null}
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.chapterFork}
                  title={t('forkFromChapter')}
                  onClick={() => void forkHere(chapter)}
                >
                  {t('forkShort')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className={styles.reader}>
      <div className={styles.readerHeader}>
        <Button size="s" variant="outlined" onClick={backToToc}>
          ← {t('readerTocButton')}
        </Button>
        <span className={styles.readerMeta}>
          {t('readerChapter', { index: active.index + 1 })} · {countWriteChars(active.content)} 字
        </span>
        <span className={styles.spacer} />
        <Button size="s" variant="outlined" onClick={() => setDisplayOpen((value) => !value)}>
          {t('readerDisplay')}
        </Button>
        {editing ? (
          <>
            <Button size="s" onClick={() => void saveDraft()}>
              {t('worldSave')}
            </Button>
            <Button size="s" variant="outlined" onClick={() => setEditing(false)}>
              {t('worldCancel')}
            </Button>
          </>
        ) : (
          <Button size="s" variant="outlined" onClick={() => setEditing(true)}>
            {t('writeEntryEdit')}
          </Button>
        )}
      </div>
      {displayOpen ? (
        <div className={styles.displayPanel}>
          <div className={styles.displayRow}>
            <span className={styles.displayLabel}>{t('readerFontSize')}</span>
            <div className={styles.displayOptions}>
              {([15, 17, 19] as ReaderFontSize[]).map((size) => (
                <button
                  key={size}
                  type="button"
                  className={
                    reader.fontSize === size ? styles.displayChoiceActive : styles.displayChoice
                  }
                  onClick={() => {
                    const next = { ...reader, fontSize: size }
                    setReader(next)
                    saveReaderSettings(next)
                  }}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.displayRow}>
            <span className={styles.displayLabel}>{t('readerLineHeight')}</span>
            <div className={styles.displayOptions}>
              {([1.8, 2, 2.2] as ReaderLineHeight[]).map((height) => (
                <button
                  key={height}
                  type="button"
                  className={
                    reader.lineHeight === height ? styles.displayChoiceActive : styles.displayChoice
                  }
                  onClick={() => {
                    const next = { ...reader, lineHeight: height }
                    setReader(next)
                    saveReaderSettings(next)
                  }}
                >
                  {height.toFixed(1)}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.displayRow}>
            <span className={styles.displayLabel}>{t('readerTheme')}</span>
            <div className={styles.displayOptions}>
              {(
                [
                  ['paper', 'readerThemePaper'],
                  ['sepia', 'readerThemeSepia'],
                  ['night', 'readerThemeNight'],
                ] as Array<
                  [ReaderTheme, 'readerThemePaper' | 'readerThemeSepia' | 'readerThemeNight']
                >
              ).map(([theme, label]) => (
                <button
                  key={theme}
                  type="button"
                  className={
                    reader.theme === theme ? styles.displayChoiceActive : styles.displayChoice
                  }
                  onClick={() => {
                    const next = { ...reader, theme }
                    setReader(next)
                    saveReaderSettings(next)
                  }}
                >
                  {t(label)}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      <div
        className={styles.paper}
        data-reader-theme={reader.theme}
        style={{
          fontSize: `${reader.fontSize}px`,
          ['--reader-line-height' as string]: String(reader.lineHeight),
        }}
      >
        <h2 className={styles.chapterHeading}>{active.title}</h2>
        {editing ? (
          <textarea
            className={styles.editor}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
          />
        ) : paragraphs(active.content).length === 0 ? (
          <div className={styles.empty}>
            <p>{t('readerChapterEmpty')}</p>
            <Button size="s" variant="outlined" onClick={onBackToChat}>
              {t('readerBackToChat')}
            </Button>
          </div>
        ) : (
          paragraphs(active.content).map((line, index) => (
            <p key={index} className={styles.paragraph}>
              {line}
            </p>
          ))
        )}
      </div>
      {treeOpen ? <ForkTree session={session} onClose={() => setTreeOpen(false)} /> : null}
      <div className={styles.readerFooter}>
        <Button
          size="s"
          variant="outlined"
          disabled={!previous}
          onClick={() => previous && openChapter(previous)}
        >
          ← {t('readerPrev')}
        </Button>
        <Button size="s" variant="outlined" onClick={backToToc}>
          {t('readerTocButton')}
        </Button>
        <Button
          size="s"
          variant="outlined"
          disabled={!next}
          onClick={() => next && openChapter(next)}
        >
          {t('readerNext')} →
        </Button>
      </div>
    </div>
  )
}
