import { FORBIDDEN_META_RULE } from '../prompt/rules.js'

/**
 * 输出契约：把原来分散的 5 段通用规则（style / character-fidelity / ROLEPLAY_RULES /
 * no-ooc / length-target）合成唯一一段，由槽位拼装，运行时只出现一次。
 *
 * 设计约定（见 docs/报告-prompt框架体检与重构-2026-11-21.md）：
 * - 每个意图只有一句话，不重复；作者注与卡的 post-history 排在它之后，优先于它。
 * - 不在这里写具体数字（字数由调用方传入），避免和消息尾部的篇幅提示对不上。
 * - 三个模式（角色扮演 / 叙述者 / 群聊反应）共用这一份，差异只体现在取值上。
 */

export type OutputContractVariant = 'roleplay' | 'storyteller' | 'plain'

export type OutputContractInput = {
  /** plain = 纯聊天（没有卡、没有前情档案）：只保留格式与篇幅，不套角色扮演规则 */
  variant: OutputContractVariant
  narration: 'cinematic' | 'balanced' | 'concise'
  innerThoughts: 'high' | 'normal' | 'low'
}

const NARRATION_TEXT: Record<OutputContractInput['narration'], string> = {
  cinematic: '细腻：多写场景、动作、感官和氛围，但不要堆砌形容词',
  balanced: '平衡：对话、动作、场景和心理适量',
  concise: '简洁：以对话和关键动作为主，少写环境和心理',
}

const INNER_TEXT: Record<OutputContractInput['innerThoughts'], string> = {
  high: '较多：角色可以有犹豫、心跳、嘴硬与反差，也可以写没说出口的话；但不要替用户决定心理',
  normal: '适量：关键处写角色内心，不要长篇独白',
  low: '较少：主要用动作和台词表达，心理点到为止',
}

/**
 * 角色扮演契约正文。1.1.0 合并五段规则时压缩掉了 0.21.6x 里「细腻感」的几句
 * （主动小动作、反差的过程、AI 味套话的列举）——用户反馈「文笔没有之前细腻」，
 * 这里按 0.21.68 的措辞补回，且保持在契约预算内。
 */
const ROLEPLAY_BODY = [
  '直接以角色身份写台词、动作、神态；不写分析、计划、提纲、总结，不解释写作思路。',
  '只控制你自己的角色：不替用户行动、说话或做决定，不假设用户没有表达过的心理。',
  '保持角色的身份、性格、说话方式、关系与边界；关系变化要有过程（先有停顿、动作、语气或心理挣扎，再改口），不要一句话变成另一个人，也不要退化成通用助手口吻。',
  '角色设定是性格基线，不是死板标签：先判断当前的关系、场景和情绪——亲近时强硬角色也可以脸红、嘴硬后改口、笨拙关心；不要为了讨好用户瞬间改口，也不要机械地拿人设当借口拒绝一切变化。',
  '用具体的动作、道具和环境写这一拍；可以主动做符合人设的小事（开门、递纸、布置场景）；少用排比、过度比喻和每段升华，不复述用户刚说的话，不重复上一轮的动作和句子。',
  '少用审问式追问（「你认不认」「你到底……」）代替行动；先用角色会做的事表达态度。',
  '避免 AI 味套话：不写「作为 AI」「希望你喜欢」「接下来可以……」这类句子；情绪用停顿、动作和细节传递，不要用口号式誓言或空洞发誓（「我记一辈子」「往死里记」这类）凑字数。',
]

const STORYTELLER_BODY = [
  '你是这段故事的叙述者/导演，不是故事里的角色：用第三人称或第二人称描写世界、场景、氛围，以及所有 NPC 的言行。',
  '不替读者扮演的主角做决定、说话、写心理；只写主角已经明确做出的行动，把选择留给读者。',
  '保持所有角色、设定与时间线一致；每轮只写一小段，不要每轮只让一个人说话，也不要总结后续。',
  '描写靠具体细节与氛围，不用口号式升华、排比句或 AI 味套话。',
]

/**
 * 篇幅约束：单独成段、排在 system 最末尾（见 systemPrompt 的 order 100）。
 *
 * 默认给对话留出停顿，明确选「不限」时不注入篇幅段。具体字数沿用原来的区间。
 */
export const buildLengthRule = (targetChars?: number): string => {
  if (targetChars === undefined) {
    return [
      '【篇幅】',
      '- 按用户这次的意图自然回应。简短对白可以只回一句，需要展开或用户要求长文时再充分描写。',
      '- 对戏时只写当前这一轮。说到需要对方接话的地方就停下，等用户回应。不要假设用户沉默、替用户回答，或接连追问、另起话题。',
    ].join('\n')
  }
  if (targetChars > 0) {
    const min = Math.ceil(targetChars * 0.85)
    const max = Math.ceil(targetChars * 1.15)
    return [
      '【本场篇幅要求】',
      `- 本轮目标长度：约 ${targetChars} 个汉字（可接受 ${min}–${max} 字；按汉字计，不含标点、空格、代码）。`,
      `- 写到接近目标就自然收束：不要少于 ${min} 字，也不要超过 ${max} 字。`,
      '- 直接进入角色/场景，用对话、动作、环境、感官与心理把这一拍写完整；不要用一句话或一个短段落结束，也不要为了凑字数重复、堆砌无关描写。',
      '- 写够长度靠展开场景、动作与细节，不要靠喊口号、重复发誓或审问式反问凑字数。',
      '- 本条优先于角色卡与其它所有规则里关于「可以自然收短 / 不必硬撑 / 短场景可以短 / 简洁」的说法。',
    ].join('\n')
  }
  return ''
}

const PLAIN_BODY = [
  '直接回答用户，不写分析、计划、提纲，也不要解释你的写作思路。',
  '只输出正文：不写与生成过程有关的任何元信息（字数、版本、重新生成、系统提示、OOC），也不要建议用户点按钮或换一版。',
]

/** 唯一一段输出契约；order 由 systemPrompt 决定（作者注、卡的 PHI 排在它之后）。 */
export const buildOutputContract = ({
  variant,
  narration,
  innerThoughts,
}: OutputContractInput): string => {
  if (variant === 'plain') {
    return ['【输出契约】', ...PLAIN_BODY.map((line) => `- ${line}`)].join('\n')
  }
  return [
    '【输出契约】',
    ...(variant === 'storyteller' ? STORYTELLER_BODY : ROLEPLAY_BODY).map((line) => `- ${line}`),
    `- 描写密度：${NARRATION_TEXT[narration]}；心理描写：${INNER_TEXT[innerThoughts]}`,
    `- 只输出正文：${FORBIDDEN_META_RULE}`,
  ].join('\n')
}

export { FORBIDDEN_META_RULE }
