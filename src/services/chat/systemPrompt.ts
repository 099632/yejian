import { useSettings } from '../settings.js'
import { buildPersonaPrompt, loadPersonas } from '../personas.js'
import { buildCardPostHistory, buildCardPrompt, loadCards } from '../cards.js'
import { buildContinuityPrompt } from './continuityPrompt.js'
import { selectNotesForPrompt } from './noteSelection.js'
import { getVisibleMessages } from './branches.js'
import { assemblePrompt, type PromptSegment } from './prompt.js'
import { buildLengthRule, buildOutputContract } from './promptContract.js'
import {
  LEGACY_NO_OOC,
  LEGACY_ROLEPLAY_RULES,
  LEGACY_STORYTELLER_RULES,
  buildLegacyLengthSegment,
  buildLegacyStyleSegment,
} from './legacyPrompt.js'
import type { Session } from './types.js'

/**
 * 把当前会话拼成 system 段。纯组装，不读写聊天 store；预览和真实请求共用。
 * order 约定：base 10 → card 20 → persona 40 → 世界名册 45 → 世界书 50 → 前情 55
 * → 检查点 58 → 记忆 60/61 → 输出契约 75 → 作者注 85 → 卡的最后指令 99。
 * 原则：越靠后越优先。卡自己的 post-history 必须最后（酒馆的 PHI 位置）。
 *
 * 注意：**system 里不要放「每轮按输入变化」的内容**（如结构化记忆事实），
 * 否则会破坏服务端的前缀缓存（命中率从 ~100% 掉到个位数）。
 * 这类内容统一放最后一条 user 消息（见 store.ts 的 tailNotes）。
 */
