import type { TranslationKey } from '../../i18n/index.js'
import type { ApiProvider } from '../settings.js'

/**
 * 经典版只走 Anthropic Messages（POST …/messages），这里只收录「已确认提供
 * Anthropic 兼容接口」的厂商与中转；只有 OpenAI /chat/completions 的站点
 * 不在目录里，用户仍可通过「自定义地址」自行填写。
 *
 * 地址拆分约定与设置页一致：origin 不含末尾 /，path 以 / 开头，最终请求为
 * `${origin || 官方地址}${path}/messages`。地址/套餐变化频繁的厂商放在 hintKey
 * 里提示用户按控制台实际地址替换，不替用户猜测。
 */
export type ProviderCategory = 'official' | 'china' | 'aggregator' | 'local'

export type ProviderPreset = {
  id: string
  name: string
  category: ProviderCategory
  /** 空字符串代表 DeepSeek 官方默认地址 */
  baseUrl: string
  path: string
  provider: ApiProvider
  keyUrl?: string
  docsUrl?: string
  /** 可选的推荐模型 ID；不填则完全以供应商返回的列表为准 */
  models?: string[]
  /** 大多数站点的模型列表在 /v1/models；个别站点路径不同，在这里覆盖。 */
  modelsPath?: string
  hintKey?: TranslationKey
  /** 已确认接口不向浏览器开放 CORS：网页与 APK 直连都会被拦截，需要中转。 */
  restricted?: true
}

export const DEFAULT_API_ORIGIN = 'https://api.deepseek.com'

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek 官方',
    category: 'official',
    baseUrl: '',
    path: '/anthropic/v1',
    provider: 'deepseek',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    models: ['deepseek-flash', 'deepseek-v4-pro'],
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    category: 'official',
    baseUrl: 'https://api.anthropic.com',
    path: '/v1',
    provider: 'custom',
    restricted: true,
    keyUrl: 'https://console.anthropic.com/settings/keys',
    docsUrl: 'https://platform.claude.com/docs/en/api/messages',
  },
  {
    id: 'kimi',
    name: 'Kimi（Moonshot）',
    category: 'china',
    baseUrl: 'https://api.moonshot.cn',
    path: '/anthropic/v1',
    provider: 'custom',
    restricted: true,
    keyUrl: 'https://platform.moonshot.cn/console/api-keys',
    docsUrl: 'https://platform.kimi.com/docs/api/messages',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    category: 'china',
    baseUrl: 'https://open.bigmodel.cn',
    path: '/api/anthropic/v1',
    provider: 'custom',
    restricted: true,
    keyUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
    docsUrl: 'https://docs.bigmodel.cn/cn/guide/develop/claude/introduction',
    modelsPath: '/api/paas/v4/models',
  },
  {
    id: 'minimax',
    name: 'MiniMax',
    category: 'china',
    baseUrl: 'https://api.minimax.cn',
    path: '/anthropic/v1',
    provider: 'custom',
    keyUrl: 'https://platform.minimaxi.com/',
    docsUrl: 'https://platform.minimaxi.com/docs/api-reference/text-anthropic-api',
  },
  {
    id: 'hunyuan',
    name: '腾讯混元',
    category: 'china',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com',
    path: '/anthropic/v1',
    provider: 'custom',
    keyUrl: 'https://console.cloud.tencent.com/hunyuan/api-key',
    docsUrl: 'https://cloud.tencent.com/document/product/1729/127293',
  },
  {
    id: 'dashscope',
    name: '阿里云百炼',
    category: 'china',
    baseUrl: 'https://dashscope.aliyuncs.com',
    path: '/apps/anthropic/v1',
    provider: 'custom',
    restricted: true,
    keyUrl: 'https://bailian.console.aliyun.com/',
    docsUrl: 'https://www.alibabacloud.com/help/zh/model-studio/claude-code',
    hintKey: 'classicProviderHintDashscope',
    modelsPath: '/compatible-mode/v1/models',
  },
  {
    id: 'volcengine',
    name: '火山方舟',
    category: 'china',
    baseUrl: 'https://ark.cn-beijing.volces.com',
    path: '/api/compatible/v1',
    provider: 'custom',
    keyUrl: 'https://console.volcengine.com/ark',
    docsUrl: 'https://docs.volcengine.com/docs/ark/ai-tools-claude-code',
    hintKey: 'classicProviderHintVolcengine',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    category: 'aggregator',
    baseUrl: 'https://api.siliconflow.cn',
    path: '/v1',
    provider: 'siliconflow',
    keyUrl: 'https://cloud.siliconflow.cn/account/ak',
    docsUrl: 'https://docs.siliconflow.com/en/api-reference/chat-completions/messages',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    category: 'aggregator',
    baseUrl: 'https://openrouter.ai/api',
    path: '/v1',
    provider: 'openrouter',
    keyUrl: 'https://openrouter.ai/keys',
    docsUrl: 'https://openrouter.ai/docs/api/api-reference/anthropic-messages/create-a-message',
  },
  {
    id: 'ollama',
    name: 'Ollama 本地',
    category: 'local',
    baseUrl: 'http://localhost:11434',
    path: '/v1',
    provider: 'custom',
    restricted: true,
    hintKey: 'classicProviderHintOllama',
    docsUrl: 'https://docs.ollama.com/api/anthropic-compatibility',
  },
  {
    id: 'ollama-cloud',
    name: 'Ollama 云端',
    category: 'local',
    baseUrl: 'https://ollama.com',
    path: '/v1',
    provider: 'custom',
    restricted: true,
    keyUrl: 'https://ollama.com/settings/keys',
    docsUrl: 'https://docs.ollama.com/api/anthropic-compatibility',
  },
]

