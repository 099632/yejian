import type { AttachmentLocalState } from '../types.js'

/**
 * 导入完成后判断附件原件是否在本机：
 * - 图片原件已解压写库（stored）→ 没有缺失标记；
 * - 图片没写库且本次关掉了「导入图片」→ skipped（图片未随本次导入）；
 * - 其余（图片在包里缺失/损坏、文档原件本来就不随官方导出包）→ missing。
 */
export const importedAttachmentState = (
  isImage: boolean,
  stored: boolean,
  includeImages: boolean
): AttachmentLocalState | undefined => {
  if (stored) {
    return undefined
  }
  return isImage && !includeImages ? 'skipped' : 'missing'
}
