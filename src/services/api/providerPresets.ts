import type { ApiProvider } from '../settings.js'

export type ProviderCategory = 'official' | 'aggregator' | 'local' | 'custom'
export type ProviderProtocol = 'openai' | 'anthropic'

export type ProviderPreset = {
  id: string
  name: string
  category: ProviderCategory
  protocol: ProviderProtocol
  /** 地址不含末尾 /，官方留空走默认 */
  baseUrl: string
  path: string
  keyUrl?: string
  docsUrl?: string
  defaultModels?: string[]
  provider: ApiProvider
}

/**
 * 第一版供应商目录（15 个）。
 * 只收录地址/协议能确认的；表中「需核对」的暂不放入。
 * 不直接打包第三方品牌图标，UI 用首字/自有图标。
 */
export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    category: 'official',
    protocol: 'anthropic',
    baseUrl: '',
    path: '/anthropic/v1',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    provider: 'deepseek',
    defaultModels: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  {
    id: 'openai',
    name: 'OpenAI',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com',
    path: '/v1',
    keyUrl: 'https://platform.openai.com/api-keys',
    provider: 'custom',
    defaultModels: ['gpt-4o'],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    category: 'official',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    path: '/v1',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    provider: 'custom',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com',
    path: '/v1beta/openai',
    keyUrl: 'https://aistudio.google.com/apikey',
    provider: 'custom',
  },
  {
    id: 'dashscope',
    name: '阿里云百炼',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://dashscope.aliyuncs.com',
    path: '/compatible-mode/v1',
    keyUrl: 'https://bailian.console.aliyun.com/',
    provider: 'custom',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://open.bigmodel.cn',
    path: '/api/paas/v4',
    keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    provider: 'custom',
  },
  {
    id: 'moonshot',
    name: 'Moonshot Kimi',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://api.moonshot.cn',
    path: '/v1',
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    provider: 'custom',
  },
  {
    id: 'volcengine',
    name: '火山引擎 / 豆包',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://ark.cn-beijing.volces.com',
    path: '/api/v3',
    keyUrl: 'https://console.volcengine.com/ark',
    provider: 'custom',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    category: 'aggregator',
    protocol: 'openai',
    baseUrl: 'https://api.siliconflow.cn',
    path: '/v1',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    provider: 'siliconflow',
  },
  {
    id: 'xai',
    name: 'xAI Grok',
    category: 'official',
    protocol: 'openai',
    baseUrl: 'https://api.x.ai',
    path: '/v1',
    keyUrl: 'https://console.x.ai',
    provider: 'custom',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'aggregator',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai',
    path: '/api/v1',
    keyUrl: 'https://openrouter.ai/keys',
    provider: 'openrouter',
  },
  {
    id: 'aihubmix',
    name: 'AIHubMix',
    category: 'aggregator',
    protocol: 'openai',
    baseUrl: 'https://aihubmix.com',
    path: '/v1',
    keyUrl: 'https://aihubmix.com/token',
    provider: 'custom',
  },
  {
    id: 'vercel',
    name: 'Vercel AI Gateway',
    category: 'aggregator',
    protocol: 'openai',
    baseUrl: 'https://ai-gateway.vercel.sh',
    path: '/v1',
    keyUrl: 'https://vercel.com/dashboard/ai-gateway',
    provider: 'custom',
  },
  {
    id: 'ollama',
    name: 'Ollama',
    category: 'local',
    protocol: 'openai',
    baseUrl: 'http://localhost:11434',
    path: '/v1',
    provider: 'custom',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    category: 'local',
    protocol: 'openai',
    baseUrl: 'http://localhost:1234',
    path: '/v1',
    provider: 'custom',
  },
]

export const findPreset = (id: string | null | undefined) =>
  PROVIDER_PRESETS.find((preset) => preset.id === id)

export const inferPresetId = (origin: string, path: string): string | null => {
  const value = origin.replace(/\/+$/, '')
  if (!value) {
    return 'deepseek'
  }
  return (
    PROVIDER_PRESETS.find(
      (preset) => preset.baseUrl.replace(/\/+$/, '') === value && preset.path === path
    )?.id ?? null
  )
}
