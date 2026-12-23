import type { LengthPlan, WriteBeat, WriteChapter, WriteCheckIssue } from './types.js'

/**
 * 写文管线（纯函数）：目标字数 → 节拍计划 → 拼接 → 校验。
 * 实际生成调用由运行时负责；这里只做可测的算术与检查。
 */

const MIN_BEAT_CHARS = 150

/** 目标字数拆到每一拍：前面的拍平均分，余数给最后一拍，保证总和=目标 */
export const planLength = (targetChars: number, beats: number): LengthPlan => {
  const count = Math.max(1, Math.floor(beats))
  const total = Math.max(MIN_BEAT_CHARS * count, Math.floor(targetChars))
  const base = Math.max(MIN_BEAT_CHARS, Math.round(total / count))
  const perBeat = Array.from({ length: count }, () => base)
  perBeat[count - 1] = Math.max(MIN_BEAT_CHARS, total - base * (count - 1))
  return { targetChars: total, perBeat, total: perBeat.reduce((sum, value) => sum + value, 0) }
}

/** 用一句话节拍说明生成可执行的拍子 */
export const buildBeats = (plan: LengthPlan, summaries: string[]): WriteBeat[] =>
  plan.perBeat.map((targetChars, index) => ({
    id: `beat-${index}`,
    index,
    summary: summaries[index]?.trim() ?? `第 ${index + 1} 拍`,
    targetChars,
  }))

/** 拼接各拍：去掉每段首尾空白，段间空一行；不重复开头 */
export const stitchBeats = (parts: string[]): string =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join('\n\n')

/** 正文字数：不计空白 */
export const countWriteChars = (text: string): number => [...text.replace(/\s/g, '')].length

/** 找出重复的句子（长度 ≥ minLen，归一化后完全相同） */
export const findRepeatedSentences = (text: string, minLen = 12): string[] => {
  const sentences = text
    .split(/[。！？!?\n]+/)
    .map((sentence) => sentence.trim().replace(/\s/g, ''))
    .filter((sentence) => sentence.length >= minLen)
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const sentence of sentences) {
    if (seen.has(sentence)) {
      repeated.add(sentence)
    }
    seen.add(sentence)
  }
  return [...repeated]
}

/**
 * 章节草稿校验：空稿 / 字数不足 / 重复句。
 * 视角、时间线这类需要理解语义的检查留给运行时的模型校验，这里只做确定性检查。
 */
export const validateChapterDraft = (
  chapter: WriteChapter,
  content = chapter.content
): WriteCheckIssue[] => {
  const issues: WriteCheckIssue[] = []
  const chars = countWriteChars(content)
  if (chars === 0) {
    issues.push({ kind: 'empty', detail: '还没有正文' })
    return issues
  }
  if (chapter.targetChars > 0 && chars < chapter.targetChars * 0.7) {
    issues.push({
      kind: 'length',
      detail: `当前 ${chars} 字，目标 ${chapter.targetChars} 字（不足 70%）`,
    })
  }
  const repeated = findRepeatedSentences(content)
  if (repeated.length > 0) {
    issues.push({ kind: 'repetition', detail: `重复句子：${repeated.slice(0, 3).join(' / ')}` })
  }
  return issues
}

/** 逐拍生成时，按拍子顺序拼出整章正文 */
export const chapterContentFromBeats = (chapter: WriteChapter): string =>
  stitchBeats(chapter.beats.map((beat) => chapter.beatTexts?.[beat.id] ?? ''))

/** 已写出的拍数 */
export const beatsDone = (chapter: WriteChapter): number =>
  chapter.beats.filter((beat) => (chapter.beatTexts?.[beat.id] ?? '').trim()).length

/** 进度：已完成拍数 / 总拍数；没排拍子时按字数估 */
export const chapterProgress = (chapter: WriteChapter) => {
  const chars = countWriteChars(chapter.content)
  if (chapter.beats.length === 0) {
    return { done: chars, total: chapter.targetChars, ratio: chapter.targetChars > 0 ? chars / chapter.targetChars : 0 }
  }
  const done = Math.min(chapter.beats.length, Math.floor((chars / Math.max(1, chapter.targetChars)) * chapter.beats.length))
  return { done, total: chapter.beats.length, ratio: chapter.targetChars > 0 ? chars / chapter.targetChars : 0 }
}
