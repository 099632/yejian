import type { PluginId } from './registry.js'

export type CardFeature =
  | 'characterBook'
  | 'regex'
  | 'variables'
  | 'statusBar'
  | 'html'
  | 'tavernHelper'

export type CardCompatibility = {
  level: 'full' | 'partial' | 'unsupported'
  features: Record<CardFeature, boolean>
  /** 需要用户打开的内置插件；空数组表示不需要插件 */
  plugins: PluginId[]
}

const collectText = (value: unknown, out: string[], depth = 0) => {
  if (depth > 8 || value === null || value === undefined) {
    return
  }
  if (typeof value === 'string') {
    out.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectText(item, out, depth + 1)
    }
    return
  }
  if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      // 键也要扫：character_book / regex_scripts 这类依赖常常只在键名上
      out.push(key)
      collectText(item, out, depth + 1)
    }
  }
}

/**
 * 导入卡时的“体检”：只读取卡里已有的文本/扩展字段，不执行任何东西。
 * 检测范围是常见依赖：变量、状态栏、正则、HTML/JS 前端。
 */
export const scanCardCompatibility = (card: unknown): CardCompatibility => {
  const strings: string[] = []
  collectText(card, strings)
  const text = strings.join('\n')
  const lower = text.toLowerCase()

  // 扩展字段可能被序列化成对象；文本扫描覆盖 first_mes / system_prompt / 世界书条目
  const hasCharacterBook =
    lower.includes('character_book') || lower.includes('characterbook')
  const hasRegex =
    /"regex"\s*:/.test(text) ||
    lower.includes('regex_scripts') ||
    lower.includes('"placement"') && lower.includes('"pattern"')
  const hasVariables =
    /<UpdateVariable/i.test(text) ||
    /\{\{getvar::/i.test(text) ||
    /\{\{setvar::/i.test(text) ||
    /\{\{getglobalvar::/i.test(text)
  const hasStatusBar =
    /StatusPlaceHolder/i.test(text) ||
    lower.includes('status_bar') ||
    lower.includes('statusbar') ||
    lower.includes('status placeholder') ||
    /class=["'][^"']*\bstatus\b/i.test(text)
  const hasHtml = /<script[\s>]/i.test(text) || /<iframe[\s>]/i.test(text)
  const hasTavernHelper =
    lower.includes('tavernhelper') ||
    lower.includes('js-slash-runner') ||
    /generateRaw\s*\(/i.test(text) ||
    /TavernHelper\.generate/i.test(text)

  const features: Record<CardFeature, boolean> = {
    characterBook: hasCharacterBook,
    regex: hasRegex,
    variables: hasVariables,
    statusBar: hasStatusBar,
    html: hasHtml,
    tavernHelper: hasTavernHelper,
  }

  const plugins: PluginId[] = []
  if (hasVariables) {
    plugins.push('variables')
  }
  if (hasStatusBar) {
    plugins.push('status-bar')
  }
  if (hasRegex) {
    plugins.push('regex')
  }

  const level: CardCompatibility['level'] =
    hasTavernHelper || hasHtml ? 'unsupported' : plugins.length > 0 ? 'partial' : 'full'

  return { level, features, plugins }
}

/**
 * 导入前扫描原始文件：解析器会丢弃部分扩展字段（如 regex_scripts），
 * 所以 JSON/文本卡先扫原文；PNG/二进制卡回退到解析后的卡对象。
 */
export const scanCardFile = async (file: File): Promise<CardCompatibility | null> => {
  const isTextish =
    file.type === 'application/json' ||
    /\.(json|txt|md|yaml|yml)$/i.test(file.name)
  if (!isTextish) {
    return null
  }
  try {
    const text = await file.text()
    try {
      return scanCardCompatibility(JSON.parse(text))
    } catch {
      return scanCardCompatibility(text)
    }
  } catch {
    return null
  }
}
