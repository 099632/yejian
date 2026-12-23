import type { WorldPack } from '../../core/world/types.js'
import { buildDocx, type DocxBlock } from '../docx.js'
import { downloadBlob, downloadText, safeFileName } from '../download.js'

export type WorldExportFormat = 'docx' | 'md' | 'txt' | 'json'

const ROLE_TEXT: Record<string, string> = {
  companion: '同伴',
  resident: '居民',
  npc: 'NPC',
  antagonist: '对手',
}

const roleOf = (role: string) => ROLE_TEXT[role] ?? role

const markdownBlocks = (markdown: string): DocxBlock[] =>
  markdown.split('\n').map((line) => {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line)
    if (heading) {
      return { text: heading[2], heading: heading[1].length as 1 | 2 | 3 }
    }
    return { text: line }
  })

/** 世界包 → Markdown（导出的是「分析后的结构化结果」，不是原始文档） */
export const worldPackMarkdown = (pack: WorldPack): string => {
  const lines: string[] = [`# ${pack.title}`, '']
  const meta = [pack.genre, pack.tone, pack.author ? `作者：${pack.author}` : '']
    .filter(Boolean)
    .join(' · ')
  if (meta) {
    lines.push(meta, '')
  }
  if (pack.description) {
    lines.push(pack.description, '')
  }
  if (pack.background?.trim()) {
    lines.push('## 世界观', '', pack.background.trim(), '')
  }
  const taboos = pack.rules.taboos ?? []
  if (taboos.length > 0) {
    lines.push('## 规则与禁忌', '', ...taboos.map((item) => `- ${item}`), '')
  }
  if (pack.rules.opening?.trim()) {
    lines.push('## 开场', '', pack.rules.opening.trim(), '')
  }
  if (pack.cast.length > 0) {
    lines.push('## 人物', '')
    for (const member of pack.cast) {
      lines.push(`### ${member.name}（${roleOf(member.role)}）`, '')
      if (member.persona.public) {
        lines.push(`- 公开人设：${member.persona.public}`)
      }
      if (member.persona.private) {
        lines.push(`- 私下动机：${member.persona.private}`)
      }
      if (member.persona.speech) {
        lines.push(`- 说话方式：${member.persona.speech}`)
      }
      if (member.persona.boundaries?.length) {
        lines.push(`- 底线：${member.persona.boundaries.join('；')}`)
      }
      const home = pack.locations.find((item) => item.id === member.home)?.name
      if (home) {
        lines.push(`- 常驻：${home}`)
      }
      const schedule = (member.schedule ?? [])
        .map((slot) => {
          const place = pack.locations.find((item) => item.id === slot.locationId)?.name ?? slot.locationId
          return `${slot.at} ${place}${slot.activity ? `（${slot.activity}）` : ''}`
        })
        .join('；')
      if (schedule) {
        lines.push(`- 日程：${schedule}`)
      }
      if (member.knowledge?.length) {
        lines.push(`- 知道：${member.knowledge.join('；')}`)
      }
      lines.push('')
    }
  }
  if (pack.locations.length > 0) {
    lines.push('## 地点', '')
    for (const location of pack.locations) {
      lines.push(`- ${location.name}${location.description ? `：${location.description}` : ''}`)
    }
    lines.push('')
  }
  const lore = pack.lore ?? []
  if (lore.length > 0) {
    lines.push('## 设定', '')
    for (const entry of lore) {
      lines.push(`### ${entry.title}`, '', entry.content.trim(), '')
    }
  }
  const hooks = pack.hooks ?? []
  if (hooks.length > 0) {
    lines.push('## 事件钩子', '')
    for (const hook of hooks) {
      lines.push(`- ${hook.title}：${hook.narrative.brief}`)
    }
    lines.push('')
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

/** 纯文本：去掉 Markdown 记号，方便发给别人看或存草稿 */
export const worldPackText = (pack: WorldPack): string =>
  worldPackMarkdown(pack)
    .split('\n')
    .map((line) => line.replace(/^#{1,3}\s*/, '').replace(/^- /, '· '))
    .join('\n')

export const worldPackJson = (pack: WorldPack): string => JSON.stringify(pack, null, 2) + '\n'

/** 导出世界包：Word / Markdown / TXT / JSON（JSON 可再导入） */
export const exportWorldPack = (pack: WorldPack, format: WorldExportFormat) => {
  const base = safeFileName(`夜笺-世界包-${pack.title}`)
  if (format === 'json') {
    downloadText(`${base}.json`, worldPackJson(pack), 'application/json')
    return
  }
  if (format === 'md') {
    downloadText(`${base}.md`, worldPackMarkdown(pack), 'text/markdown')
    return
  }
  if (format === 'txt') {
    downloadText(`${base}.txt`, worldPackText(pack), 'text/plain')
    return
  }
  downloadBlob(`${base}.docx`, buildDocx(markdownBlocks(worldPackMarkdown(pack))))
}
