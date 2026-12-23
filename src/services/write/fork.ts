import type { WriteProject } from '../../core/write/types.js'
import { listChapters, loadProject, saveChapter, saveProject } from './store.js'

export type ForkResult = { id: string; title: string; chapterCount: number }

/**
 * 从第 N 章开一条 IF 线：复制作品和到这一章为止的正文到新作品，原作品不动。
 * 新作品是一个独立的分支，后面怎么改写都只影响 IF 线。
 */
export const forkProjectFromChapter = async (
  projectId: string,
  chapterIndex: number
): Promise<ForkResult | null> => {
  const project = await loadProject(projectId)
  if (!project) {
    return null
  }
  const chapters = await listChapters(projectId)
  const id = `project-if-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const scope = { kind: 'project' as const, id }
  const next: WriteProject = {
    ...project,
    id,
    title: `IF · ${project.title}`,
    scope,
    chat: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  await saveProject(next)
  const kept = chapters.filter((chapter) => chapter.index <= chapterIndex)
  for (const chapter of kept) {
    await saveChapter({
      ...chapter,
      id: `chapter-${id.slice(-8)}-${chapter.index}`,
      projectId: id,
      updatedAt: Date.now(),
    })
  }
  return { id, title: next.title, chapterCount: kept.length }
}
