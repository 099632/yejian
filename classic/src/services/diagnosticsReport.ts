/**
 * 诊断报告 v2：面向机器/AI 优先的稳定结构。
 *
 * 设计目标：同一个问题一找就到，不依赖自然语言描述。
 * - 每行固定 `分区.键=值`，分区用 `## <id>` 分隔，可直接 grep / 正则解析；
 * - 顶部 `summary.*` 一屏给出结论与命中项（`summary.alerts`）；
 * - `check.*` 是自动自检结果：`状态;指标;原因码`，异常项状态为 warn/fail；
 * - 只写计数、长度、哈希、状态，不写聊天正文、附件内容或 API Key。
 */

export const REPORT_FORMAT = 2

/** 报告分区顺序（也是目录顺序；summary 永远在最前，logs/calls 永远在最后） */
export const REPORT_SECTIONS = [
  'env',
  'build',
  'session',
  'prompt',
  'render',
  'usage',
  'attach',
  'network',
  'storage',
  'appearance',
  'extras',
] as const

/** 老版平铺键 → v2 命名空间键；未列出的旧键收纳到 extras. */
const LEGACY_KEYS: Record<string, string> = {
  version: 'build.version',
  variant: 'build.variant',
  apk: 'env.app',
  platform: 'env.platform',
  ua: 'env.ua',
  language: 'env.locale',
  timezone: 'env.tz',
  screen: 'env.screen',
  theme: 'env.theme',
  standalone: 'env.standalone',
  online: 'env.online',
  sw: 'env.sw',
  url: 'env.url',
  boot: 'env.boot',
  root: 'env.root',
  webview: 'env.webview',
  usage: 'storage.usage_mb',
  quota: 'storage.quota_mb',
  idb: 'storage.idb',
  sessions: 'session.count',
  ready: 'session.ready',
  sessionErrors: 'session.errors',
  sessionStore: 'session.store',
  summaryStore: 'session.summaries',
  sessionLoads: 'session.loads',
  hadLocalData: 'session.had_local_data',
  hotBackup: 'storage.backup_hot',
  fingerprint: 'storage.sessions_fp',
  nativeStore: 'storage.native_store',
  apiCalls: 'network.calls',
  apiFails: 'network.fails',
  replyFences: 'render.fences',
  sessionConfig: 'session.config',
  worldbookLast: 'prompt.worldbook_last',
  worldbook: 'prompt.worldbook',
  model: 'extras.model',
  ledger: 'usage.ledger',
  chatTokens: 'usage.tokens',
  historyImages: 'attach.history',
  promptCache: 'prompt.cache',
  promptSnapshot: 'prompt.snapshot',
  worldbookLegacy: 'prompt.worldbook_legacy',
  thinking: 'extras.thinking',
  effort: 'extras.effort',
  safety: 'extras.safety',
}

/** 这些旧行会被结构化指标替代，不再重复输出 */
const REPLACED = new Set([
  'build.version',
  'build.variant',
  'usage.ledger',
  'usage.tokens',
  'network.fails',
  'network.calls',
  'attach.history',
  'prompt.cache',
  'prompt.snapshot',
  'render.fences',
])

export type ReportMetrics = Record<string, string>

/** 把 `key=value` 行解析成指标表（值里可以再出现 `=`） */
export const parseFlatLines = (lines: readonly string[]): ReportMetrics => {
  const metrics: ReportMetrics = {}
  for (const line of lines) {
    const equals = line.indexOf('=')
    if (equals <= 0) {
      continue
    }
    const key = line.slice(0, equals).trim()
    if (!key || key.includes(' ') || key.includes('[')) {
      continue
    }
    metrics[LEGACY_KEYS[key] ?? key] = line.slice(equals + 1).trim()
  }
  return metrics
}

const sectionOf = (key: string): string => {
  const head = key.split('.')[0]
  return (REPORT_SECTIONS as readonly string[]).includes(head) ? head : 'extras'
}

const numeric = (metrics: ReportMetrics, key: string): number | undefined => {
  const value = Number.parseFloat(metrics[key] ?? '')
  return Number.isFinite(value) ? value : undefined
}

