/**
 * 把一条会话导出成多种格式（纯文字，不含附件原件）。
 * - md / html：人看得懂、可分享
 * - json：完整结构化数据
 * - txt：纯文字
 */
import type { Message, Session } from './types.js'
import { downloadText, safeFileName } from '../download.js'
import { getNativeBackupFolder, saveToNativeBackupFolder } from '../nativeBackup.js'

export type ExportFormat = 'md' | 'html' | 'json' | 'txt'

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

const messagePairs = (session: Session): Array<{ role: 'user' | 'assistant'; text: string }> => {
  const pairs: Array<{ role: 'user' | 'assistant'; text: string }> = []
  for (const message of session.messages) {
    const text = textOf(message)
    if (text) {
      pairs.push({ role: message.role === 'user' ? 'user' : 'assistant', text })
    }
  }
  return pairs
}

/** 会话 → Markdown */
export const sessionToMarkdown = (session: Session): string => {
  const lines: string[] = [`# ${session.title || '未命名对话'}`, '']
  for (const { role, text } of messagePairs(session)) {
    lines.push(role === 'user' ? '## 我' : '## AI', '', text, '')
  }
  return lines.join('\n')
}

/** 会话 → 纯文本 */
export const sessionToText = (session: Session): string => {
  const lines: string[] = [session.title || '未命名对话', '']
  for (const { role, text } of messagePairs(session)) {
    lines.push(role === 'user' ? '我：' : 'AI：', text, '')
  }
  return lines.join('\n')
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** 会话 → 独立 HTML 文件 */
export const sessionToHtml = (session: Session): string => {
  const body = messagePairs(session)
    .map(
      ({ role, text }) =>
        `<div class="msg ${role}"><div class="role">${role === 'user' ? '我' : 'AI'}</div><div class="text">${escapeHtml(text).replace(/\n/g, '<br>')}</div></div>`
    )
    .join('\n')
  const title = escapeHtml(session.title || '夜笺对话')
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>body{font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:760px;margin:0 auto;padding:24px;line-height:1.7;color:#1b1d21;background:#f7f8fa}.title{font-size:22px;font-weight:700;margin:0 0 20px}.msg{margin:0 0 18px;padding:12px 14px;border-radius:12px;background:#fff;border:1px solid #e5e7eb}.msg.user{background:#eef2ff;border-color:#c7d2fe}.role{font-size:12px;font-weight:700;color:#4d6bfe;margin-bottom:4px}.text{white-space:pre-wrap;word-break:break-word}</style></head><body><h1 class="title">${title}</h1>${body}</body></html>`
}

/** 产物：文件名 / 内容 / MIME */
export const buildSessionFile = (
  session: Session,
  format: ExportFormat
): { name: string; content: string; mime: string } => {
  const base = safeFileName(session.title || '夜笺对话')
  if (format === 'json') {
    return { name: `${base}.json`, content: JSON.stringify(session, null, 2), mime: 'application/json' }
  }
  if (format === 'html') {
    return { name: `${base}.html`, content: sessionToHtml(session), mime: 'text/html' }
  }
  if (format === 'txt') {
    return { name: `${base}.txt`, content: sessionToText(session), mime: 'text/plain' }
  }
  return { name: `${base}.md`, content: sessionToMarkdown(session), mime: 'text/markdown' }
}

/**
 * 导出当前会话：
 * - 设了自定义备份文件夹 → 写进那个文件夹（APK）
 * - 没设置 → 走下载（浏览器/APK 都落「下载」目录）
 */
export const exportSession = (session: Session, format: ExportFormat): boolean => {
  try {
    const file = buildSessionFile(session, format)
    if (getNativeBackupFolder()) {
      return saveToNativeBackupFolder(file.name, file.content)
    }
    downloadText(file.name, file.content, file.mime)
    return true
  } catch {
    return false
  }
}
