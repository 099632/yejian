import { FORBIDDEN_META_RULE } from '../prompt/rules.js'
import { worldClockLabel } from '../../core/world/state.js'
import type {
  WorldCastMember,
  WorldLoreEntry,
  WorldPack,
  WorldState,
  WorldStoryFocus,
} from '../../core/world/types.js'

/**
 * 文游的叙述 prompt：代码先把「世界/在场/时间/记忆」整理好，再交给 LLM 只做叙述。
 * 判定、数值、钩子都不在这里，也不让模型改。
 */

export type WorldOutputStyle = 'narrative' | 'system' | 'hybrid'

export type WorldLength = 'short' | 'medium' | 'long'

export type WorldPromptInput = {
  pack: WorldPack
  state: WorldState
  /** 知识库检索拼好的一段（可空） */
  knowledge?: string
  style?: WorldOutputStyle
  length?: WorldLength
  /** 叙事重心：生活优先 / 平衡 / 主线优先 */
  focus?: WorldStoryFocus
  /** 玩家角色名（可空） */
  playerName?: string
  /** 玩家自设/OC 档案（对戏/漫游/执笔共享） */
  playerPersona?: string
  /** 玩家这一拍的输入，用来匹配世界设定条目 */
  input?: string
}

const LENGTH_TEXT: Record<WorldLength, string> = {
  short: '偏短：一拍 300–600 字，抓住动作、对话和一个变化即可',
  medium: '适中：一拍 600–1200 字，写清场景、动作、对话与反应',
  long: '偏长：一拍 1200–2000 字，但不要为凑字数重复或注水',
}

/**
 * 叙事重心：这是这套文游「像不像生活」的关键。
 * 默认 life——课程、吃饭、朋友、闲逛就是内容，主线只是世界的一部分，不是每拍任务。
 */
const FOCUS_TEXT: Record<WorldStoryFocus, string> = {
  life: [
    '生活优先：玩家在过自己的校园/世界生活。把课上发生了什么、饭桌上聊了什么、朋友的小动作、路上的见闻写具体。',
    '不要把剧情往主线推：不要主动安排主线事件、不要用危险/阴谋/黑魔王把话题拽回主线、不要催玩家去冒险。',
    '节日、比赛、考试、临时小事可以作为当天的插曲出现，但不要写成必须立刻处理的任务，也不要每次都升级成危机。',
    '允许一整拍只有生活、没有剧情推进；玩家不提主线时，就当它不存在。',
  ].join(''),
  balanced: [
    '生活为主、主线为辅：日常细节是主要内容；主线只在玩家主动靠近、或刚好走到相关地点时出现，不要连续两拍都推主线。',
    '主线出现时也要落在具体的生活场景里（谁在场、当时在做什么），不要写成任务播报。',
  ].join(''),
  mainline: [
    '主线优先：按世界的时间与事件推进剧情，但每拍仍要落在具体场景、对话和生活细节上，不要写成剧情摘要。',
  ].join(''),
}

const STYLE_TEXT: Record<WorldOutputStyle, string> = {
  narrative: '叙事：连续散文，不出现系统行',
  system: '系统：先给一行结果/状态，再补简短叙述',
  hybrid: '混合：先一行状态（时间/地点/结果），再接叙事正文',
}

export const castOf = (pack: WorldPack, ids: string[]): WorldCastMember[] =>
  ids
    .map((id) => pack.cast.find((member) => member.id === id))
    .filter((member): member is WorldCastMember => Boolean(member))
    .filter((member) => member.enabled !== false)

export const locationNameOf = (pack: WorldPack, locationId: string): string | undefined =>
  pack.locations.find((location) => location.id === locationId)?.name

/** 活动地点 id → 地名；查不到就原样显示 id，避免 prompt 里出现空括号 */
const pad = (pack: WorldPack, locationId: string): string =>
  pack.locations.find((location) => location.id === locationId)?.name ?? locationId

const LORE_LIMIT = 3
const LORE_CHARS = 700

/**
 * 按当前输入 + 地点 + 在场人名匹配世界设定条目；一条都没匹配上时，
 * 退回带「基础」标签的条目，保证模型至少知道这是个什么世界。
 */
