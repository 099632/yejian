import type { StoryScope } from '../modes/types.js'
import type { LoreEntry } from '../world/types.js'

/**
 * 写文（执笔）领域模型。
 * 一个 Project = 一本作品；章节是可选结构，也可以直接按“生成一次”往下写。
 */

export type WriteStyle = {
  pov: 'first' | 'third'
  tense: 'past' | 'present'
  voice: string
}

/** 执笔对话：用户给指令，助手把生成结果作为回复，章节在后台成品库 */
export type WriteChatMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  /** 助手回复对应的章节 id（用于去成品库查看） */
  chapterId?: string
}

export type WriteProject = {
  id: string
  scope: StoryScope
  title: string
  genre?: string
  tone?: string
  premise: string
  /** 作者给的设定/要求（可能很长；筛选与分类后面再做） */
  notes: string
  /** 结构化写作设定条目（人物/世界观/关系/时间线/风格/大纲） */
  entries?: LoreEntry[]
  /** 对话记录；老项目没有这一项 */
  chat?: WriteChatMessage[]
  /** 这本书自己的默认目标字数；缺省用全局默认 */
  defaultTargetChars?: number
  style: WriteStyle
  createdAt: number
  updatedAt: number
}

export type WriteBeat = {
  id: string
  index: number
  summary: string
  targetChars: number
}

export type WriteChapterStatus = 'planned' | 'drafting' | 'done'

export type WriteChapter = {
  id: string
  projectId: string
  index: number
  title: string
  status: WriteChapterStatus
  targetChars: number
  beats: WriteBeat[]
  content: string
  /** 逐拍生成时每拍的文字；整章生成时为空 */
  beatTexts?: Record<string, string>
  /** 自动生成的章节摘要，供下一章接续；老章节没有 */
  summary?: string
  updatedAt: number
}

/** 目标字数 → 节拍计划 */
export type LengthPlan = {
  targetChars: number
  perBeat: number[]
  total: number
}

export type WriteCheckIssue = {
  kind: 'length' | 'repetition' | 'pov' | 'empty'
  detail: string
}

export const emptyWriteProject = (scope: StoryScope, title: string): WriteProject => ({
  id: `project-${Date.now().toString(36)}`,
  scope,
  title,
  premise: '',
  notes: '',
  style: { pov: 'third', tense: 'past', voice: '' },
  createdAt: Date.now(),
  updatedAt: Date.now(),
})

export const emptyWriteChapter = (
  projectId: string,
  index: number,
  targetChars: number
): WriteChapter => ({
  id: `chapter-${Date.now().toString(36)}-${index}`,
  projectId,
  index,
  title: `第 ${index + 1} 章`,
  status: 'planned',
  targetChars,
  beats: [],
  content: '',
  updatedAt: Date.now(),
})
