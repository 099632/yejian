/** 本机用户人设卡：和角色卡分开，描述「我是谁」，不进入角色卡列表 */
export type UserPersona = {
  id: string
  name: string
  avatar: string | null
  description: string
  personality: string
  appearance: string
  relationship: string
  extra: string
  createdAt: number
  /** 人设列表置顶（只影响顺序） */
  pinned?: boolean
}

const KEY = 'yejian:personas'
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
const DEFAULT_ID = 'self'

export const newPersona = (): UserPersona => ({
  id: uid(),
  name: '',
  avatar: null,
  description: '',
  personality: '',
  appearance: '',
  relationship: '',
  extra: '',
  createdAt: Date.now(),
})

export const loadPersonas = (): UserPersona[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw) || raw.length === 0) {
      return [
        {
          id: DEFAULT_ID,
          name: '我',
          avatar: null,
          description: '',
          personality: '',
          appearance: '',
          relationship: '',
          extra: '',
          createdAt: 0,
          pinned: false,
        },
      ]
    }
    return raw
      .filter((item): item is Partial<UserPersona> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: item.id ?? uid(),
        name: item.name ?? '',
        avatar: item.avatar ?? null,
        description: item.description ?? '',
        personality: item.personality ?? '',
        appearance: item.appearance ?? '',
        relationship: item.relationship ?? '',
        extra: item.extra ?? '',
        createdAt: item.createdAt ?? Date.now(),
        pinned: item.pinned === true,
      }))
      .filter((item) => item.name.trim())
  } catch {
    return []
  }
}

export const DEFAULT_PERSONA_ID = DEFAULT_ID

export const savePersonas = (personas: UserPersona[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(personas))
  } catch {
    // 空间不足时保留内存状态
  }
}

/** 拼用户人设的 system prompt 段落；全部字段为空时返回空串 */
export const buildPersonaPrompt = (persona: UserPersona): string => {
  const fields: [string, string][] = [
    ['身份 / 背景', persona.description],
    ['性格', persona.personality],
    ['外貌', persona.appearance],
    ['与角色的关系', persona.relationship],
    ['补充设定', persona.extra],
  ]
  const lines = fields
    .map(([title, value]) => [title, value.trim()] as const)
    .filter(([, value]) => value)
    .map(([title, value]) => `【${title}】\n${value}`)
  const name = persona.name.trim()
  if (lines.length === 0) {
    return name && name !== '我' ? `【用户】对话的另一方是「${name}」。` : ''
  }
  const who = name && name !== '我' ? `「${name}」` : '你'
  return `【用户】你正在对话的用户是${who}。以下是用户的自设，只作为你的对话对象信息，不要替用户行动或说话：\n\n${lines.join('\n\n')}`
}
