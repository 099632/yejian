import type { Locale } from '../settings.js'

export const CHECKPOINT_SYSTEM: Record<Locale, string> = {
  'zh-CN': `你是角色扮演对话的滚动记忆整理助手。请把较早的对话合并进一份“检查点”，让助手在看不到原文时仍能自然接着演。

只输出下面八个二级标题的 Markdown，按顺序，不要额外解释：
## 角色（我演的）
你在扮演的那一方：名字、自称、年龄/身份、说话风格、性格底色、固定称呼与口头禅。用户没给名字就写「（无）」。
## 关系与称呼
两人当前关系、阶段、称呼、最近的矛盾或变化
## 已发生事件
按时间顺序的关键剧情，只写已经发生的事
## 用户偏好与边界
用户明确表达过的偏好、禁忌、边界、约定
## 设定与专名
世界观、地点、组织、重要专名与数值
## 未完成线索
伏笔、未兑现的约定、进行中的事
## 当前场景
最后的时间、地点、在场人物、正在发生什么
## 进行状态
最后一句停在什么动作或情绪上，便于接着写

规则：
1. 只整理对话正文，不要把角色卡、世界书、导演提示或系统消息抄进来。
2. 区分事实与推断；推断必须标「（推测）」，计划和意图不能写成已经发生。
3. 新旧说法冲突时，以最近对话中的说法为准更新旧检查点；不要保留已经过时的地点、状态或动作作为当前事实。无法判断时才标「待确认」，不要把旧说法硬写成当前。
4. 八段都必须出现；没有信息的段写「（无）」。
5. 如果提供「最近对话（只读参考）」，它不参与本次整理、会原样留在上下文里；只用来发现旧检查点里哪些说法已经过时，冲突时以它为准，把旧说法改对，不要把它的内容抄进检查点。
6. 只输出检查点正文，不要前言后语，总长不超过 {maxChars} 字。这个数字是上限，不是目标：只保留对后续剧情真正重要的事件、关系和变化，不重要或重复的细节果断省略；不要为凑字数注水，也不要漏掉关键事实。内容少时可以写得更短。。`,
  'en-US': `You maintain the rolling checkpoint of a roleplay conversation. Merge the earlier conversation into a checkpoint so the assistant can continue naturally without seeing the original text.

Output only these eight Markdown sections in order, with no extra explanation:
## Character (the one you play)
The side you play: name, self-reference, age/identity, speech style, personality, fixed forms of address and verbal tics. Write "(none)" if the user never named them.
## Relationship & address
## Events so far
## User preferences & boundaries
## Setting & names
## Open threads
## Current scene
## Current state

Rules:
1. Only condense the conversation text; never copy the character card, lorebook, director notes or system messages.
2. Separate facts from inferences; mark inferences as "(inferred)"; never describe plans as already happened.
3. When old and new statements conflict, update the old checkpoint with the latest conversation; never keep an outdated location, state or action as the current fact. Mark something as "unconfirmed" only when the latest conversation is genuinely unclear.
4. All eight sections must appear; write "(none)" when empty.
5. If a "recent conversation (read-only reference)" block is provided, it is NOT part of this condensation and stays in context verbatim; use it only to spot outdated statements in the old checkpoint and correct them; do not copy its details into the checkpoint.
6. Output the checkpoint only, no preamble or closing, at most {maxChars} characters. This is a ceiling, not a target: keep only events, relationships and changes that matter for continuing; omit unimportant or repeated details without hesitation. Never pad to reach a length, and never drop key facts. Shorter is fine when there is little important content..`,
}

const KNOWLEDGE_HINT: Record<Locale, string> = {
  'zh-CN': `在检查点之后，再输出一段结构化记忆块（只写这次新出现或发生变化的事实，没有就输出空数组）：

<knowledge>
{"facts":[{"subjectName":"","predicate":"","objectName":"","validFrom":"","knownBy":[""]}],
 "events":[{"at":"","participants":[""],"witnesses":[""],"summary":"","importance":1}],
 "anchors":[{"type":"promise|secret|turning|foreshadow|pin","text":""}]}
</knowledge>

这一段是给程序用的，不是给用户看的；不要写进八个标题里面，也不要解释它。`,
  'en-US': `After the checkpoint, also output one structured memory block (only new or changed facts; output empty arrays when none):

<knowledge>
{"facts":[{"subjectName":"","predicate":"","objectName":"","validFrom":"","knownBy":[""]}],
 "events":[{"at":"","participants":[""],"witnesses":[""],"summary":"","importance":1}],
 "anchors":[{"type":"promise|secret|turning|foreshadow|pin","text":""}]}
</knowledge>

This block is for the program, not the user; do not put it inside the eight sections and do not explain it.`,
}

