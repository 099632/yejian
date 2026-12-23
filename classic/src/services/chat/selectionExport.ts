import { zipSync, strToU8 } from 'fflate'
import type { Message, Session } from './types.js'

/**
 * 多选消息导出：把选中的消息按顺序导出成 TXT / Markdown / JSON / Word(.docx)。
 * 只导出文字与附件文件名，不含图片/附件原件。
 */

const textOf = (message: Message): string => {
  if (message.role === 'user') {
    return message.content
  }
  const parts: string[] = []
  for (const block of message.blocks) {
    if (block.type === 'text' && block.text.length > 0) {
      parts.push(block.text)
    }
  }
  return parts.join('\n').trim()
}

const attachmentNames = (message: Message): string[] => {
  if (message.role !== 'user') {
    return []
  }
  return message.files.map((file) => file.name).filter((name) => name.length > 0)
}

export type SelectionEntry = {
  role: 'user' | 'assistant'
  text: string
  at: number
  attachments: string[]
}

/** 按会话顺序取出选中的消息（忽略已被删除的 id） */
export const selectionEntries = (session: Session, ids: readonly string[]): SelectionEntry[] => {
  const wanted = new Set(ids)
  const entries: SelectionEntry[] = []
  for (const message of session.messages) {
    if (!wanted.has(message.id)) {
      continue
    }
    const text = textOf(message)
    const attachments = attachmentNames(message)
    if (!text && attachments.length === 0) {
      continue
    }
    entries.push({
      role: message.role === 'user' ? 'user' : 'assistant',
      text,
      at: message.createdAt,
      attachments,
    })
  }
  return entries
}

const roleLabel = (entry: SelectionEntry, aiName: string): string =>
  entry.role === 'user' ? '我' : aiName

const stamp = (): string => {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`
}

/** 纯文本：适合直接粘贴进 DeepSeek 官方 App 继续聊 */
export const selectionToText = (session: Session, ids: readonly string[], aiName = 'AI'): string => {
  const entries = selectionEntries(session, ids)
  const lines: string[] = [`《${session.title || '未命名对话'}》 · 导出 ${stamp()}`, '']
  for (const entry of entries) {
    lines.push(`${roleLabel(entry, aiName)}：`)
    if (entry.text) {
      lines.push(entry.text)
    }
    if (entry.attachments.length > 0) {
      lines.push(`（附件：${entry.attachments.join('、')}）`)
    }
    lines.push('')
  }
  return lines.join('\n').trimEnd() + '\n'
}

/** Markdown：保留原文的段落与代码块，适合分享/留档 */
export const selectionToMarkdown = (
  session: Session,
  ids: readonly string[],
  aiName = 'AI'
): string => {
  const entries = selectionEntries(session, ids)
  const lines: string[] = [`# ${session.title || '未命名对话'}`, '', `> 导出时间：${stamp()}`, '']
  for (const entry of entries) {
    lines.push(`## ${roleLabel(entry, aiName)}`, '')
    if (entry.text) {
      lines.push(entry.text)
    }
    if (entry.attachments.length > 0) {
      lines.push('', `_附件：${entry.attachments.join('、')}_`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

/** JSON：结构化数据，方便脚本/其它工具处理 */
export const selectionToJson = (session: Session, ids: readonly string[], aiName = 'AI'): string =>
  JSON.stringify(
    {
      app: '夜笺',
      session: { id: session.id, title: session.title ?? '' },
      exportedAt: new Date().toISOString(),
      aiName,
      messages: selectionEntries(session, ids).map((entry) => ({
        role: entry.role,
        speaker: roleLabel(entry, aiName),
        text: entry.text,
        at: new Date(entry.at).toISOString(),
        attachments: entry.attachments,
      })),
    },
    null,
    2
  )

const escapeXml = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // oxlint-disable-next-line no-control-regex -- XML 1.0 excludes these control characters.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')

const paragraphXml = (text: string, bold: boolean): string => {
  const run = `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`
  return `<w:p>${run}</w:p>`
}

/**
 * Word(.docx)：用 fflate 直接拼一个最小可用的 docx（不引入新依赖）。
 * 标题 + 导出时间 + 每条消息的说话人加粗，正文分段。
 */
export const selectionToDocx = (
  session: Session,
  ids: readonly string[],
  aiName = 'AI'
): Uint8Array => {
  const entries = selectionEntries(session, ids)
  const paragraphs: string[] = [
    paragraphXml(session.title || '未命名对话', true),
    paragraphXml(`导出时间：${stamp()}`, false),
  ]
  for (const entry of entries) {
    paragraphs.push(paragraphXml(roleLabel(entry, aiName), true))
    for (const line of (entry.text || '（无文字）').split(/\r?\n/)) {
      paragraphs.push(paragraphXml(line, false))
    }
    if (entry.attachments.length > 0) {
      paragraphs.push(paragraphXml(`附件：${entry.attachments.join('、')}`, false))
    }
  }
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.join('')}<w:sectPr/></w:body></w:document>`
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`
  return zipSync(
    {
      '[Content_Types].xml': strToU8(contentTypes),
      '_rels/.rels': strToU8(rels),
      'word/document.xml': strToU8(document),
    },
    { level: 6 }
  )
}

export type SelectionExportFormat = 'txt' | 'md' | 'json' | 'docx'

export const selectionExportFilename = (
  session: Session,
  format: SelectionExportFormat
): string => {
  const safe = (session.title || '夜笺对话')
    .replace(/[\\/:*?"<>|\r\n]/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 40)
  const day = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  const date = `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}`
  return `${safe || '夜笺对话'}-选中消息-${date}.${format}`
}
