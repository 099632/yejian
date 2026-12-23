import type { MemoryNote } from './types.js'

/** 注入预算：按字符粗估，避免记忆把 system 撑爆。 */
export const NOTE_PROMPT_BUDGET_CHARS = 12_000

const isActive = (note: MemoryNote) => (note.status ?? 'active') === 'active'

/**
 * 记忆分层注入的选择器（纯函数，便于测试）：
 * 1. pinned / 手写笔记：每轮必注入；
 * 2. 有关键词的 active 笔记：最近对话命中才注入；
 * 3. 剩余预算用最近的 active 笔记补足；
 * 4. pending / archived 默认不注入。
 *
 * 旧笔记没有 keys、也没有 pinned 时，会走“最近补足”，保持原来的全量行为。
 */
export const selectNotesForPrompt = (
  notes: MemoryNote[],
  recentText: string,
  budgetChars = NOTE_PROMPT_BUDGET_CHARS
): MemoryNote[] => {
  const selected: MemoryNote[] = []
  const seen = new Set<string>()
  let used = 0
  const push = (note: MemoryNote) => {
    if (seen.has(note.id) || !isActive(note)) {
      return
    }
    if (used + note.text.length > budgetChars && selected.length > 0) {
      return
    }
    seen.add(note.id)
    selected.push(note)
    used += note.text.length
  }

  // L1 锁定事实 / 手写笔记
  for (const note of notes) {
    if (note.pinned || note.source === 'manual') {
      push(note)
    }
  }

  // L3 关键词命中
  const haystack = recentText.toLowerCase()
  for (const note of notes) {
    if (!note.keys?.length || note.pinned || note.source === 'manual') {
      continue
    }
    const hit = note.keys.some((key) => {
      const needle = key.trim().toLowerCase()
      return needle.length >= 2 && haystack.includes(needle)
    })
    if (hit) {
      push(note)
    }
  }

  // L3 最近补足：新笔记优先；有关键词时只补到预算的 60%，避免又变回全量注入。
  const hasKeyed = notes.some((note) => (note.keys?.length ?? 0) > 0)
  const fillBudget = hasKeyed ? Math.floor(budgetChars * 0.6) : budgetChars
  const rest = notes
    .filter((note) => !note.pinned && note.source !== 'manual')
    .sort((a, b) => b.createdAt - a.createdAt)
  for (const note of rest) {
    if (hasKeyed && used >= fillBudget && selected.length > 0) {
      break
    }
    push(note)
  }

  return selected
}