const check = (id: string, status: 'ok' | 'warn' | 'fail', detail: string): string =>
  `check.${id}=${status};${detail}`

/**
 * 自动自检：把「需要人/模型注意」的结论直接写出来，避免每次人工对照数字。
 * 阈值只做提示，不阻断任何功能。
 */
export const buildChecks = (metrics: ReportMetrics): string[] => {
  const checks: string[] = []

  const cost = numeric(metrics, 'usage.cost_cny')
  if (cost !== undefined && cost > 20) {
    checks.push(check('usage', 'warn', `cost_cny=${cost};threshold=20`))
  }

  const cache = numeric(metrics, 'usage.cache_pct')
  const systemState = metrics['prompt.cache.system'] ?? ''
  const historyState = metrics['prompt.cache.history'] ?? ''
  if (cache !== undefined) {
    if (cache < 30) {
      const reason = systemState.startsWith('changed') ? 'system_changed' : historyState.startsWith('break') ? 'history_broken' : 'unknown'
      checks.push(check('cache', 'warn', `hit_pct=${cache};threshold=30;reason=${reason}`))
    } else {
      checks.push(check('cache', 'ok', `hit_pct=${cache}`))
    }
  }
  if (systemState.startsWith('changed')) {
    checks.push(check('prompt_system', 'warn', `changed=${systemState.slice(8, 8 + 80)}`))
  }
  if (historyState.startsWith('break')) {
    checks.push(check('prompt_history', 'warn', `break_at=${historyState.replace('break@', '')}`))
  }

  const inAvg = numeric(metrics, 'usage.tokens.in_avg')
  if (inAvg !== undefined && inAvg > 20000) {
    checks.push(check('input_size', 'warn', `in_avg=${inAvg};threshold=20000`))
  }

  const skippedImages = numeric(metrics, 'attach.request_images_skipped')
  if (skippedImages !== undefined && skippedImages > 0) {
    checks.push(check('history_images_skipped', 'warn', `skipped=${skippedImages};note=model_cannot_see_those_images`))
  }
  const actualInput = numeric(metrics, 'usage.actual_input_tokens')
  if (actualInput !== undefined && actualInput > 600000) {
    checks.push(check('actual_input', 'warn', `tokens=${actualInput};threshold=600000`))
  }
  // 只按「这次请求实际发了几张历史图」判断；会话里总共有几张不代表每轮都发
  const imagesSent = numeric(metrics, 'attach.request_images_included')
  if (imagesSent !== undefined && imagesSent >= 2) {
    checks.push(check('history_images', 'warn', `images=${imagesSent};note=sent_this_request`))
  } else if (imagesSent === undefined) {
    const images = numeric(metrics, 'attach.history_images')
    if (images !== undefined && images >= 2 && metrics['extras.history_image_mode'] === 'all') {
      checks.push(check('history_images', 'warn', `images=${images};note=mode_all`))
    }
  }

  const outAvg = numeric(metrics, 'usage.tokens.out_avg')
  const thinking = metrics['extras.thinking'] === 'on'
  if (thinking && outAvg !== undefined && outAvg > 800) {
    checks.push(check('thinking_output', 'warn', `out_avg=${outAvg};thinking=on`))
  }

  const fails = numeric(metrics, 'network.fail_count')
  const calls = numeric(metrics, 'network.fail_total') ?? numeric(metrics, 'network.call_count')
  if (fails !== undefined && calls !== undefined && calls > 0) {
    const ratio = Math.round((fails / calls) * 100)
    if (ratio >= 20) {
      checks.push(check('retry', 'warn', `failed=${fails}/${calls};ratio_pct=${ratio}`))
    } else {
      checks.push(check('retry', 'ok', `failed=${fails}/${calls}`))
    }
  }

  const contextPct = numeric(metrics, 'session.active.context_pct')
  if (contextPct !== undefined && contextPct > 70) {
    checks.push(check('context', 'warn', `pct=${contextPct};threshold=70`))
  }

  const usageMb = numeric(metrics, 'storage.usage_mb')
  const quotaMb = numeric(metrics, 'storage.quota_mb')
  if (usageMb !== undefined && quotaMb !== undefined && quotaMb > 0) {
    const pct = Math.round((usageMb / quotaMb) * 100)
    if (pct >= 80) {
      checks.push(check('storage', 'warn', `usage_mb=${usageMb};quota_mb=${quotaMb};pct=${pct}`))
    }
  }

  const fences = metrics['render.fences']
  if (fences) {
    const whole = /whole:(\d+)/.exec(fences)
    if (whole && Number.parseInt(whole[1], 10) > 0) {
      checks.push(check('render_fence', 'warn', `whole=${whole[1]};note=reply_fully_in_code_block`))
    }
  }

  const sessions = numeric(metrics, 'session.count')
  const hadLocalData = metrics['session.had_local_data'] === 'yes'
  if (sessions === 0 && hadLocalData) {
    checks.push(check('sessions', 'warn', 'count=0;note=local_data_marker_present'))
  }

  if (checks.length === 0) {
    checks.push(check('general', 'ok', 'no_anomaly'))
  }
  return checks
}

