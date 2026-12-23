import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { ModeChip } from '../session/ModeChip.js'
import { SiderMenuButton } from '../session/SiderMenuButton.js'
import { useWriteStore } from '../../services/write/writeStore.js'
import { selectSession, startBoundSession, useChatStore } from '../../services/chat/store.js'
import { setDefaultMode } from '../../services/settings.js'
import { useWelcomeView } from '../session/welcomeViewState.js'
import styles from './Write.module.css'

/** 执笔首页：作品列表 + 新建 */
export const WriteHome = () => {
  const t = useTranslate()
  const projects = useWriteStore((state) => state.projects)
  const loadProjects = useWriteStore((state) => state.loadProjects)
  const createProject = useWriteStore((state) => state.createProject)
  const removeProject = useWriteStore((state) => state.removeProject)
  const [title, setTitle] = useState('')
  const sessions = useChatStore((state) => state.sessions)
  const openConversation = (projectId: string, projectTitle: string) => {
    const existing = sessions.find((item) => item.writeProjectId === projectId)
    if (existing) {
      selectSession(existing.id)
      return
    }
    startBoundSession('write', { writeProjectId: projectId, title: projectTitle })
  }

  useEffect(() => {
    setDefaultMode('write')
    void loadProjects()
  }, [loadProjects])

  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <SiderMenuButton />
        <Button size="s" variant="outlined" onClick={() => useWelcomeView.getState().setView(null)}>
          ←
        </Button>
        <ModeChip />
        <div className={styles.title}>{t('writeHomeTitle')}</div>
      </div>
      <div className={styles.body}>
        <div className={styles.side}>
          <div className={styles.card}>
            <div className={styles.cardTitle}>{t('writeNewProject')}</div>
            <input
              className={styles.hint}
              style={{ width: '100%', marginTop: 8, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--dsw-alias-border-l2)', background: 'transparent', color: 'inherit' }}
              value={title}
              placeholder={t('writeProjectTitlePlaceholder')}
              onChange={(event) => setTitle(event.target.value)}
            />
            <div className={styles.actions}>
              <Button
                size="s"
                onClick={() => {
                  void createProject(title).then((id) => {
                    setTitle('')
                    openConversation(id, title)
                  })
                }}
              >
                {t('writeCreate')}
              </Button>
            </div>
          </div>
          {projects.length === 0 ? <div className={styles.empty}>{t('writeEmpty')}</div> : null}
          {projects.map((project) => (
            <div
              key={project.id}
              className={styles.card}
              style={
                sessions.some((item) => item.writeProjectId === project.id)
                  ? { borderColor: 'var(--dsw-alias-brand-primary)' }
                  : undefined
              }
            >
              <div className={styles.cardTitle}>{project.title}</div>
              <div className={styles.actions}>
                <Button
                  size="s"
                  variant="outlined"
                  onClick={() => openConversation(project.id, project.title)}
                >
                  {t('writeOpen')}
                </Button>
                <Button size="s" variant="outlined" onClick={() => void removeProject(project.id)}>
                  {t('writeDelete')}
                </Button>
              </div>
            </div>
          ))}
        </div>
        <div className={styles.main}>
          <div className={styles.empty}>{t('writeEmptyHint')}</div>
        </div>
      </div>
    </div>
  )
}
