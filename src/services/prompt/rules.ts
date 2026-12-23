/**
 * 三个模式（角色扮演/叙述者、文游、写文）共用的输出约束常量。
 *
 * 放 services/prompt/ 而不是 services/chat/：架构守卫禁止 world/write 反向引用聊天运行时，
 * 而这条规则本来就该三处共用。以前它在 chat、world、write 里各写一份，改一处漏两处。
 */

/** 禁止把生成过程写成正文（字数/版本/系统说明/OOC）。 */
export const FORBIDDEN_META_RULE =
  '不要在正文里写系统说明、字数说明、OOC、模型自述，也不要建议用户点按钮、重新生成或换版本。'
