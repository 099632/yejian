import { compilePrompt, type PromptFragment } from '../prompt/compile.js'

/** 一段系统提示：按 order 从小到大拼装，越靠后对生成的影响越直接。 */
export type PromptSegment = PromptFragment & { text: string }

/**
 * 过滤空段、按 order 稳定排序、按能力标签去重、拼成 system。
 * 编译细节见 services/prompt/compile.ts；这里保留原有调用方式，避免各处改动。
 */
export const assemblePrompt = (segments: readonly PromptSegment[]): string =>
  compilePrompt(segments).system
