import { FORBIDDEN_META_RULE } from '../prompt/rules.js'
import type { WriteBeat, WriteChapter, WriteProject } from '../../core/write/types.js'

/** 写文的 prompt：作者设定 + 本章目标 + 节拍计划；模型只写正文，不判定、不总结。 */

export type WritePromptInput = {
  project: WriteProject
  chapter: WriteChapter
  beats?: WriteBeat[]
  /** 上一章/上一段的结尾，用于接续 */
  previousTail?: string
  /** 上一章摘要（自动整理）；有就不只看结尾 */
  previousSummary?: string
  /** 知识库检索拼好的一段（事实/锚点） */
  knowledge?: string
  /** 玩家自设/OC 档案（对戏/漫游/执笔共享） */
  playerPersona?: string
  /** 作者这一句的具体要求（必须进 prompt，否则「润色/改写」被无视） */
  instruction?: string
  /** 执笔会话里的最近对话：让生成知道前一句在讲什么 */
  conversation?: string
}

const STYLE_TEXT = (project: WriteProject) => {
  const { style } = project
  const pov = style.pov === 'first' ? '第一人称' : '第三人称'
  const tense = style.tense === 'past' ? '过去时' : '现在时'
  return [pov, tense, style.voice].filter(Boolean).join('｜')
}

export const buildWritePrompt = ({
  project,
  chapter,
  beats = chapter.beats,
  previousTail,
  previousSummary,
  knowledge,
  playerPersona,
  instruction,
  conversation,
}: WritePromptInput): string => {
  const beatLines =
    beats.length > 0
      ? beats
          .map((beat, index) => `${index + 1}. ${beat.summary}（约 ${beat.targetChars} 字）`)
          .join('\n')
      : '（未排节拍：按剧情自然推进，写足目标字数）'
  const segments = [
    '你是这本作品的作者。只写这一章的正文，不写大纲、不写说明、不在正文里评价自己的写作。不要扮演用户，也不要套用用户的人设卡。',
    [
      `【作品】${project.title}`,
      project.genre ? `类型：${project.genre}` : '',
      project.tone ? `基调：${project.tone}` : '',
      project.premise ? `前提：${project.premise}` : '',
      project.notes ? `设定与要求：${project.notes}` : '',
      `风格：${STYLE_TEXT(project)}`,
    ]
      .filter(Boolean)
      .join('\n'),
    (() => {
      const entries = (project.entries ?? []).filter((entry) => entry.enabled)
      if (entries.length === 0) {
        return ''
      }
      const lines = entries
        .slice(0, 30)
        .map((entry) => `- [${entry.category || '设定'}] ${entry.title}：${entry.content}`)
        .join('\n')
      return `【设定】\n${lines.slice(0, 4000)}`
    })(),
    playerPersona?.trim() ? `【主角自设（OC）】\n${playerPersona.trim().slice(0, 1200)}` : '',
    conversation?.trim() ? `【前文对话】\n${conversation.trim().slice(-4000)}` : '',
    instruction?.trim() ? `【作者本次要求】\n${instruction.trim().slice(0, 4000)}` : '',
    `【本章】${chapter.title}，目标约 ${chapter.targetChars} 字`,
    `【节拍】\n${beatLines}`,
    previousSummary?.trim() ? `【上一章摘要】\n${previousSummary.trim().slice(0, 1200)}` : '',
    previousTail?.trim() ? `【上一段结尾】\n${previousTail.trim().slice(-800)}` : '',
    knowledge?.trim() ? `【连续性参考】\n${knowledge.trim()}` : '',
    `【要求】\n- 直接进入正文，不要标题、不要「好的」「以下是」之类的前言。\n- 按节拍推进，但以成稿为准：场景、对话、动作、心理自然衔接。\n- 不要为凑字数重复、注水或复读同一句；不要跳过大段剧情。\n- 写完自然收尾，不要总结全文，不要提示“续写”。\n- ${FORBIDDEN_META_RULE}`,
  ]
  return segments.filter(Boolean).join('\n\n')
}

/** 逐拍扩写时用：只写这一拍，带上一段的尾巴 */
export const buildBeatPrompt = ({
  project,
  chapter,
  beat,
  previousTail,
  playerPersona,
}: WritePromptInput & { beat: WriteBeat }): string =>
  [
    buildWritePrompt({ project, chapter, beats: [beat], previousTail, playerPersona }),
    `【本拍】${beat.summary}\n只写这一拍（约 ${beat.targetChars} 字），不要提前写后面的节拍。`,
  ].join('\n\n')


/**
 * 润色/改写/扩写类请求：直接处理作者给的文字，不新建章节、不凭空生成。
 * 用户消息里通常同时包含「要求」和「原文」，原样交给模型即可。
 */
export const buildPolishPrompt = (): string =>
  [
    '你是作者的文字编辑。作者会发来一段要求，可能同时包含要处理的原文（文章、对话、片段）；也可能前面有【前文对话】，要结合它理解「上一段」「继续」指的是什么。',
    '严格按作者的要求处理这些文字：润色、调整文风、改写、扩写、缩写或续写都照做。',
    '只输出处理后的正文：不要解释思路、不要列修改点、不要加标题、不要复述要求。',
    '保持原文里的事实、人物关系和关键信息；除作者要求外不要新增剧情。',
    '用中文输出（作者明确要求其他语言时除外）。',
  ].join('\n')
