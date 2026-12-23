import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { listChapters } from '../../services/write/store.js'
import { countWriteChars } from '../../core/write/pipeline.js'
import { exportWorldPack } from '../../services/world/export.js'
import { exportWriteProject } from '../../services/write/export.js'
import type { WorldPack } from '../../core/world/types.js'
import type { WriteChapter } from '../../core/write/types.js'
import styles from './ContentLibrary.module.css'

type Tab = 'world' | 'write'
type ChapterStat = { count: number; chars: number }

const formatDate = (value: number, locale: string): string => {
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(value))
  } catch {
    return new Date(value).toLocaleDateString()
  }
}

/** 设置 → 内容库：文游包/存档 与 长文作品/章节的可视化总览 */
export const ContentLibrary = () => {
  const t = useTranslate()
  const packs = useWorldStore((state) => state.packs)
  const saves = useWorldStore((state) => state.saves)
  const loadWorld = useWorldStore((state) => state.loadList)
  const projects = useWriteStore((state) => state.projects)
  const loadProjects = useWriteStore((state) => state.loadProjects)
  const [tab, setTab] = useState<Tab>('world')
  const [chapters, setChapters] = useState<Record<string, ChapterStat>>({})
  const [chapterRows, setChapterRows] = useState<Record<string, WriteChapter[]>>({})
  const [selectedWorld, setSelectedWorld] = useState<string | null>(null)
  const [selectedProject, setSelectedProject] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const refresh = async () => {
    setLoading(true)
    setError('')
    try {
      await Promise.all([loadWorld(), loadProjects()])
      const entries = await Promise.all(
        useWriteStore.getState().projects.map(async (project) => {
          const list = await listChapters(project.id)
          setChapterRows((current) => ({ ...current, [project.id]: list }))
          return [
            project.id,
            {
              count: list.length,
              chars: list.reduce((sum, chapter) => sum + countWriteChars(chapter.content), 0),
            },
          ] as const
        })
      )
      setChapters(Object.fromEntries(entries))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void refresh()
    // 只在进入设置页时读一次，避免设置弹窗里其它输入触发重载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const saveLocation = (pack: WorldPack, locationId: string) =>
    pack.locations.find((location) => location.id === locationId)?.name ?? locationId

  const worldSummary = useMemo(
    () => t('libraryWorldSummary', { packs: packs.length, saves: saves.length }),
    [packs.length, saves.length, t]
  )
  const writeTotals = useMemo(() => {
    const rows = Object.values(chapters)
    return {
      chapters: rows.reduce((sum, row) => sum + row.count, 0),
      chars: rows.reduce((sum, row) => sum + row.chars, 0),
    }
  }, [chapters])

  const worldDetail = selectedWorld
    ? packs.find(({ pack }) => pack.id === selectedWorld)?.pack
    : null
  const writeDetail = selectedProject
    ? projects.find((project) => project.id === selectedProject)
    : null

  if (worldDetail) {
    return (
      <div className={styles.view}>
        <div className={styles.head}>
          <div>
            <div className={styles.title}>{worldDetail.title}</div>
            <div className={styles.meta}>{worldSummary}</div>
          </div>
          <Button size="s" variant="outlined" onClick={() => setSelectedWorld(null)}>
            {t('libraryBack')}
          </Button>
        </div>
        <div className={styles.exportRow}>
          <Button size="s" variant="outlined" onClick={() => exportWorldPack(worldDetail, 'docx')}>
            {t('libraryExportDocx')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => exportWorldPack(worldDetail, 'md')}>
            {t('libraryExportMd')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => exportWorldPack(worldDetail, 'txt')}>
            {t('libraryExportTxt')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => exportWorldPack(worldDetail, 'json')}>
            {t('libraryExportJson')}
          </Button>
        </div>
        <div className={styles.list}>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('libraryDetailCast')}</div>
            <p className={styles.detailText}>
              {worldDetail.cast.map((member) => member.name).join('、') || t('libraryNoEntries')}
            </p>
          </div>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('libraryDetailLocations')}</div>
            <p className={styles.detailText}>
              {worldDetail.locations.map((location) => location.name).join('、') ||
                t('libraryNoEntries')}
            </p>
          </div>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('libraryDetailLore')}</div>
            <p className={styles.detailText}>
              {(worldDetail.lore ?? []).map((entry) => entry.title).join('、') ||
                t('libraryNoEntries')}
            </p>
          </div>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('libraryDetailSaves')}</div>
            {saves.filter((save) => save.packId === worldDetail.id).length === 0 ? (
              <p className={styles.detailText}>{t('libraryNoSaves')}</p>
            ) : (
              saves
                .filter((save) => save.packId === worldDetail.id)
                .map((save) => (
                  <div key={save.id} className={styles.save}>
                    <span className={styles.saveTitle}>{save.title || t('untitledChat')}</span>
                    <span className={styles.saveMeta}>
                      {t('librarySaveMeta', {
                        day: save.state.day,
                        turn: save.state.turn,
                        place: saveLocation(worldDetail, save.state.locationId),
                      })}
                    </span>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>
    )
  }

  if (writeDetail) {
    const rows = chapterRows[writeDetail.id] ?? []
    return (
      <div className={styles.view}>
        <div className={styles.head}>
          <div>
            <div className={styles.title}>{writeDetail.title}</div>
            <div className={styles.meta}>
              {t('libraryWriteSummary', {
                projects: projects.length,
                chapters: writeTotals.chapters,
                chars: writeTotals.chars,
              })}
            </div>
          </div>
          <Button size="s" variant="outlined" onClick={() => setSelectedProject(null)}>
            {t('libraryBack')}
          </Button>
        </div>
        <div className={styles.exportRow}>
          <Button size="s" variant="outlined" onClick={() => exportWriteProject(writeDetail, rows, 'docx')}>
            {t('libraryExportDocx')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => exportWriteProject(writeDetail, rows, 'md')}>
            {t('libraryExportMd')}
          </Button>
          <Button size="s" variant="outlined" onClick={() => exportWriteProject(writeDetail, rows, 'txt')}>
            {t('libraryExportTxt')}
          </Button>
        </div>
        <div className={styles.list}>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('libraryDetailChapters')}</div>
            {rows.length === 0 ? (
              <p className={styles.detailText}>{t('libraryNoEntries')}</p>
            ) : null}
            {rows.map((chapter) => (
              <div key={chapter.id} className={styles.save}>
                <span className={styles.saveTitle}>{chapter.title}</span>
                <span className={styles.saveMeta}>{countWriteChars(chapter.content)} 字</span>
              </div>
            ))}
          </div>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('libraryDetailSettings')}</div>
            <p className={styles.detailText}>
              {(writeDetail.entries ?? []).map((entry) => entry.title).join('、') ||
                t('libraryNoEntries')}
            </p>
            {writeDetail.notes ? <p className={styles.detailText}>{writeDetail.notes}</p> : null}
          </div>
          <div className={styles.card}>
            <div className={styles.cardTitle}>
              {t('libraryStyle', {
                pov: writeDetail.style.pov === 'first' ? t('writePovFirst') : t('writePovThird'),
                tense:
                  writeDetail.style.tense === 'present'
                    ? t('writeTensePresent')
                    : t('writeTensePast'),
              })}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.view}>
      <div className={styles.head}>
        <div>
          <div className={styles.title}>{t('settingsSubLibrary')}</div>
          <div className={styles.meta}>
            {tab === 'world'
              ? worldSummary
              : t('libraryWriteSummary', {
                  projects: projects.length,
                  chapters: writeTotals.chapters,
                  chars: writeTotals.chars,
                })}
          </div>
        </div>
        <Button size="s" variant="outlined" disabled={loading} onClick={() => void refresh()}>
          {loading ? t('libraryLoading') : t('libraryRefresh')}
        </Button>
      </div>
      <div className={styles.tabs} role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'world'}
          className={tab === 'world' ? styles.tabActive : styles.tab}
          onClick={() => setTab('world')}
        >
          {t('libraryWorldTab')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'write'}
          className={tab === 'write' ? styles.tabActive : styles.tab}
          onClick={() => setTab('write')}
        >
          {t('libraryWriteTab')}
        </button>
      </div>
      {error ? (
        <div className={styles.error}>
          {t('libraryLoadFailed')}：{error}
        </div>
      ) : null}

      {tab === 'world' ? (
        <div className={styles.list}>
          {packs.length === 0 ? <div className={styles.empty}>{t('libraryNoWorld')}</div> : null}
          {packs.map(({ pack }) => {
            const packSaves = saves.filter((save) => save.packId === pack.id)
            return (
              <div
                key={pack.id}
                className={styles.card}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedWorld(pack.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    setSelectedWorld(pack.id)
                  }
                }}
              >
                <div className={styles.cardTitle}>{pack.title}</div>
                <div className={styles.meta}>
                  {[pack.genre, pack.tone].filter(Boolean).join(' · ') || pack.id}
                </div>
                <div className={styles.chips}>
                  <span>{t('libraryCastCount', { count: pack.cast.length })}</span>
                  <span>{t('libraryLocationCount', { count: pack.locations.length })}</span>
                  <span>{t('libraryLoreCount', { count: pack.lore?.length ?? 0 })}</span>
                  <span>{t('libraryHookCount', { count: pack.hooks?.length ?? 0 })}</span>
                </div>
                {packSaves.length === 0 ? (
                  <div className={styles.empty}>{t('libraryNoSaves')}</div>
                ) : (
                  <div className={styles.saves}>
                    {packSaves.map((save) => (
                      <div key={save.id} className={styles.save}>
                        <span className={styles.saveTitle}>{save.title || t('untitledChat')}</span>
                        <span className={styles.saveMeta}>
                          {t('librarySaveMeta', {
                            day: save.state.day,
                            turn: save.state.turn,
                            place: saveLocation(pack, save.state.locationId),
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className={styles.list}>
          {projects.length === 0 ? <div className={styles.empty}>{t('libraryNoWrite')}</div> : null}
          {projects.map((project) => {
            const stat = chapters[project.id] ?? { count: 0, chars: 0 }
            return (
              <div
                key={project.id}
                className={styles.card}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setSelectedProject(project.id)
                  if (!chapterRows[project.id]) {
                    void listChapters(project.id).then((rows) =>
                      setChapterRows((current) => ({ ...current, [project.id]: rows }))
                    )
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    setSelectedProject(project.id)
                  }
                }}
              >
                <div className={styles.cardTitle}>{project.title}</div>
                <div className={styles.meta}>
                  {[project.genre, project.tone].filter(Boolean).join(' · ') || t('untitledChat')}
                </div>
                <div className={styles.chips}>
                  <span>{t('libraryChapterCount', { count: stat.count })}</span>
                  <span>{t('libraryCharCount', { count: stat.chars })}</span>
                  <span>{t('libraryEntryCount', { count: project.entries?.length ?? 0 })}</span>
                  <span>{t('libraryChatCount', { count: project.chat?.length ?? 0 })}</span>
                </div>
                {project.premise ? <p className={styles.preview}>{project.premise}</p> : null}
                <div className={styles.meta}>
                  {t('libraryStyle', {
                    pov: project.style.pov === 'first' ? t('writePovFirst') : t('writePovThird'),
                    tense:
                      project.style.tense === 'present'
                        ? t('writeTensePresent')
                        : t('writeTensePast'),
                  })}
                  {' · '}
                  {t('libraryUpdated', { date: formatDate(project.updatedAt, 'zh-CN') })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
