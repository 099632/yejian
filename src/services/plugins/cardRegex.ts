export type CardRegexPlacement = 'display' | 'user-input' | 'ai-output'

export type CardRegexRule = {
  id: string
  name: string
  placement: CardRegexPlacement
  pattern: string
  replace: string
  enabled: boolean
}

const PLACEMENTS: Record<string, CardRegexPlacement> = {
  '0': 'display',
  '1': 'user-input',
  '2': 'ai-output',
  display: 'display',
  'user_input': 'user-input',
  'user-input': 'user-input',
  'ai_output': 'ai-output',
  'ai-output': 'ai-output',
}

const asPlacements = (value: unknown): CardRegexPlacement[] => {
  if (Array.isArray(value)) {
    return value.flatMap(asPlacements)
  }
  if (typeof value === 'number' || typeof value === 'string') {
    const mapped = PLACEMENTS[String(value).toLowerCase()]
    return mapped ? [mapped] : []
  }
  return []
}

const compile = (pattern: string) => {
  if (!pattern || pattern.length > 500) {
    return null
  }
  // 拒绝明显灾难性回溯的嵌套量词；更复杂的保护交给超时/人工审阅
  if (/\([^)]*[+*][^)]*\)[+*]/.test(pattern)) {
    return null
  }
  try {
    const match = pattern.match(/^\/([\s\S]*)\/([a-z]*)$/)
    return match ? new RegExp(match[1], match[2]) : new RegExp(pattern)
  } catch {
    return null
  }
}

const normalizeRule = (raw: unknown, index: number): CardRegexRule | null => {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  const pattern =
    typeof row.findRegex === 'string'
      ? row.findRegex
      : typeof row.pattern === 'string'
        ? row.pattern
        : ''
  if (!compile(pattern)) {
    return null
  }
  const placements = asPlacements(row.placement ?? row.placements)
  if (placements.length === 0) {
    return null
  }
  return {
    id: typeof row.id === 'string' ? row.id : `card-regex-${index}`,
    name:
      typeof row.scriptName === 'string'
        ? row.scriptName
        : typeof row.name === 'string'
          ? row.name
          : `正则 ${index + 1}`,
    placement: placements[0],
    pattern,
    replace: typeof row.replaceString === 'string' ? row.replaceString : typeof row.replace === 'string' ? row.replace : '',
    enabled: row.disabled !== true && row.enabled !== false,
  }
}

/** 从卡的任意扩展字段里找 regex_scripts / regexScripts 数组；只保留能编译的规则。 */
export const normalizeCardRegexRules = (value: unknown): CardRegexRule[] => {
  const found: CardRegexRule[] = []
  const walk = (node: unknown, depth: number) => {
    if (depth > 6 || !node || typeof node !== 'object') {
      return
    }
    if (Array.isArray(node)) {
      for (const item of node) {
        walk(item, depth + 1)
      }
      return
    }
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      if (/^regex(_?scripts?)?$/i.test(key) && Array.isArray(child)) {
        child.forEach((item, index) => {
          const rule = normalizeRule(item, found.length + index)
          if (rule) {
            found.push(rule)
          }
        })
      } else {
        walk(child, depth + 1)
      }
    }
  }
  walk(value, 0)
  return found
}

const apply = (text: string, rules: CardRegexRule[], placement: CardRegexPlacement) => {
  let result = text
  for (const rule of rules) {
    if (!rule.enabled || rule.placement !== placement) {
      continue
    }
    const regex = compile(rule.pattern)
    if (!regex) {
      continue
    }
    result = result.replace(regex, rule.replace.replace(/\{\{match\}\}/gi, '$&'))
  }
  return result
}

export const applyCardRegex = (text: string, rules: CardRegexRule[], placement: CardRegexPlacement) =>
  rules.length === 0 ? text : apply(text, rules, placement)

/** 导入前从 JSON 文件读规则；PNG/二进制卡回退到解析后的扩展字段。 */
export const extractCardRegexFromFile = async (file: File): Promise<CardRegexRule[]> => {
  if (file.type !== 'application/json' && !/\.(json|txt|md|yaml|yml)$/i.test(file.name)) {
    return []
  }
  try {
    const text = await file.text()
    try {
      return normalizeCardRegexRules(JSON.parse(text))
    } catch {
      return []
    }
  } catch {
    return []
  }
}
