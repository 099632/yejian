import type { StoryScope } from '../modes/types.js'

/**
 * 故事资料库（StoryBible）：三种模式共享的静态设定。
 * 角色扮演从里面挑一个角色 + 世界书片段；文游的 WorldPack = StoryBible + 模拟层；
 * 写文的 StoryProject = StoryBible + 结构层。
 */
export type StoryCharacter = {
  id: string
  name: string
  /** 重要 / 功能 / 背景 */
  tier?: 'major' | 'supporting' | 'background'
  persona: {
    public: string
    voice: string
    boundaries?: string[]
  }
  motivation?: {
    goal?: string
    fear?: string
    secret?: string
  }
  /** 关系是有向矩阵：a|b → 值；由关系服务维护，不在这里写数字含义 */
  relations?: Record<string, number>
}

export type StoryLocation = {
  id: string
  name: string
  description?: string
  /** 上层地点（学院 → 塔楼 → 房间） */
  parentId?: string
}

export type StoryRelation = {
  aId: string
  bId: string
  /** 关系类型：同伴/师生/敌对…（自由文本，不写死枚举） */
  kind: string
  note?: string
}

export type StoryBible = {
  /** 归属的故事作用域；同一个 scope 只有一份 bible */
  scope: StoryScope
  title: string
  setting: string
  rules: string[]
  tone: string
  locations: StoryLocation[]
  cast: StoryCharacter[]
  relationships: StoryRelation[]
  style: {
    pov: 'first' | 'third'
    tense?: 'past' | 'present'
    voice: string
  }
  canon: {
    /** 不能忘的设定 */
    facts: string[]
    /** 已发生的事（粗时间线，详细事件进知识库） */
    timeline: string[]
    /** 承诺 / 伏笔 */
    promises: string[]
  }
  updatedAt: number
}

/** 空资料库：新建世界 / 项目 / 会话接入时用 */
export const emptyStoryBible = (scope: StoryScope, title = ''): StoryBible => ({
  scope,
  title,
  setting: '',
  rules: [],
  tone: '',
  locations: [],
  cast: [],
  relationships: [],
  style: { pov: 'third', voice: '' },
  canon: { facts: [], timeline: [], promises: [] },
  updatedAt: Date.now(),
})
