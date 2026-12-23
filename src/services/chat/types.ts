import type { ModeId } from '../../core/modes/types.js'
import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type {
  ChatModel,
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
} from '../api/types.js'

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
/**
 * 导入时原件没有随包带进来：
 * - skipped：导入时关掉了「导入图片」，图片原件没有解压写库；
 * - missing：归档里缺少/损坏，或文档原件本来就不在官方导出包里。
 * 有该标记的附件不会进入上传，也不会显示成「上传失败」；界面提示「未随本次导入」。
 */
export type AttachmentLocalState = 'skipped' | 'missing'

export type FileAttachment = {
  id: string
  serverId: string | null
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
  /** 原件缺失的原因；有原件的附件不写这个字段。 */
  localState?: AttachmentLocalState
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  content: string
  files: FileAttachment[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；历史轮次的思考服务端会丢弃，不回传 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  signature?: string
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

/** 服务端工具调用与结果块按协议原样保存；历史请求只回传 read_link 调用与结果 */
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 本次回复由哪张角色卡说出；普通单卡会话为空。 */
  cardId?: string
  /** 未记录模型时为 null，续写使用当前默认模型。 */
  model: ChatModel | null
  /** 请求时是否开启深度思考 */
  thinking?: boolean
  /** 请求时是否声明 deepseek_web_search；关闭时仍声明 deepseek_read_url */
  search?: boolean
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  /** 用户手动编辑过这条回复的时间 */
  editedAt?: number
  error?: {
    /** upload：发送前补传附件失败，请求没有发出 */
    kind: ApiErrorKind | 'upload'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type Message = UserMessage | AssistantMessage

/** 长期记忆笔记：自动整理的与用户手写的分开标记，手写笔记在整理时永远保留。 */
export type MemoryNote = {
  id: string
  text: string
  source: 'auto' | 'manual'
  createdAt: number
  /** 语义分层；旧笔记缺省按 event 处理 */
  kind?: 'relation' | 'event' | 'setting' | 'preference' | 'thread'
  /** 来源轮次（assistant 消息 id），用于 IF 过滤与溯源 */
  roundIds?: string[]
  /** active 正常；pending 待确认；archived 失效 */
  status?: 'active' | 'pending' | 'archived'
  /** 用户锁定：每轮必注入，整理/检查点必须保留 */
  pinned?: boolean
  /** 关键词命中才注入；为空时按“最近笔记”补足 */
  keys?: string[]
}

/**
 * 会话级记忆：notes 随每轮请求注入 system prompt；foldedIds 里的助手消息轮
 * 已经折叠进笔记，不再进入上下文。原文仍完整保存在 messages 里。
 */
/** 滚动检查点：把被折叠的历史轮次换成一份可读的七段摘要。 */
export type ContextCheckpoint = {
  summary: string
  /** 覆盖到的最后一条 assistant 消息 id（新会话里是重映射后的 id） */
  throughMessageId: string
  coveredRounds: number
  /** 生成时的上下文粗估，仅用于展示/审计 */
  atTokens: number
  promptVersion: 1
  createdAt: number
}

export type SessionMemory = {
  notes: MemoryNote[]
  foldedIds: string[]
  foldedRounds: number
  updatedAt: number
  /** 滚动检查点；缺省表示还没做过深度整理 */
  checkpoint?: ContextCheckpoint
  /** 按会话自定义的整理要求，拼进检查点整理提示；空表示不附加 */
  instruction?: string
}

export type Session = {
  id: string
  /** 会话所属模式；缺省=角色扮演（兼容旧数据）。创建后不可改。 */
  mode?: ModeId
  /** 执笔模式绑定的写作项目 */
  writeProjectId?: string
  /** 漫游模式绑定的世界存档 */
  worldSaveId?: string
  title: string
  createdAt: number
  updatedAt: number
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空会话。 */
  rootMessageId?: string | null
  /** 本会话的长期记忆；缺省表示还没整理过。 */
  memory?: SessionMemory
  /** IF 线来源。 */
  forkedFrom?: string
  forkedFromTitle?: string
  forkPoint?: string
  /** 置顶到会话列表顶部。 */
  pinned?: boolean
  pinnedAt?: number
  /** 本会话的前情档案；优先于角色卡用于关系连续性。 */
  continuity?: SessionContinuity
  /** 本会话的临时作者注/导演提示，只影响这一场对话。 */
  authorNote?: string
  /**
   * 放进聊天记录（默认，depth 4，离最后一条消息近、权重高）或放在 system。
   * 默认改成 chat 是因为 system 里会被输出契约等其他段盖住（「写了不许跳也不听」）。
   */
  authorNotePosition?: 'system' | 'chat'
  /** 放进聊天记录时距末尾的消息数，默认 4 */
  authorNoteDepth?: number
  /** 本会话绑定的世界书 bookId 列表；undefined 兼容旧会话（全部书籍），[] 表示不绑定。 */
  worldbookBookIds?: string[]
  /** 世界书放 system（默认）或聊天记录 */
  worldbookPosition?: 'system' | 'chat'
  /** 不用角色卡时的行为：memory=记忆续演，plain=纯聊天；undefined 跟随全局 */
  noCardMode?: 'memory' | 'plain'
  /** 世界书放进聊天记录时距末尾的消息数，默认 4 */
  worldbookDepth?: number
  /** 本会话绑定的人设卡；undefined 用默认人设，null 表示明确不用。 */
  cardId?: string | null
  /** 群聊成员卡；存在时每条回复按 cardId 指定说话人。 */
  groupCardIds?: string[]
  /** 被点名的角色回复后，未点名成员是否补一句反应。 */
  groupReactions?: boolean
  /** 群聊里被静音的成员卡 id；至少保留一个可发言成员。 */
  groupMuted?: string[]
  /** 群聊成员主动发言概率 0–100；没点名时按这个掷骰。 */
  groupTalkativeness?: Record<string, number>
  /** 本场篇幅：undefined 自然回应，0 不限，正数指定目标。 */
  replyMinChars?: number
  /** 本场对话使用的 API 站点卡；undefined 表示跟随当前卡 */
  apiCardId?: string
  /** 本场对话选中的模型；undefined 表示跟随全局当前模型 */
  model?: string
  /** 本会话的插件变量（变量/MVU、状态栏等）；可选，旧会话没有 */
  variables?: Record<string, string | number | boolean>
  /** 本会话的插件覆盖：true/false 覆盖全局开关；undefined 跟随全局 */
  pluginBindings?: Record<string, boolean>
  /** 软删除时间：有值表示在回收站，不在会话列表/上下文/备份里 */
  deletedAt?: number
  /** 记忆整理「后悔药」：本会话是某源会话整理前的完整快照时，指回源会话 */
  backupOf?: string
  /** 后悔药快照生成时间 */
  backupAt?: number
}

/** 会话级前情档案：导入/长对话后用于“像续集一样接着聊”。 */
export type SessionContinuity = {
  relationship: string
  characterName: string
  characterSpeech: string
  userName: string
  userAddress: string
  userTraits: string
  userSpeech: string
  lastScene: string
  threads: string[]
  summary: string
  updatedAt: number
}

/** 会话列表元数据；消息只在打开会话时加载。 */
export type SessionSummary = Pick<
  Session,
  | 'id'
  | 'title'
  | 'mode'
  | 'writeProjectId'
  | 'worldSaveId'
  | 'createdAt'
  | 'updatedAt'
  | 'pinned'
  | 'pinnedAt'
  | 'forkedFrom'
  | 'forkedFromTitle'
  | 'forkPoint'
  | 'deletedAt'
>

/** 显式提取字段，避免将完整会话的消息带进列表。 */
export const toSessionSummary = (session: SessionSummary): SessionSummary => ({
  id: session.id,
  mode: session.mode,
  writeProjectId: session.writeProjectId,
  worldSaveId: session.worldSaveId,
  title: session.title,
  createdAt: session.createdAt,
  updatedAt: session.updatedAt,
  pinned: session.pinned,
  pinnedAt: session.pinnedAt,
  forkedFrom: session.forkedFrom,
  forkedFromTitle: session.forkedFromTitle,
  forkPoint: session.forkPoint,
  deletedAt: session.deletedAt,
})
