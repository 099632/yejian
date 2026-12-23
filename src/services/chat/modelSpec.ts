import type { ApiProvider } from '../settings.js'

export type ModelInput = 'text' | 'image' | 'file'
export type ModelReasoning = 'none' | 'openai' | 'anthropic' | 'gemini'

export type ModelSpec = {
  input: ModelInput[]
  output: ('text' | 'image')[]
  tools: boolean
  reasoning: ModelReasoning
  contextWindow?: number
}

/** 模型名归一化：忽略大小写、斜杠、横杠、下划线、空格等分隔符 */
export const normalizeModelName = (model: string): string =>
  model.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')

/** 识别所有“4 Pro 相关”模型名：deepseek-v4-pro / v4_pro / DeepSeek V4 Pro 等 */
export const isDeepSeekProModel = (model: string): boolean => {
  const name = normalizeModelName(model)
  return (
    name.includes('deepseekv4pro') ||
    name.includes('v4pro') ||
    name === 'deepseekpro'
  )
}

/**
 * 主流模型官方上下文窗口（2026-06 数据；DeepSeek V4 为 1M）。
 * 只按模型名做前缀/包含匹配，识别不了返回 undefined，交给 128K 保守兜底或用户手动覆盖。
 * 来源：各家官方文档 + Morph 2026-06 汇总表。
 */
const CONTEXT_WINDOWS: { match: string[]; tokens: number }[] = [
  // Meta
  { match: ['llama4scout'], tokens: 10_000_000 },
  { match: ['llama4'], tokens: 1_000_000 },
  // Anthropic
  { match: ['fable5', 'claude5fable'], tokens: 1_000_000 },
  { match: ['opus48', 'opus47', 'opus46', 'sonnet46'], tokens: 1_000_000 },
  { match: ['opus45', 'sonnet45', 'haiku45'], tokens: 200_000 },
  { match: ['claude'], tokens: 200_000 },
  // OpenAI
  { match: ['gpt54mini', 'gpt52codex', 'gpt5mini', 'gpt5nano'], tokens: 400_000 },
  { match: ['gpt55', 'gpt54'], tokens: 1_000_000 },
  { match: ['gpt5'], tokens: 272_000 },
  { match: ['gpt41'], tokens: 1_047_576 },
  { match: ['gpt4o', 'gpt4turbo'], tokens: 128_000 },
  // Google
  { match: ['gemini3', 'gemini2', 'gemini15'], tokens: 1_048_576 },
  { match: ['gemini'], tokens: 1_048_576 },
  // xAI
  { match: ['grok420', 'grok42'], tokens: 2_000_000 },
  { match: ['grok4'], tokens: 256_000 },
  { match: ['grok3'], tokens: 131_072 },
  { match: ['grok'], tokens: 131_072 },
  // DeepSeek（全部按官方 1M）
  { match: ['deepseek'], tokens: 1_000_000 },
  // 阿里 Qwen
  { match: ['qwen35'], tokens: 1_000_000 },
  { match: ['qwen3'], tokens: 256_000 },
  { match: ['qwen25', 'qwen2'], tokens: 128_000 },
  { match: ['qwen'], tokens: 128_000 },
  // 月之暗面 Kimi
  { match: ['kimi'], tokens: 262_144 },
  { match: ['moonshot'], tokens: 128_000 },
  // 智谱 GLM
  { match: ['glm53', 'glm5'], tokens: 1_000_000 },
  { match: ['glm47', 'glm46', 'glm45', 'glm4'], tokens: 200_000 },
  { match: ['glm'], tokens: 200_000 },
  // MiniMax
  { match: ['minimaxm3', 'minimax'], tokens: 1_000_000 },
  // Mistral
  { match: ['mistrallarge3'], tokens: 260_000 },
  { match: ['mistral', 'mixtral'], tokens: 128_000 },
  // 字节 / 百度 / 腾讯
  { match: ['doubao', '豆包'], tokens: 256_000 },
  { match: ['ernie', 'wenxin', '文心'], tokens: 128_000 },
  { match: ['hunyuan', '混元'], tokens: 256_000 },
  // Cohere / Yi / Command
  { match: ['commandr'], tokens: 128_000 },
]

/**
 * 按模型名推断上下文窗口。第三方中转的模型名可能是 deepseek-v4-pro / v4_pro /
 * DeepSeek V4 Pro、Claude Opus 4.8、GPT-5.4 等写法，统一归一化后匹配。
 */
export const inferContextWindow = (model: string): number | undefined => {
  const name = normalizeModelName(model)
  if (!name) {
    return undefined
  }
  for (const entry of CONTEXT_WINDOWS) {
    if (entry.match.some((key) => name.includes(key))) {
      return entry.tokens
    }
  }
  return undefined
}

/**
 * 附件图片是否走「内联 base64」而不是 Files API 上传：
 * - 官方 DeepSeek（anthropic 协议）用 /files 上传 → file_id；
 * - OpenAI 兼容卡（Gemini/中转）、第三方 anthropic 卡、auto：都不保证有 /files，
 *   图片直接 base64 内联（image 块 / image_url 都支持）。
 */
export const usesInlineImages = (
  protocol: 'anthropic' | 'openai' | 'auto',
  provider: ApiProvider,
  customOrigin: boolean
): boolean => !(protocol === 'anthropic' && provider === 'deepseek' && !customOrigin)

/**
 * 当前客户端真实能处理的能力：
 * - 官方 DeepSeek：图片走 Files API（Flash 支持图片，Pro 只支持文档），文档 file_id 引用；
 * - OpenAI 兼容协议：图片走内联 base64（image_url data URL），文档不支持；
 * - 第三方 anthropic / auto：图片走内联 base64（标准 image 块），文档不支持。
 */
export const getModelSpec = (
  model: string,
  protocol: 'anthropic' | 'openai' | 'auto',
  provider: ApiProvider,
  customOrigin: boolean
): ModelSpec => {
  const name = model.trim().toLowerCase()
  if (protocol === 'openai') {
    return {
      // 图片内联 base64；文档客户端解析成文字直接发（PDF 除外，由添加时提示拦截）
      input: ['text', 'image', 'file'],
      output: ['text'],
      tools: false,
      reasoning: 'none',
      ...(inferContextWindow(model) ? { contextWindow: inferContextWindow(model) } : {}),
    }
  }
  if (protocol === 'anthropic' && provider === 'deepseek' && !customOrigin) {
    if (isDeepSeekProModel(model)) {
      return {
        input: ['text', 'file'],
        output: ['text'],
        tools: false,
        reasoning: 'anthropic',
        contextWindow: 1_000_000,
      }
    }
    if (/^deepseek-flash\b/.test(name)) {
      return {
        input: ['text', 'image', 'file'],
        output: ['text'],
        tools: true,
        reasoning: 'anthropic',
        contextWindow: 1_000_000,
      }
    }
    return { input: ['text', 'file'], output: ['text'], tools: true, reasoning: 'anthropic' }
  }
  // 第三方 anthropic / auto：图片内联 base64；文档转文字（PDF 除外，添加时提示拦截）
  return {
    input: ['text', 'image', 'file'],
    output: ['text'],
    tools: false,
    reasoning: 'none',
    ...(inferContextWindow(model) ? { contextWindow: inferContextWindow(model) } : {}),
  }
}

export const supportsImageInput = (spec: ModelSpec) => spec.input.includes('image')
