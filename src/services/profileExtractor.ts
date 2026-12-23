import { runUtilityCall } from './aiUtility.js'
import { PROFILE_FIELDS, type CharacterProfile, type ProfileField } from './cards.js'
import { useSettings } from './settings.js'

/** 一次 AI 整理最多读入的字数；剩余长内容仍留在角色设定书 */
export const MAX_PROFILE_INPUT = 24_000

const SYSTEM = `你是角色设定整理助手。请从给定设定文档中提取角色核心信息。
只输出一个 JSON 对象，不要 Markdown 代码块，不要解释。字段：
appearance 外貌, personality 性格, background 背景经历, family 家庭, relationships 人物关系,
speech 说话风格, habits 习惯与癖好, values 爱情观/价值观, strengths 优点, flaws 缺点, goals 目标与恐惧。
没有提到的字段输出空字符串，禁止编造。每个字段控制在 200 字以内。`

const parseProfile = (text: string): Partial<Record<ProfileField, string>> => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) {
    throw new Error('profile json')
  }
  const parsed: unknown = JSON.parse(text.slice(start, end + 1))
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('profile json')
  }
  const fields: Partial<Record<ProfileField, string>> = {}
  for (const key of PROFILE_FIELDS) {
    const value = (parsed as Record<string, unknown>)[key]
    if (typeof value === 'string' && value.trim()) {
      fields[key] = value.trim().slice(0, 600)
    }
  }
  return fields
}

/** 用当前模型把设定集的核心人物信息归类成详细档案；只读前 24k 字 */
export const extractProfile = async (
  text: string,
  signal?: AbortSignal
): Promise<Partial<Record<ProfileField, string>>> => {
  const settings = useSettings.getState()
  if (!settings.apiKey) {
    throw new Error('api key')
  }
  const output = await runUtilityCall({
    apiKey: settings.apiKey,
    purpose: 'profile',
    system: SYSTEM,
    user: text.slice(0, MAX_PROFILE_INPUT),
    signal,
  })
  return parseProfile(output)
}

export const profileFromFields = (
  fields: Partial<Record<ProfileField, string>>
): CharacterProfile => {
  const enabledFields = PROFILE_FIELDS.filter((key) => Boolean(fields[key]))
  return { enabled: enabledFields.length > 0, enabledFields, fields }
}
