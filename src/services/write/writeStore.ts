import { create } from 'zustand'
import {
  emptyWriteChapter,
  emptyWriteProject,
  type WriteChapter,
  type WriteProject,
} from '../../core/write/types.js'
import { beatsDone, chapterContentFromBeats, planLength } from '../../core/write/pipeline.js'
import { retrieveKnowledge } from '../knowledge/retrieve.js'
import { extractKnowledgeFromText } from '../knowledge/extract.js'
import { deleteKnowledgeScope } from '../../core/knowledge/store.js'
import { runStreamText } from '../ai/streamText.js'
import { useSettings } from '../settings.js'
import { buildPersonaPrompt, loadPersonas } from '../personas.js'
import { buildBeatPrompt, buildWritePrompt } from './prompt.js'
import { outputTokenBudget } from '../prompt/budget.js'
import {
  deleteChapter,
  deleteProject,
  listChapters,
  listProjects,
  loadProject,
  saveChapter,
  saveProject,
} from './store.js'

type WriteUiState = {
  projects: WriteProject[]
  chapters: WriteChapter[]
  activeProjectId: string | null
  activeProject: WriteProject | null
  activeChapterId: string | null
  chapter: WriteChapter | null
  draft: string
  streaming: boolean
  error: string | null
  /** 最近一次生成的 usage，给模式会话挂到消息上显示费用/缓存 */
  lastUsage?: import('../api/types.js').MessageUsage

  loadProjects: () => Promise<void>
  createProject: (title: string) => Promise<string>
  updateProject: (
    patch: Partial<
      Pick<
        WriteProject,
        | 'title'
        | 'genre'
        | 'tone'
        | 'premise'
        | 'notes'
        | 'style'
        | 'entries'
        | 'chat'
        | 'defaultTargetChars'
      >
    >
  ) => Promise<void>
  openProject: (projectId: string) => Promise<void>
  closeProject: () => void
  addChapter: (targetChars: number) => Promise<void>
  openChapter: (chapterId: string) => Promise<void>
  generate: (mode?: 'replace' | 'append', options?: { instruction?: string; conversation?: string }) => Promise<void>
  /** 停掉正在生成的章节/节拍；已流出的内容留在草稿里 */
  stop: () => void
  /** 用模型给章节生成摘要（生成完成后自动调用） */
  summarizeChapter: (chapterId: string) => Promise<void>
  generateBeat: (index: number) => Promise<void>
  saveDraft: (content: string) => Promise<void>
  updateChapterTarget: (targetChars: number) => Promise<void>
  removeProject: (projectId: string) => Promise<void>
  removeChapter: (chapterId: string) => Promise<void>
  clearError: () => void
}

let generationController: AbortController | null = null

