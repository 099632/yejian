/**
 * 非官方站点的文档附件：不上传服务器，客户端直接把文字解析出来，
 * 以文本块形式发给模型（图片另有内联 base64 通道）。
 * - TXT / MD / CSV / TSV / JSON / HTML / 代码类：按 UTF-8 读文字
 * - DOCX：复用角色卡导入的解析器（extractDocxText）
 * - PDF：客户端没有解析器，返回 null，由调用方给明确提示（官方 DeepSeek 仍走 Files API）
 */

import { extractDocxText } from './settingDocs.js'

/** 内联文字上限：超过只取前面部分，防止单个文件吃掉全部上下文 */
export const MAX_INLINE_DOC_CHARS = 40_000

export const isPdfName = (name: string): boolean => name.toLowerCase().endsWith('.pdf')

/** 读取文档文字；不支持（PDF）或读不出来时返回 null */
export const extractAttachmentText = async (blob: Blob, name: string): Promise<string | null> => {
  const lower = name.toLowerCase()
  if (isPdfName(name)) {
    return null
  }
  try {
    if (lower.endsWith('.docx')) {
      const buffer = await (blob as File).arrayBuffer()
      const text = extractDocxText(buffer)
      return text.trim() ? text : null
    }
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(await blob.arrayBuffer())
    const text = decoded.trim()
    return text ? text : null
  } catch {
    return null
  }
}

/** 截取前 N 字，并注明被截断（模型看到的事实） */
export const capInlineDocText = (text: string, note: string): string => {
  if (text.length <= MAX_INLINE_DOC_CHARS) {
    return text
  }
  return `${text.slice(0, MAX_INLINE_DOC_CHARS)}\n\n${note}`
}
