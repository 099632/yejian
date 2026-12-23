/**
 * 模式框架：角色扮演（chat）/ 文游（world）/ 写文（write）共用的定义。
 *
 * 约定：
 * - 这里只放「模式之间必须共享的元信息」，不放任何一方的运行时实现；
 * - 任何模式目录（chat / world / write）都可以引用 core，但 core 不反向引用它们；
 * - UI 负责翻译 labelKey，core 不依赖 i18n。
 */

/** 三个模式；新增模式时先加在这里 */
export type ModeId = 'chat' | 'world' | 'write'

/** 故事资料的作用域：会话 / 世界存档 / 写作项目 */
export type ScopeKind = 'chat' | 'world' | 'project'

export type StoryScope = {
  kind: ScopeKind
  id: string
}

/** 模式差异只集中在这些能力位；UI 和设置按能力位决定显示什么 */
export type ModeCapabilities = {
  /** 用户输入形态：对话 / 行动 / 大纲-节拍 */
  input: 'chat' | 'action' | 'outline'
  /** 一轮结束后是否推进世界时间（文游有全局时间，RP/写文没有） */
  advancesTime: boolean
  /** 是否有代码判定层（文游的导演；RP/写文没有） */
  hasDirector: boolean
  /** 长文管线：无 / 按场景多拍 / 按章节多节 */
  longForm: 'none' | 'scene' | 'chapter'
  /** 上下文真相来自哪：消息树 / 世界状态 / 文稿 */
  truth: 'messages' | 'worldState' | 'manuscript'
}

/** 模式定义：注册表里的静态数据，不持有运行时状态 */
export type ModeDefinition = {
  id: ModeId
  /** i18n key，例如 'modeChat' */
  labelKey: string
  scopeKind: ScopeKind
  capabilities: ModeCapabilities
  /** 该模式的存储命名空间：sessions / worldSaves / projects */
  storage: 'sessions' | 'worldSaves' | 'projects'
  /** 该模式的设置键前缀（三层设置解析用：应用 / 世界包或项目 / 本局） */
  settingsNamespace: string
  /** 当前版本是否已接运行时；未接的模式只登记，不显示入口 */
  available: boolean
}