const formatSummary = (variant: string, version: string, metrics: ReportMetrics, checks: string[]): string[] => {
  const alerts = checks
    .filter((line) => /=(warn|fail);/.test(line))
    .map((line) => line.slice('check.'.length, line.indexOf('=')))
  const summary: string[] = [
    `summary.version=${version}`,
    `summary.variant=${variant}`,
    `summary.verdict=${alerts.length > 0 ? 'needs_attention' : 'normal'}`,
    `summary.alerts=${alerts.join(',') || 'none'}`,
  ]
  const pick = (target: string, source: string): void => {
    const value = metrics[source]
    if (value !== undefined && value !== '') {
      summary.push(`summary.${target}=${value}`)
    }
  }
  pick('sessions', 'session.count')
  pick('messages', 'session.active.messages')
  pick('cost_cny', 'usage.cost_cny')
  pick('calls', 'usage.calls')
  pick('tokens_in_avg', 'usage.tokens.in_avg')
  pick('tokens_out_avg', 'usage.tokens.out_avg')
  pick('cache_pct', 'usage.cache_pct')
  pick('prompt_cache', 'prompt.cache')
  pick('errors', 'network.fails')
  return summary
}

/** 组装最终报告文本：header + 目录 + summary + 分区 + checks + logs + calls */
export const formatDiagnosticsReport = (input: {
  variant: string
  version: string
  generated: string
  metrics: ReportMetrics
  checks: string[]
  logs: string
  calls: string
}): string => {
  const grouped: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(input.metrics)) {
    if (REPLACED.has(key)) {
      continue
    }
    const section = sectionOf(key)
    ;(grouped[section] ??= []).push(`${section === 'extras' && !key.includes('.') ? `extras.${key}` : key}=${value}`)
  }
  const sections = ['summary', ...REPORT_SECTIONS, 'checks', 'logs', 'calls']
  const lines: string[] = [
    `nightnote-diagnostics format=${REPORT_FORMAT}`,
    `variant=${input.variant}`,
    `version=${input.version}`,
    `generated=${input.generated}`,
    'privacy=no-chat-content;content-as=hash|length|count;api-key=never',
    `sections=${sections.join(',')}`,
    `summary.alerts=${formatSummary(input.variant, input.version, input.metrics, input.checks)[3].slice('summary.alerts='.length)}`,
  ]
  // summary 分区：先 verdict/alerts，再关键指标
  lines.push('## summary')
  lines.push(...formatSummary(input.variant, input.version, input.metrics, input.checks))
  for (const section of REPORT_SECTIONS) {
    const sectionLines = (grouped[section] ?? []).sort()
    lines.push('', `## ${section}`)
    lines.push(...(sectionLines.length > 0 ? sectionLines : ['-']))
  }
  lines.push('', '## checks')
  lines.push(...input.checks.sort())
  lines.push('', '## logs')
  lines.push(input.logs || 'none')
  lines.push('', '## calls')
  lines.push(input.calls || 'none')
  lines.push('')
  return lines.join('\n')
}

