import type { WriteChapter, WriteProject } from '../../core/write/types.js'
import { buildDocx, type DocxBlock } from '../docx.js'
import { downloadBlob, downloadText, safeFileName } from '../download.js'

export type WriteExportFormat = 'docx' | 'md' | 'txt'

const markdownBlocks = (markdown: string): DocxBlock[] =>
  markdown.split('\n').map((line) => {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      return { text: heading[2], heading: heading[1].length as 1 | 2 | 3 }
    }
    return { text: line }
  })

/** 执笔作品 → Markdown：作品设定 + 章节正文（导出分析/创作后的成品） */
export const writeProjectMarkdown = (project: WriteProject, chapters: WriteChapter[]): string => {
  const lines: string[] = [`# ${project.title}`, '']
  const meta = [project.genre, project.tone].filter(Boolean).join(' · ')
  if (meta) {
    lines.push(meta, '')
  }
  if (project.premise?.trim()) {
    lines.push(project.premise.trim(), '')
  }
  const entries = (project.entries ?? []).filter((entry) => entry.enabled)
  if (entries.length > 0) {
    lines.push('## 设定', '')
    for (const entry of entries) {
      lines.push(`### ${entry.title}`, '', entry.content.trim(), '')
    }
  }
  const ordered = [...chapters].sort((a, b) => a.index - b.index)
  for (const chapter of ordered) {
    lines.push(`## ${chapter.title}`, '')
    if (chapter.content?.trim()) {
      lines.push(chapter.content.trim(), '')
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export const writeProjectText = (project: WriteProject, chapters: WriteChapter[]): string =>
  writeProjectMarkdown(project, chapters)
    .split('\n')
    .map((line) => line.replace(/^#{1,3}\s*/, ''))
    .join('\n')

/** 导出作品：Word / Markdown / TXT */
export const exportWriteProject = (
  project: WriteProject,
  chapters: WriteChapter[],
  format: WriteExportFormat
) => {
  const base = safeFileName(`夜笺-作品-${project.title}`)
  const markdown = writeProjectMarkdown(project, chapters)
  if (format === 'md') {
    downloadText(`${base}.md`, markdown, 'text/markdown')
    return
  }
  if (format === 'txt') {
    downloadText(`${base}.txt`, writeProjectText(project, chapters), 'text/plain')
    return
  }
  downloadBlob(`${base}.docx`, buildDocx(markdownBlocks(markdown)))
}