export const CATEGORY_ORDER: ProviderCategory[] = ['official', 'china', 'aggregator', 'local']

export const CATEGORY_LABEL: Record<ProviderCategory, TranslationKey> = {
  official: 'classicProviderGroupOfficial',
  china: 'classicProviderGroupChina',
  aggregator: 'classicProviderGroupAggregator',
  local: 'classicProviderGroupLocal',
}

export const findPresetById = (id: string | null | undefined): ProviderPreset | undefined =>
  PROVIDER_PRESETS.find((preset) => preset.id === id)

const trimOrigin = (value: string) => value.trim().replace(/\/+$/, '')
const trimPath = (value: string) => value.trim().replace(/\/+$/, '')

/** 按 origin + path 反查预设；旧配置只有地址和路径，靠这个回显预设名。 */
export const findPresetByEndpoint = (
  origin: string,
  path: string
): ProviderPreset | undefined => {
  const normalizedOrigin = trimOrigin(origin || DEFAULT_API_ORIGIN)
  const normalizedPath = trimPath(path)
  return PROVIDER_PRESETS.find(
    (preset) =>
      trimOrigin(preset.baseUrl || DEFAULT_API_ORIGIN) === normalizedOrigin &&
      trimPath(preset.path) === normalizedPath
  )
}

/** 拼出展示用的 Messages 端点；地址非法时返回 null。 */
export const buildEndpoint = (origin: string, path: string): string | null => {
  try {
    const url = new URL(origin || DEFAULT_API_ORIGIN)
    if (!['https:', 'http:'].includes(url.protocol) || /[?#]/.test(path)) {
      return null
    }
    const base = `${url.origin}${trimOrigin(url.pathname)}`
    const suffix = trimPath(path) || '/anthropic/v1'
    return `${base.endsWith(suffix) ? base : `${base}${suffix}`}/messages`
  } catch {
    return null
  }
}

export const presetEndpoint = (preset: Pick<ProviderPreset, 'baseUrl' | 'path'>): string | null =>
  buildEndpoint(preset.baseUrl, preset.path)