/** 从 chatTokens/ledger 这类聚合字符串里补结构化指标（解析失败就跳过） */
export const expandUsageMetrics = (metrics: ReportMetrics): void => {
  const tokenLine = metrics['usage.tokens']
  if (tokenLine) {
    const pickNumber = (name: string): number | undefined => {
      const match = new RegExp(`${name}:(-?\\d+)`).exec(tokenLine)
      return match ? Number.parseInt(match[1], 10) : undefined
    }
    const inP50 = pickNumber('in_p50')
    if (inP50 !== undefined) {metrics['usage.tokens.in_p50'] = String(inP50)}
    const inAvg = pickNumber('in_avg')
    if (inAvg !== undefined) {metrics['usage.tokens.in_avg'] = String(inAvg)}
    const inMax = pickNumber('in_max')
    if (inMax !== undefined) {metrics['usage.tokens.in_max'] = String(inMax)}
    const outP50 = pickNumber('out_p50')
    if (outP50 !== undefined) {metrics['usage.tokens.out_p50'] = String(outP50)}
    const outAvg = pickNumber('out_avg')
    if (outAvg !== undefined) {metrics['usage.tokens.out_avg'] = String(outAvg)}
    const outMax = pickNumber('out_max')
    if (outMax !== undefined) {metrics['usage.tokens.out_max'] = String(outMax)}
    const cache = /cache:(\d+)%/.exec(tokenLine)
    if (cache) {metrics['usage.cache_pct'] = cache[1]}
    const count = /count:(\d+)/.exec(tokenLine)
    if (count) {metrics['usage.chat_calls'] = count[1]}
  }
  const cacheLine = metrics['prompt.cache']
  if (cacheLine && !metrics['prompt.cache.system']) {
    const system = /system:([^ ]+)/.exec(cacheLine)
    const history = /history:([^ ]+)/.exec(cacheLine)
    if (system) {metrics['prompt.cache.system'] = system[1]}
    if (history) {metrics['prompt.cache.history'] = history[1]}
  }
  const modelLine = metrics['extras.model']
  if (modelLine && modelLine.includes('thinking:')) {
    const parsed = /^(\S+)\s+thinking:(\S+)\s+effort:(\S+)\s+safety[=:](\S+)/.exec(modelLine)
    if (parsed) {
      metrics['extras.model'] = parsed[1]
      metrics['extras.thinking'] = parsed[2]
      metrics['extras.effort'] = parsed[3]
      metrics['extras.safety'] = parsed[4]
    }
  }
  const failLine = metrics['network.fails']
  if (failLine) {
    const match = /^(\d+)\/(\d+)$/.exec(failLine)
    if (match) {
      metrics['network.fail_count'] = match[1]
      metrics['network.fail_total'] = match[2]
    }
  }
  const callsLine = metrics['network.calls']
  if (callsLine) {
    const match = /^(\d+)/.exec(callsLine)
    if (match) {metrics['network.call_count'] = match[1]}
  }
  const historyLine = metrics['attach.history']
  if (historyLine) {
    const match = /messages:(\d+) images:(\d+)/.exec(historyLine)
    if (match) {
      metrics['attach.history_messages'] = match[1]
      metrics['attach.history_images'] = match[2]
    }
  }
  const appFlag = metrics['env.app']
  if (appFlag === 'false' || appFlag === 'true') {
    metrics['env.app'] = appFlag === 'true' ? 'apk' : 'web'
  }
  const ledgerLine = metrics['usage.ledger']
  if (ledgerLine) {
    const cost = /¥([\d.]+)/.exec(ledgerLine)
    if (cost) {metrics['usage.cost_cny'] = cost[1]}
    const calls = /^(\d+) calls/.exec(ledgerLine)
    if (calls) {metrics['usage.calls'] = calls[1]}
    const byKind = /\(([^)]*)\)/.exec(ledgerLine)
    if (byKind) {metrics['usage.by_kind'] = byKind[1]}
  }
}
