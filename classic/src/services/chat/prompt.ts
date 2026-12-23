/** 一段系统提示：按 order 从小到大拼装，越靠后对生成的影响越直接。 */
export type PromptSegment = {
  id: string
  text: string
  order: number
}

/** 过滤空段并稳定排序；同 order 保持添加顺序 */
export const assemblePrompt = (segments: PromptSegment[]): string =>
  segments
    .filter((segment) => segment.text.trim().length > 0)
    .sort((a, b) => a.order - b.order)
    .map((segment) => segment.text.trim())
    .join('\n\n')