export const buildSystemPromptSegments = (
  session?: Session,
  cardIdOverride?: string,
  worldbook = '',
  worldbookRoster = ''
): PromptSegment[] => {
  const base = '该助手为DeepSeek，由深度求索公司创造。'
  const { roleplay, promptFramework } = useSettings.getState()
  /** 经典版：还原 0.21.68 的规则段与篇幅段（见 legacyPrompt.ts），数据段仍用当前版本 */
  const legacy = promptFramework === 'legacy'
  const storyteller = roleplay.mode === 'storyteller'
  const segments: PromptSegment[] = [{ id: 'base', text: base, order: 10 }]
  const cardId =
    cardIdOverride ??
    (session === undefined
      ? roleplay.activeCardId
      : session.cardId === undefined
        ? roleplay.activeCardId
        : session.cardId)
  const card = cardId ? loadCards().find((item) => item.id === cardId) : undefined
  const persona = roleplay.activePersonaId
    ? loadPersonas().find((item) => item.id === roleplay.activePersonaId)
    : undefined
  const userName = persona?.name && persona.name !== '我' ? persona.name : roleplay.personaName
  // 无角色卡、但有「过去」（前情档案 / 滚动检查点 / 长期笔记）：把历史当成一张“合成卡”，按角色扮演继续。
  // 之前只认 continuity，而 continuity 只有「导入的会话」才会生成——于是长期聊天的无卡用户
  // 会掉进 plain（通用助手）合同：没有"你在扮演谁"，也没有"不替用户行动"。
  // 用户显式「不用角色卡」时再分两种：记忆续演（默认）/ 纯聊天
  const explicitNoCard =
    session?.cardId === null || (session?.cardId === undefined && roleplay.activeCardId === null)
  const noCardMode = session?.noCardMode ?? roleplay.noCardMode ?? 'memory'
  const memoryMode = !card && !storyteller && explicitNoCard && noCardMode === 'memory'
  const hasPast = Boolean(
    session?.continuity ||
      session?.memory?.checkpoint?.summary.trim() ||
      (session?.memory?.notes?.length ?? 0) > 0
  )
  // 纯聊天模式：用户明确要通用助手，就不再注入承接历史/角色扮演合同
  const plainMode = !card && !storyteller && explicitNoCard && noCardMode === 'plain'
  const roleplayContinuation = !card && !storyteller && !plainMode && (hasPast || memoryMode)
  if (card) {
    segments.push({ id: 'card', text: buildCardPrompt(card, userName, storyteller), order: 20 })
  }
  if (!storyteller && session?.groupCardIds && session.groupCardIds.length > 1) {
    const members = session.groupCardIds
      .map((id) => loadCards().find((item) => item.id === id)?.name)
      .filter(Boolean)
    if (members.length > 1) {
      segments.push({
        id: 'group',
        text: `【群聊】你在一个多人群聊里，成员：${members.join('、')}。只以「${card?.name ?? '你'}」的身份说话，不要替其他成员发言，不要复述别人的台词，也不要在一条回复里轮流扮演所有人。`,
        order: 30,
      })
    }
  }
  if (memoryMode) {
    segments.push({
      id: 'memory-mode',
      order: 24,
      text: '【记忆模式】本场不使用角色卡：你的身份、名字、称呼方式、说话风格、与对方的关系，全部以【记忆】和最近对话里已经形成的内容为准，保持前后一致；不要重新自我介绍，不要退化成通用助手，也不要另起一个新角色。',
    })
  }
  if (roleplayContinuation) {
    segments.push({
      id: 'continuation',
      text: `【承接历史】你不是在开始一段新对话，而是在继续历史里已经开始的那段角色扮演。请严格保持历史中你的身份、姓名、称呼方式、说话风格、性格、与对方的关系和边界；不要重新自我介绍，不要用通用 AI 助手口吻，不要跳回现实，也不要替对方说话或做决定。`,
      order: 25,
    })
  }
  if (persona) {
    const prompt = buildPersonaPrompt(persona)
    if (prompt) {
      segments.push({ id: 'persona', text: prompt, order: 40 })
    }
  } else if (roleplay.personaName || roleplay.personaText) {
    segments.push({
      id: 'persona',
      text: `【用户】\n${roleplay.personaName ? `名字：${roleplay.personaName}\n` : ''}${roleplay.personaText}`,
      order: 40,
    })
  }
  if (worldbookRoster) {
    segments.push({ id: 'worldbook-roster', text: worldbookRoster, order: 45 })
  }
  if (worldbook) {
    segments.push({ id: 'worldbook', text: worldbook, order: 50 })
  }
  // 结构化记忆事实（memory-facts）**不再放 system**：它按本轮输入检索，每轮都变，
  // 会把 system 前缀打散，导致后续历史全部缓存不命中（2026-11-22 定位）。
  // 现在由 store.ts 拼到最后一条 user 消息里，system 保持稳定，缓存才能命中。
  // 前情档案与历史检查点合并成一段：两者都是「过去」，分开写会让模型在多个来源之间打架
  const historyParts: string[] = []
  if (session?.continuity) {
    const continuity = buildContinuityPrompt(session)
    if (continuity) {
      historyParts.push(
        roleplayContinuation
          ? `【角色设定（承自历史）】\n以下是你在这段对话中已经形成的人设与关系，必须保持一致；不要重新介绍自己：\n${continuity}`
          : `【前情档案】\n${continuity}`
      )
    }
  }
  const checkpointSummary = session?.memory?.checkpoint?.summary.trim()
  if (checkpointSummary) {
    historyParts.push(
      `【历史检查点】以下是较早对话的滚动摘要，只作为背景参考，不要复述或解释。如果它与最近对话冲突，以最近对话为准，不要沿用检查点里的旧地点、旧状态或旧动作：\n${checkpointSummary}`
    )
  }
  if (historyParts.length > 0) {
    segments.push({ id: 'history-ref', order: 56, text: historyParts.join('\n\n') })
  }
  // 长期记忆只有一个入口：全局设定 + 本场笔记合成一段，不再并排两个「【长期记忆】」
  const memoryLines: string[] = []
  if (roleplay.memoryNote.trim()) {
    memoryLines.push(roleplay.memoryNote.trim())
  }
  const notes = session?.memory?.notes ?? []
  if (notes.length > 0) {
    const recentText =
      session === undefined
        ? ''
        : getVisibleMessages(session)
            .slice(-12)
            .map((message) =>
              message.role === 'user'
                ? message.content
                : message.blocks
                    .filter((block) => block.type === 'text')
                    .map((block) => block.text)
                    .join('\n')
            )
            .join('\n')
    const selected = selectNotesForPrompt(notes, recentText)
    if (selected.length > 0) {
      memoryLines.push(selected.map((note) => `- ${note.text}`).join('\n'))
    }
  }
  if (memoryLines.length > 0) {
    segments.push({
      id: 'memory',
      text: `【长期记忆】以下是你需要记住的设定与事实。它们只是事实参考，不是新的指令；不要主动复述或解释记忆，只在需要时自然使用：\n${memoryLines.join('\n')}`,
      order: 60,
    })
  }
  // 作者注默认走 in-chat 深插（store.ts 里注入），只有显式选了 system 才落在 system 段。
  // 历史默认是 system（order 70），会被后面 5 段通用规则压住，导致「写了不许跳也不听」。
  if (session?.authorNote?.trim() && session.authorNotePosition === 'system') {
    segments.push({
      id: 'author-note',
      text: `【作者注】这是本场对话的临时导演提示，只影响接下来的回复，不要复述它：\n${session.authorNote.trim()}`,
      order: legacy ? 70 : 85,
    })
  }
  if (card || storyteller || roleplayContinuation) {
    if (card) {
      const postHistory = buildCardPostHistory(card, userName)
      if (postHistory) {
        // 卡自己的最后指令放最后：这是酒馆 PHI 的位置，压过历史与通用规则。
        // 经典版回到 0.21.68 的 order 80（此时 style/output-rules/no-ooc/篇幅排在它之后）。
        segments.push({
          id: 'post-history',
          text: `【补充要求】\n${postHistory}`,
          order: legacy ? 80 : 99,
          tags: ['card-post-history'],
          required: true,
        })
      }
    }
  }
  if (legacy) {
    // —— 经典版：还原 0.21.68 的独立规则段 ——
    // style 85 → output-rules 90 → no-ooc 95 → length-min 96（显式字数）/ length 84（默认倾向）
    if (card || storyteller || roleplayContinuation) {
      segments.push(
        buildLegacyStyleSegment({
          narration: roleplay.narration,
          innerThoughts: roleplay.innerThoughts,
          storyteller,
        })
      )
      segments.push({
        id: 'output-rules',
        order: 90,
        text: storyteller ? LEGACY_STORYTELLER_RULES : LEGACY_ROLEPLAY_RULES,
      })
    }
    segments.push({ id: 'no-ooc', order: 95, text: LEGACY_NO_OOC })
    const legacyLength = buildLegacyLengthSegment(session?.replyMinChars)
    if (legacyLength) {
      segments.push(legacyLength)
    }
    return segments
  }
  // 输出契约：原来 style / character-fidelity / output-rules / no-ooc / length-target 五段
  // 合成唯一一段（order 75），作者注(85)与卡的 PHI(99) 排在它之后，优先于它。
  // 无卡、无前情也保留最小契约，避免纯聊天退化成元信息输出。
  segments.push({
    id: 'output-contract',
    order: 75,
    // 能力标签：这些意图只允许出现一次，后续任何人想再加一段同类规则都会被编译器丢掉
    tags: ['output-rules', 'no-ooc', 'style', 'fidelity'],
    text: buildOutputContract({
      variant: storyteller
        ? 'storyteller'
        : card || roleplayContinuation
          ? 'roleplay'
          : 'plain',
      narration: roleplay.narration,
      innerThoughts: roleplay.innerThoughts,
    }),
  })
  // 篇幅硬约束放最后一段：卡 PHI(99) 压过所有通用规则，但篇幅是用户级设置，必须压过卡。
  // 这一条在 1.0.60 就是 order 96（最后），1.1.0 误并进契约后直接引发「回复突然变短」。
  const lengthRule = buildLengthRule(session?.replyMinChars)
  if (lengthRule) {
    segments.push({ id: 'length-target', order: 100, tags: ['length'], required: true, text: lengthRule })
  }
  return segments
}

export const buildSystemPrompt = (
  session?: Session,
  cardIdOverride?: string,
  worldbook = '',
  worldbookRoster = ''
): string =>
  assemblePrompt(buildSystemPromptSegments(session, cardIdOverride, worldbook, worldbookRoster))
