import type { StoryScope } from '../modes/types.js'

/**
 * 知识库（故事记忆库）：三种模式共用的结构化记忆层。
 * 真相仍是原文（episodes 指向消息/拍/章），这里存的是可查询、可编辑、可失效的「事实」。
 *
 * 表之间只靠 id 关联，不做嵌套；导入导出按 scope 整包搬。
 */

/** scope 的稳定字符串键：`chat:xxx` / `world:yyy` / `project:zzz`，做索引和分区用 */
export const knowledgeScopeKey = (scope: StoryScope): string => `${scope.kind}:${scope.id}`

export type KnowledgeEntityKind = 'character' | 'location' | 'item' | 'faction' | 'concept'

export type KnowledgeEntity = {
  id: string
  scope: StoryScope
  kind: KnowledgeEntityKind
  name: string
  /** 别名：昵称、称号、外号（检索用） */
  aliases: string[]
  description?: string
  createdAt: number
  updatedAt: number
}

/** 事实：主谓宾 + 有效期；被推翻不删除，写 validTo / invalidatedBy */
export type KnowledgeFact = {
  id: string
  scope: StoryScope
  subjectName: string
  predicate: string
  objectName: string
  /** 剧情内生效时间（文游的时间轴；RP 可用会话轮次/日期） */
  validFrom?: string
  /** 失效时间；空表示仍然有效 */
  validTo?: string
  /** 推翻它的事实 id */
  invalidatedBy?: string
  /** 来源原文（episode id / message id / 章节 id） */
  sourceRef?: string
  /** 谁知道这件事；空 = 公开 */
  knownBy?: string[]
  /** 推断出来的事实要标低置信度（例如 0.6），不要当事实 */
  confidence?: number
  createdAt: number
  updatedAt: number
}

export type KnowledgeEvent = {
  id: string
  scope: StoryScope
  /** 剧情内时间：文游用「第3天 上午」，RP/写文可用轮次或章节号 */
  at: string
  participants: string[]
  /** 目击者，用于「谁不知道」 */
  witnesses: string[]
  summary: string
  importance: 1 | 2 | 3
  sourceRef?: string
  createdAt: number
}

/** 锚点：承诺、秘密、关系转折、未完成伏笔——永不丢，可手动 pin */
export type KnowledgeAnchorType = 'promise' | 'secret' | 'turning' | 'foreshadow' | 'pin'

export type KnowledgeAnchor = {
  id: string
  scope: StoryScope
  type: KnowledgeAnchorType
  text: string
  pinned: boolean
  resolved: boolean
  createdAt: number
  updatedAt: number
}

export type KnowledgeSummaryLevel = 'scene' | 'npcDay' | 'world' | 'arc'

export type KnowledgeSummary = {
  id: string
  scope: StoryScope
  level: KnowledgeSummaryLevel
  text: string
  /** 访问热度：越高越不容易被压掉（参考 MemoryOS 的分层思路） */
  heat: number
  covers?: string
  updatedAt: number
}

/** 原文引用：不复制正文，只记「哪条消息/哪一拍/哪一章」 */
export type KnowledgeEpisode = {
  id: string
  scope: StoryScope
  kind: 'message' | 'beat' | 'chapter'
  ref: string
  at: string
  createdAt: number
}

/** 一个 scope 的完整知识库快照；导入导出、回滚、测试都用这一层 */
export type KnowledgeSnapshot = {
  scope: StoryScope
  entities: KnowledgeEntity[]
  facts: KnowledgeFact[]
  events: KnowledgeEvent[]
  anchors: KnowledgeAnchor[]
  summaries: KnowledgeSummary[]
  episodes: KnowledgeEpisode[]
  /** 结构版本，迁移用 */
  version: 1
  updatedAt: number
}

export const emptyKnowledgeSnapshot = (scope: StoryScope): KnowledgeSnapshot => ({
  scope,
  entities: [],
  facts: [],
  events: [],
  anchors: [],
  summaries: [],
  episodes: [],
  version: 1,
  updatedAt: Date.now(),
})

export type KnowledgeQuery = {
  scope: StoryScope
  /** 检索文本；空表示只按实体/时间过滤 */
  text?: string
  entityIds?: string[]
  /** 活动事实（validTo 为空）才返回 */
  activeOnly?: boolean
  limit?: number
}
