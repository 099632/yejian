import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { InlineChoice } from '../base/InlineChoice.js'
import type { Session } from '../../services/chat/types.js'
import { useSettings } from '../../services/settings.js'
import { openSettings } from '../settings/settingsDialogState.js'
import { useWorldStore } from '../../services/world/worldStore.js'
import { loadPack, loadSave } from '../../services/world/store.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { listChapters, loadProject, saveProject } from '../../services/write/store.js'
import { WriteSettingsPanel } from '../write/WriteSettingsPanel.js'
import type { WorldPack, WorldSaveSettings } from '../../core/world/types.js'
import type { WriteProject } from '../../core/write/types.js'
import { countWriteChars } from '../../core/write/pipeline.js'

import styles from './SessionInfoChip.module.css'

/**
 * 笺外 · 漫游/执笔：只显示这个模式独有的设置。
 * 设置存在这本书（存档 / 作品）上，跟着书走；选项在这里向下展开，不用浮层。
 */
export const ModeSessionInfo = ({
  session,
  onClose,
  onKnowledge,
}: {
  session: Session
  onClose: () => void
  onKnowledge: () => void
}) => {
  const t = useTranslate()
  const worldDefaults = useSettings((state) => state.world)
  const writeDefaults = useSettings((state) => state.write)
  const mode = session.mode === 'write' ? 'write' : 'world'
  const [pack, setPack] = useState<WorldPack | null>(null)
  const [saveSettings, setSaveSettings] = useState<WorldSaveSettings>({})
  const [project, setProject] = useState<WriteProject | null>(null)
  const [chapterCount, setChapterCount] = useState(0)
  const [totalChars, setTotalChars] = useState(0)
  const [writeSettingsOpen, setWriteSettingsOpen] = useState(false)
  const setSaveSettingsPersist = useWorldStore((state) => state.setSaveSettings)

  useEffect(() => {
    if (mode !== 'world' || !session.worldSaveId) {
      return
    }
    let alive = true
    void loadSave(session.worldSaveId).then(async (save) => {
      if (!alive || !save) {
        return
      }
      const loadedPack = (await loadPack(save.packId)) ?? null
      if (!alive) {
        return
      }
      setPack(loadedPack)
      setSaveSettings(save.settings ?? {})
    })
    return () => {
      alive = false
    }
  }, [mode, session.worldSaveId])

  useEffect(() => {
    if (mode !== 'write' || !session.writeProjectId) {
      return
    }
    const projectId = session.writeProjectId
    let alive = true
    void (async () => {
      const loaded = await loadProject(projectId)
      if (!alive || !loaded) {
        return
      }
      setProject(loaded)
      const chapters = await listChapters(loaded.id)
      if (!alive) {
        return
      }
      setChapterCount(chapters.length)
      setTotalChars(chapters.reduce((sum, chapter) => sum + countWriteChars(chapter.content), 0))
    })()
    return () => {
      alive = false
    }
  }, [mode, session.writeProjectId])

  /** 文游：写回这一局存档 */
  const patchSave = (patch: WorldSaveSettings) => {
    if (!session.worldSaveId) {
      return
    }
    setSaveSettings((current) => ({ ...current, ...patch }))
    void setSaveSettingsPersist(session.worldSaveId, patch)
  }

  /** 执笔：写回这本作品 */
  const patchProject = (patch: Partial<WriteProject>) => {
    if (!project) {
      return
    }
    const next = { ...project, ...patch, updatedAt: Date.now() }
    setProject(next)
    void saveProject(next)
  }

  const openWriteSettings = () => {
    if (!project) {
      return
    }
    void useWriteStore
      .getState()
      .openProject(project.id)
      .then(() => setWriteSettingsOpen(true))
  }

  const outputStyle = saveSettings.outputStyle ?? worldDefaults.outputStyle
  const worldLength = saveSettings.length ?? worldDefaults.length
  const targetChars = project?.defaultTargetChars ?? writeDefaults.defaultTargetChars

  return (
    <>
      {mode === 'world' ? (
        <>
          <div className={styles.sectionTitle}>{t('jianwaiBookInfo')}</div>
          <div className={styles.bookCard}>
            <div className={styles.bookTitle}>{pack?.title ?? t('worldLibrary')}</div>
            <div className={styles.bookMeta}>
              {[pack?.genre, pack?.tone].filter(Boolean).join(' · ') ||
                pack?.description ||
                t('writeBookMetaEmpty')}
            </div>
            <div className={styles.bookMeta}>{t('modeWorldIdentity')}</div>
          </div>

          <div className={styles.sectionTitle}>{t('worldSettingOutput')}</div>
          <InlineChoice
            label={t('settingsWorldStyle')}
            value={outputStyle}
            options={[
              {
                value: 'hybrid',
                label: t('worldStyleHybrid'),
                description: t('worldStyleHybridDesc'),
              },
              {
                value: 'narrative',
                label: t('worldStyleNarrative'),
                description: t('worldStyleNarrativeDesc'),
              },
              {
                value: 'system',
                label: t('worldStyleSystem'),
                description: t('worldStyleSystemDesc'),
              },
            ]}
            onChange={(value) => patchSave({ outputStyle: value })}
          />
          <InlineChoice
            label={t('settingsWorldLength')}
            value={worldLength}
            options={[
              {
                value: 'short',
                label: t('worldLengthShort'),
                description: t('worldLengthDescShort'),
              },
              {
                value: 'medium',
                label: t('worldLengthMedium'),
                description: t('worldLengthDescMedium'),
              },
              { value: 'long', label: t('worldLengthLong'), description: t('worldLengthDescLong') },
            ]}
            onChange={(value) => patchSave({ length: value })}
          />
          <p className={styles.hint}>{t('worldBookBoundHint')}</p>
        </>
      ) : (
        <>
          <div className={styles.sectionTitle}>{t('jianwaiBookInfo')}</div>
          <div className={styles.bookCard}>
            <div className={styles.bookTitle}>{project?.title ?? t('writeLibrary')}</div>
            <div className={styles.bookMeta}>
              {[project?.genre, project?.tone].filter(Boolean).join(' · ') ||
                t('writeBookMetaEmpty')}
            </div>
            <div className={styles.bookMeta}>
              {t('readerChapterCount', { count: chapterCount })} ·{' '}
              {t('readerTotalChars', { count: totalChars })} ·{' '}
              {t('writeEntriesCount', { count: project?.entries?.length ?? 0 })}
            </div>
          </div>

          <InlineChoice
            label={t('writeTargetChars')}
            value={String(targetChars)}
            options={['1000', '2000', '3000', '5000'].map((value) => ({
              value,
              label: t('writeCharsPreset', { count: Number(value) }),
            }))}
            onChange={(value) => patchProject({ defaultTargetChars: Number(value) })}
          />

          <div className={styles.sectionTitle}>{t('writeStyleTitle')}</div>
          <InlineChoice
            label={t('writePov')}
            value={project?.style.pov ?? 'third'}
            options={[
              { value: 'first', label: t('writePovFirst') },
              { value: 'third', label: t('writePovThird') },
            ]}
            onChange={(value) =>
              patchProject({
                style: { ...(project?.style ?? { tense: 'past', voice: '' }), pov: value },
              })
            }
          />
          <InlineChoice
            label={t('writeTense')}
            value={project?.style.tense ?? 'past'}
            options={[
              { value: 'past', label: t('writeTensePast') },
              { value: 'present', label: t('writeTensePresent') },
            ]}
            onChange={(value) =>
              patchProject({
                style: { ...(project?.style ?? { pov: 'third', voice: '' }), tense: value },
              })
            }
          />
          <div className={styles.hint}>{t('writeVoice')}</div>
          <input
            className={styles.inlineInput}
            defaultValue={project?.style.voice ?? ''}
            placeholder={t('writeVoicePlaceholder')}
            onBlur={(event) =>
              patchProject({
                style: {
                  ...(project?.style ?? { pov: 'third', tense: 'past' }),
                  voice: event.target.value,
                },
              })
            }
          />
          <p className={styles.hint}>{t('writeBookBoundHint')}</p>
          <Button size="s" variant="outlined" onClick={openWriteSettings}>
            {t('writeOpenSettings')}
          </Button>
        </>
      )}

      <div className={styles.sectionTitle}>{t('knowledgePanelTitle')}</div>
      <Button size="s" variant="outlined" onClick={onKnowledge}>
        {t('knowledgePanelTitle')}
      </Button>

      <div className={styles.sectionTitle}>{t('sessionInfoModeManage')}</div>
      <div className={styles.actions}>
        <Button
          size="s"
          variant="outlined"
          onClick={() => {
            onClose()
            openSettings(mode === 'write' ? 'writing' : 'wander')
          }}
        >
          {t('sessionInfoModeSettings')}
        </Button>
      </div>
      <WriteSettingsPanel open={writeSettingsOpen} onClose={() => setWriteSettingsOpen(false)} />
    </>
  )
}