// 思考也占 max_tokens；不预留的话 thinking=high 会把正文挤成空
const outputBudget = (targetChars: number): number => {
  const settings = useSettings.getState()
  return (
    outputTokenBudget(Math.max(1, targetChars), 0, settings.thinking, settings.thinkingEffort) ??
    Math.min(32_000, Math.max(1024, Math.ceil(Math.max(0, targetChars) * 1.8) + 512))
  )
}
export const useWriteStore = create<WriteUiState>((set, get) => ({
  projects: [],
  chapters: [],
  activeProjectId: null,
  activeProject: null,
  activeChapterId: null,
  chapter: null,
  draft: '',
  streaming: false,
  error: null,
  lastUsage: undefined,

  loadProjects: async () => {
    try {
      set({ projects: await listProjects() })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
    }
  },

  createProject: async (title) => {
    const project = emptyWriteProject({ kind: 'project', id: '' }, title.trim() || '未命名作品')
    project.scope.id = project.id
    await saveProject(project)
    await get().loadProjects()
    set({ activeProjectId: project.id, activeProject: project, chapters: [], chapter: null })
    return project.id
  },

  updateProject: async (patch) => {
    const project = get().activeProject
    if (!project) {
      return
    }
    const next = { ...project, ...patch, updatedAt: Date.now() }
    await saveProject(next)
    set({ activeProject: next })
    await get().loadProjects()
  },

  openProject: async (projectId) => {
    const project = await loadProject(projectId)
    if (!project) {
      set({ error: '作品不存在' })
      return
    }
    const chapters = await listChapters(projectId)
    set({
      activeProjectId: projectId,
      activeProject: project,
      chapters,
      activeChapterId: null,
      chapter: null,
      draft: '',
    })
  },

  closeProject: () =>
    set({
      activeProjectId: null,
      activeProject: null,
      chapters: [],
      activeChapterId: null,
      chapter: null,
      draft: '',
    }),

  addChapter: async (targetChars) => {
    const { activeProject, chapters } = get()
    if (!activeProject) {
      return
    }
    const chapter = emptyWriteChapter(activeProject.id, chapters.length, targetChars)
    const plan = planLength(Math.max(600, targetChars), 6)
    chapter.beats = plan.perBeat.map((chars, index) => ({
      id: `${chapter.id}-beat-${index}`,
      index,
      summary: `第 ${index + 1} 段`,
      targetChars: chars,
    }))
    await saveChapter(chapter)
    set({ chapters: [...chapters, chapter], activeChapterId: chapter.id, chapter })
    await get().openProject(activeProject.id)
  },

  openChapter: async (chapterId) => {
    const chapter = get().chapters.find((item) => item.id === chapterId) ?? null
    set({ activeChapterId: chapterId, chapter })
  },

  generate: async (mode = 'replace', options) => {
    const { activeProject, chapter, streaming } = get()
    if (!activeProject || !chapter || streaming) {
      return
    }
    const controller = new AbortController()
    generationController = controller
    set({ streaming: true, draft: '', error: null, lastUsage: undefined })
    try {
      const knowledge = await retrieveKnowledge(
        { kind: 'project', id: activeProject.id },
        `${chapter.title} ${chapter.beats.map((beat) => beat.summary).join(' ')}`,
        { limit: 8, maxChars: 900 }
      )
      const previousChapter = get().chapters.find((item) => item.index === chapter.index - 1)
      const previousTail =
        (mode === 'append' ? chapter.content.slice(-800) : '') ||
        previousChapter?.content.slice(-800)
      const persona = (() => {
        const activeId = useSettings.getState().roleplay.activePersonaId
        return activeId ? loadPersonas().find((item) => item.id === activeId) : undefined
      })()
      const instruction = options?.instruction?.trim()
      const system = buildWritePrompt({
        project: activeProject,
        chapter,
        previousTail: previousTail || undefined,
        previousSummary: previousChapter?.summary,
        knowledge,
        playerPersona: persona ? buildPersonaPrompt(persona) : undefined,
        instruction,
        conversation: options?.conversation,
      })
      const { text, usage } = await runStreamText({
        system,
        user: instruction
          ? `作者要求：\n${instruction}\n\n按上面的要求和作品设定，写出这一章正文（约 ${chapter.targetChars} 字）。`
          : `写《${chapter.title}》的正文，目标约 ${chapter.targetChars} 字。`,
        signal: controller.signal,
        onDelta: (delta) => set((state) => ({ draft: state.draft + delta })),
        maxTokens: outputBudget(chapter.targetChars),
      })
      set({ lastUsage: usage })
      const generated = (text || get().draft).trim()
      const content =
        mode === 'append' && chapter.content.trim()
          ? `${chapter.content.trim()}\n\n${generated}`
          : generated
      const next: WriteChapter = {
        ...chapter,
        content,
        beatTexts: {},
        status: 'done',
        updatedAt: Date.now(),
      }
      await saveChapter(next)
      set({ chapter: next, draft: '', streaming: false })
      await get().openProject(activeProject.id)
      set({ activeChapterId: next.id, chapter: next })
      void get().summarizeChapter(next.id)
    } catch (error) {
      if (controller.signal.aborted) {
        set({ streaming: false, error: null })
      } else {
        set({
          streaming: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    } finally {
      if (generationController === controller) {
        generationController = null
      }
    }
  },

  stop: () => {
    generationController?.abort()
  },

  summarizeChapter: async (chapterId) => {
    const { activeProject, chapters } = get()
    const chapter = chapters.find((item) => item.id === chapterId)
    if (!activeProject || !chapter || !chapter.content.trim()) {
      return
    }
    try {
      const { text } = await runStreamText({
        system:
          '你是小说的记忆整理器。用 150–300 字总结这一章：关键事件、人物关系变化、留下的线索与伏笔；不要评价文笔，不要写建议，只输出摘要正文。',
        user: chapter.content.slice(-8000),
        maxTokens: 700,
      })
      const summary = text.trim()
      if (!summary) {
        return
      }
      const next: WriteChapter = { ...chapter, summary, updatedAt: Date.now() }
      await saveChapter(next)
      void extractKnowledgeFromText({
        scope: { kind: 'project', id: activeProject.id },
        text: chapter.content,
        sourceRef: chapter.id,
      })
      set((state) => ({
        chapter: state.chapter?.id === next.id ? next : state.chapter,
        chapters: state.chapters.map((item) => (item.id === next.id ? next : item)),
      }))
    } catch {
      // 摘要失败不影响正文
    }
  },

  updateChapterTarget: async (targetChars) => {
    const chapter = get().chapter
    if (!chapter) {
      return
    }
    const next = { ...chapter, targetChars: Math.max(200, Math.round(targetChars)) }
    await saveChapter(next)
    set({
      chapter: next,
      chapters: get().chapters.map((item) => (item.id === next.id ? next : item)),
    })
  },

  generateBeat: async (index) => {
    const { activeProject, chapter, streaming } = get()
    if (!activeProject || !chapter || streaming) {
      return
    }
    const beat = chapter.beats[index]
    if (!beat) {
      return
    }
    const controller = new AbortController()
    generationController = controller
    set({ streaming: true, draft: '', error: null, lastUsage: undefined })
    try {
      const previousTail =
        chapter.beatTexts?.[chapter.beats[index - 1]?.id ?? ''] ?? chapter.content.slice(-800)
      const persona = (() => {
        const activeId = useSettings.getState().roleplay.activePersonaId
        return activeId ? loadPersonas().find((item) => item.id === activeId) : undefined
      })()
      const system = buildBeatPrompt({
        project: activeProject,
        chapter,
        beat,
        previousTail,
        playerPersona: persona ? buildPersonaPrompt(persona) : undefined,
      })
      const { text, usage } = await runStreamText({
        system,
        user: `写这一拍：${beat.summary}，约 ${beat.targetChars} 字。`,
        signal: controller.signal,
        onDelta: (delta) => set((state) => ({ draft: state.draft + delta })),
        maxTokens: outputBudget(beat.targetChars),
      })
      set({ lastUsage: usage })
      const generated = (text || get().draft).trim()
      const beatTexts = { ...(chapter.beatTexts ?? {}), [beat.id]: generated }
      const merged: WriteChapter = {
        ...chapter,
        beatTexts,
      }
      const content = chapterContentFromBeats(merged)
      const next: WriteChapter = {
        ...merged,
        content,
        status: beatsDone(merged) === merged.beats.length ? 'done' : 'drafting',
        updatedAt: Date.now(),
      }
      await saveChapter(next)
      set({
        chapter: next,
        chapters: get().chapters.map((item) => (item.id === next.id ? next : item)),
        draft: '',
        streaming: false,
      })
    } catch (error) {
      if (controller.signal.aborted) {
        set({ streaming: false, error: null })
      } else {
        set({
          streaming: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    } finally {
      if (generationController === controller) {
        generationController = null
      }
    }
  },

  saveDraft: async (content) => {
    const chapter = get().chapter
    if (!chapter) {
      return
    }
    const next = { ...chapter, content }
    await saveChapter(next)
    set({ chapter: next })
  },

  removeProject: async (projectId) => {
    await deleteProject(projectId)
    await deleteKnowledgeScope({ kind: 'project', id: projectId })
    if (get().activeProjectId === projectId) {
      get().closeProject()
    }
    await get().loadProjects()
  },

  removeChapter: async (chapterId) => {
    const project = get().activeProject
    await deleteChapter(chapterId)
    if (project) {
      const chapters = await listChapters(project.id)
      set({
        chapters,
        activeChapterId: null,
        chapter: null,
      })
    }
  },

  clearError: () => set({ error: null }),
}))