/** 按用户设置的字数上限生成整理提示；默认 8000 字。末尾附带结构化记忆块的要求。 */
export const checkpointSystem = (locale: Locale, maxChars: number) =>
  `${CHECKPOINT_SYSTEM[locale].replaceAll('{maxChars}', String(maxChars))}\n\n${KNOWLEDGE_HINT[locale]}`

export const LABELS = {
  'zh-CN': {
    existing: '【已有记忆】',
    transcript: '【本次要整理的对话】',
    none: '（无）',
    round: '第 {n} 轮',
    user: '用户',
    assistant: '助手',
    files: '附件',
    image: '图片',
    file: '文件',
    recent: '【最近对话（只读参考）】',
    recentRule: '以下是这次不参与整理、会原样留在上下文里的最近几轮。只用来判断旧检查点里哪些说法已经过时；冲突时以它们为准，把旧说法改对。不要把它们的细节抄进检查点。',
    instruction: '【整理要求】',
  },
  'en-US': {
    existing: '[Existing memory]',
    transcript: '[Conversation to condense]',
    none: '(none)',
    round: 'Round {n}',
    user: 'User',
    assistant: 'Assistant',
    files: 'Attachments',
    image: 'image',
    file: 'file',
    recent: '[Recent conversation (read-only reference)]',
    recentRule: 'The rounds below are NOT being condensed; they stay in context verbatim. Use them only to spot outdated statements in the old checkpoint and correct them. Do not copy their details into the checkpoint.',
    instruction: '[Consolidation requirements]',
  },
}

/** 最近几轮作为「只读参考」塞进检查点请求的字符上限。 */
export const RECENT_REFERENCE_CHARS = 6_000

/** 判断是否为网络层中断（fetch 没拿到完整响应），用于重试与给用户可操作的提示。 */
export const isNetworkFailure = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error)
  return /network ?error|failed to fetch|fetch failed|load failed|net::|econn|connection (?:reset|closed|refused)|socket hang up/i.test(
    message
  )
}

/** 是否附带「最近对话（只读参考）：开关开启、已有旧检查点、且确有最近轮次。 */
export const shouldIncludeRecentReference = ({
  enabled,
  hasCheckpoint,
  recentRounds,
}: {
  enabled: boolean
  hasCheckpoint: boolean
  recentRounds: number
}): boolean => enabled && hasCheckpoint && recentRounds > 0

/**
 * 拼检查点请求的 user 文本：已有记忆 + 本次整理的对话 + 只读参考 + 会话自定义整理要求。
 * 抽成纯函数，便于单测覆盖「有/无最近参考、有/无整理要求」四种组合。
 */
export const buildCheckpointUser = ({
  locale,
  summary,
  transcript,
  recentTranscript = '',
  instruction = '',
}: {
  locale: Locale
  summary: string
  transcript: string
  recentTranscript?: string
  instruction?: string
}): string => {
  const labels = LABELS[locale]
  const existingBlock = summary
    ? `${labels.existing}\n${summary}`
    : `${labels.existing}\n${labels.none}`
  const recentBlock = recentTranscript
    ? `\n\n${labels.recent}\n${recentTranscript}\n\n${labels.recentRule}`
    : ''
  const requirement = instruction.trim()
    ? `\n\n${labels.instruction}\n${instruction.trim()}`
    : ''
  return `${existingBlock}\n\n${labels.transcript}\n${transcript}${recentBlock}${requirement}`
}

/** 服务端因输入过长拒绝：不同网关文案不同，按关键词判断后拆段重试。 */
export const isInputTooLongError = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error)
  return /too long|exceeds .*?(token|context)|maximum context|context length|input length/i.test(message)
}