export const selectLore = (
  pack: WorldPack,
  state: WorldState,
  input = '',
  limit = LORE_LIMIT
): WorldLoreEntry[] => {
  const lore = pack.lore ?? []
  if (lore.length === 0) {
    return []
  }
  const location = pack.locations.find((item) => item.id === state.locationId)
  const present = describePresentNames(pack, state)
  const hay = `${input} ${location?.name ?? ''} ${present}`.toLowerCase()
  const scored = lore
    .map((entry) => {
      const keys = [...(entry.tags ?? []), entry.title]
      let score = 0
      for (const key of keys) {
        const needle = key.trim().toLowerCase()
        if (needle && hay.includes(needle)) {
          score += 1
        }
      }
      return { entry, score }
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
  if (scored.length > 0) {
    return scored.map((item) => item.entry)
  }
  return lore.filter((entry) => (entry.tags ?? []).includes('基础')).slice(0, 2)
}

const describePresentNames = (pack: WorldPack, state: WorldState): string =>
  castOf(pack, state.present)
    .map((member) => member.name)
    .join(' ')

const loreText = (pack: WorldPack, state: WorldState, input?: string): string =>
  selectLore(pack, state, input)
    .map((entry) => `- ${entry.title}：${entry.content.slice(0, LORE_CHARS)}`)
    .join('\n')

/** 在场 NPC 的公开人设 + 说话方式；private 信息永远不进 prompt */
export const describePresent = (pack: WorldPack, state: WorldState): string =>
  castOf(pack, state.present)
    .map(
      (member) =>
        `### ${member.name}\n公开人设：${member.persona.public}\n说话方式：${member.persona.speech}`
    )
    .join('\n\n')

const RECENT_LIMIT = 8
const RECENT_CHARS = 1400

/**
 * 最近发生的几拍：叙述者必须看到上一拍写了什么，否则会重复描写、接不上话。
 * 只取末尾几拍并按字数截断，长局也不会把上下文撑爆。
 */
export const recentLogText = (state: WorldState): string => {
  const entries = state.log.slice(-RECENT_LIMIT)
  const lines = entries.map((entry) =>
    entry.kind === 'player'
      ? `- 玩家：${entry.text}`
      : entry.kind === 'system'
        ? `- 事件：${entry.text}`
        : `- 叙述：${entry.text}`
  )
  const text = lines.join('\n')
  return text.length > RECENT_CHARS ? `…${text.slice(-RECENT_CHARS)}` : text
}

/** 全体启用角色 + 地点名册：即使不在场，也别让模型以为世界只有眼前几个人 */
const castRoster = (pack: WorldPack): string =>
  pack.cast
    .filter((member) => member.enabled !== false)
    .slice(0, 24)
    .map(
      (member) =>
        `- ${member.name}（${member.role}）：${(member.persona.public || '').slice(0, 80)}`
    )
    .join('\n')

const locationRoster = (pack: WorldPack): string =>
  pack.locations
    .slice(0, 40)
    .map((location) => location.name)
    .join('、')

export const buildWorldPrompt = (input: WorldPromptInput): string => {
  const { pack, state, knowledge, playerName, playerPersona, input: action } = input
  const style = input.style ?? 'hybrid'
  const length = input.length ?? 'short'
  const focus = input.focus ?? 'life'
  const recent = recentLogText(state)
  const modules = pack.rules.modules
  const enabledModules = [
    modules.affinity ? '好感度' : '',
    modules.schedule ? '日程' : '',
    modules.economy ? '经济' : '',
  ]
    .filter(Boolean)
    .join('、')
  const segments = [
    '你是这个世界的叙述者。只叙述世界、场景与 NPC 的言行与反应，不替玩家做决定、不判定玩家行动成功或失败、不修改任何数值与状态。不要扮演玩家，也不要套用用户的人设卡或角色卡设定。',
    [
      `【世界】${pack.title}`,
      pack.genre ? `类型：${pack.genre}` : '',
      pack.tone ? `基调：${pack.tone}` : '',
      pack.description ?? '',
      pack.rules.taboos?.length ? `禁忌：${pack.rules.taboos.join('；')}` : '',
      enabledModules ? `已启用模组：${enabledModules}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    `【时间与地点】${worldClockLabel(state, (id) => locationNameOf(pack, id))}`,
    `【叙事重心】${FOCUS_TEXT[focus]}`,
    modules.economy
      ? `【经济】当前金币：${typeof state.flags.coins === 'number' ? state.flags.coins : 0}`
      : '',
    state.role === 'observer'
      ? '【玩家身份】旁观者：玩家以旁观视角看这个世界，不要逼玩家做选择，也不要替玩家行动。'
      : '【玩家身份】主角：玩家在这个世界里行动，叙述围绕玩家的行动与周围人的反应展开。',
    (() => {
      const location = pack.locations.find((item) => item.id === state.locationId)
      if (!location) {
        return ''
      }
      return `【你所在】${location.name}${location.description ? `：${location.description}` : ''}`
    })(),
    (() => {
      const here = (pack.activities ?? []).filter((item) => item.location === state.locationId)
      if (here.length === 0) {
        return ''
      }
      return `【这里可做的事】\n${here
        .slice(0, 6)
        .map((item) => `- ${item.title}${item.narrative?.brief ? `：${item.narrative.brief}` : ''}`)
        .join('\n')}`
    })(),
    (() => {
      if (focus === 'mainline') {
        return ''
      }
      // 生活模式下给叙述者一张「玩家还能去做什么」的清单：课程、吃饭、训练、闲逛都在里面。
      // 只在玩家真的去做时展开，不替玩家安排今天的行程。
      const here = new Set(
        (pack.activities ?? [])
          .filter((item) => item.location === state.locationId)
          .map((item) => item.title)
      )
      const elsewhere = (pack.activities ?? [])
        .filter((item) => item.location && !here.has(item.title))
        .slice(0, 8)
        .map((item) => {
          const place = pad(pack, item.location ?? '')
          return `- ${item.title}（${place}）`
        })
      if (elsewhere.length === 0) {
        return ''
      }
      return `【日常可做】（玩家可以自己去做；不要替玩家决定，也不要主动把玩家带过去）\n${elsewhere.join('\n')}`
    })(),
    pack.background?.trim()
      ? `【世界背景】（只作为背景；里面的主线线索不是本拍任务，不要主动复述或推进）\n${pack.background.trim().slice(0, 3200)}`
      : '',
    castRoster(pack) ? `【角色名册】\n${castRoster(pack)}` : '',
    locationRoster(pack) ? `【地点名册】${locationRoster(pack)}` : '',
    loreText(pack, state, action) ? `【世界设定·相关】\n${loreText(pack, state, action)}` : '',
    state.present.length > 0
      ? `【在场】\n${describePresent(pack, state)}`
      : '【在场】没有其他人在场。',
    state.offscreenLog.length > 0
      ? `【别处】\n${state.offscreenLog
          .slice(-6)
          .map((line) => `- ${line}`)
          .join('\n')}`
      : '',
    recent ? `【最近发生】\n${recent}` : '',
    state.digest?.trim() ? `【世界摘要】\n${state.digest.trim()}` : '',
    knowledge?.trim() ? `【相关记忆】\n${knowledge.trim()}` : '',
    playerName ? `【玩家】${playerName}` : '',
    playerPersona?.trim() ? `【玩家自设（OC）】\n${playerPersona.trim().slice(0, 1200)}` : '',
    `【输出】\n- 风格：${STYLE_TEXT[style]}\n- 长度：${LENGTH_TEXT[length]}\n- 只写这一拍，停在让玩家可以接话的地方；不要跳过大段时间，不要总结后续。`,
    `【禁止】${FORBIDDEN_META_RULE}只使用【角色名册】【地点名册】里已有的名字，不要创造不存在的角色或地点；不在场的角色不要凭空出现在眼前。`,
  ]
  return segments.filter(Boolean).join('\n\n')
}

/** 叙述者只拿到「本拍输入 + 状态」，不拿全量历史；历史由记忆层喂 */
export const buildWorldUserMessage = (input: string): string =>
  `【玩家行动】${input.trim()}\n\n只叙述这一拍发生的事。`
