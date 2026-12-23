import { useApiCalls } from './apiCalls.js'
import { loadUsageLedger, summarizeUsage } from './chat/usageLedger.js'
import { currentVersion } from './update.js'
import {
  buildChecks,
  expandUsageMetrics,
  formatDiagnosticsReport,
  parseFlatLines,
} from './diagnosticsReport.js'

/**
 * 本地诊断日志：记录运行期错误与少量环境信息，供用户导出求助。
 * 只存错误信息/堆栈与环境元数据，绝不存聊天正文、附件内容或 API Key。
 */
export type DiagnosticLevel = 'error' | 'warn' | 'info'

export type DiagnosticEntry = {
  at: number
  level: DiagnosticLevel
  message: string
  stack?: string
}

const KEY = 'yejian:diagnostics'
const MAX = 200
let installed = false

const read = (): DiagnosticEntry[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(raw)) {
      return []
    }
    return raw
      .filter((entry): entry is DiagnosticEntry => Boolean(entry && typeof entry === 'object'))
      .filter((entry) => typeof entry.at === 'number' && typeof entry.message === 'string')
  } catch {
    return []
  }
}

const write = (entries: DiagnosticEntry[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-MAX)))
  } catch {
    // 隐私模式/配额满：写不进去也不影响应用运行
  }
}

export const recordDiagnostic = (level: DiagnosticLevel, message: string, stack?: string) => {
  try {
    const entry: DiagnosticEntry = {
      at: Date.now(),
      level,
      message: message.slice(0, 3000),
      stack: stack ? stack.slice(0, 4000) : undefined,
    }
    const entries = read()
    entries.push(entry)
    write(entries)
  } catch {
    // 诊断日志永远不能影响主流程
  }
}

export const loadDiagnostics = (): DiagnosticEntry[] => read().sort((a, b) => b.at - a.at)

export const clearDiagnostics = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

const formatArg = (value: unknown): string => {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ''}`
  }
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

/** 在主入口尽早调用一次；重复调用无副作用。 */
export const initDiagnostics = () => {
  if (installed || typeof window === 'undefined') {
    return
  }
  installed = true
  window.addEventListener('error', (event) => {
    const error = event.error as Error | undefined
    recordDiagnostic(
      'error',
      `window.error: ${event.message || (error && error.message) || 'unknown'}`,
      error && error.stack
    )
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason as { message?: string; stack?: string } | undefined
    recordDiagnostic(
      'error',
      `unhandledrejection: ${reason?.message || String(event.reason)}`,
      reason?.stack
    )
  })
  // 只接管 console.error：大多数渲染异常最终会走到这里；保留原始输出。
  // eslint-disable-next-line no-console
  const originalError = console.error.bind(console)
  // eslint-disable-next-line no-console
  console.error = (...args: unknown[]) => {
    try {
      recordDiagnostic('error', `console.error: ${args.map(formatArg).join(' ')}`)
    } catch {
      // ignore
    }
    originalError(...args)
  }
  recordDiagnostic('info', `app-start version=${currentVersion()}`)
}

const environment = () => {
  const meta = document.querySelector('meta[name="application-version"]')
  let theme = ''
  try {
    theme = localStorage.getItem('yejian:theme-preference') ?? ''
  } catch {
    theme = 'unavailable'
  }
  return [
    `version=${currentVersion() || (meta && meta.getAttribute('content')) || '?'}`,
    `ua=${navigator.userAgent}`,
    `platform=${navigator.platform ?? '?'}`,
    `language=${navigator.language ?? '?'}`,
    `timezone=${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `screen=${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
    `theme=${theme || 'system'}`,
    `apk=${typeof (window as { YeJianAndroid?: unknown }).YeJianAndroid !== 'undefined'}`,
    `standalone=${window.matchMedia('(display-mode: standalone)').matches}`,
    `online=${navigator.onLine}`,
    `sw=${navigator.serviceWorker?.controller ? 'active' : 'none'}`,
    `url=${location.href}`,
    `boot=${window.__yejianBoot ? `${window.__yejianBoot.mounted ? 'mounted' : 'unmounted'}${window.__yejianBoot.reason ? ` reason=${window.__yejianBoot.reason}` : ''}` : '?'}`,
    `root=${document.getElementById('root')?.childElementCount ?? -1}`,
  ].join('\n')
}

const storageInfo = async () => {
  const lines: string[] = []
  try {
    const estimate = await navigator.storage?.estimate?.()
    if (estimate) {
      lines.push(`usage=${Math.round((estimate.usage ?? 0) / 1024 / 1024)}MB`)
      lines.push(`quota=${Math.round((estimate.quota ?? 0) / 1024 / 1024)}MB`)
    }
  } catch {
    lines.push('storage-estimate=unavailable')
  }
  try {
    const { useChatStore } = await import('./chat/store.js')
    const state = useChatStore.getState()
    lines.push(`sessions=${state.sessions.length}`)
    lines.push(`ready=${state.ready}`)
    // 「TEXT 文本框」类反馈：只数围栏、不带正文，直接判断是模型包了正文还是界面渲染问题
    try {
      const { tallyReplyFences } = await import('./chat/fenceTally.js')
      const tally = tallyReplyFences(Object.values(state.sessionCache ?? {}))
      lines.push(`replyFences=whole:${tally.whole} inline:${tally.inline} replies:${tally.replies}`)
    } catch {
      lines.push('replyFences=unavailable')
    }
    lines.push(`sessionErrors=${Object.keys(state.sessionLoadErrors ?? {}).length}`)
    try {
      const { countLocalSessions, hasChatDataMarker } = await import('./chat/db.js')
      const counts = await countLocalSessions()
      lines.push(`sessionStore=${counts.sessions} summaryStore=${counts.summaries}`)
      lines.push(`hadLocalData=${hasChatDataMarker() ? 'yes' : 'no'}`)
      try {
        const { detectVariant } = await import('./variant.js')
        lines.push(`variant=${await detectVariant()}`)
      } catch {
        lines.push('variant=unknown')
      }
    } catch {
      lines.push('sessionStore=unavailable')
    }
    try {
      const { readHotBackup } = await import('./chat/hotBackup.js')
      const hot = readHotBackup()
      lines.push(
        `hotBackup=${
          hot
            ? `${hot.sessionCount} chats @ ${new Date(hot.createdAt).toISOString()}`
            : 'none'
        }`
      )
    } catch {
      lines.push('hotBackup=unavailable')
    }
    try {
      const { readFingerprint } = await import('./chat/dataFingerprint.js')
      const fingerprint = readFingerprint()
      lines.push(
        `fingerprint=${
          fingerprint
            ? `${fingerprint.count} chats, last "${fingerprint.lastTitle}" @ ${new Date(
                fingerprint.latestUpdatedAt
              ).toISOString()}`
            : 'none'
        }`
      )
    } catch {
      lines.push('fingerprint=unavailable')
    }
    try {
      const { nativeStoreStats } = await import('./chat/nativeStore.js')
      const native = nativeStoreStats()
      lines.push(
        `nativeStore=${
          native.count > 0
            ? `${native.count} sessions @ ${new Date(native.latest).toISOString()}`
            : 'none'
        }`
      )
    } catch {
      lines.push('nativeStore=unavailable')
    }
    try {
      const databases = await indexedDB.databases?.()
      lines.push(
        `idb=${(databases ?? [])
          .map((database) => `${database.name ?? '?'}@${database.version ?? '?'}`)
          .join(',') || 'unavailable'}`
      )
    } catch {
      lines.push('idb=unavailable')
    }
  } catch {
    lines.push('sessions=unknown')
  }
  lines.push(`apiCalls=${useApiCalls.getState().entries.length}`)
  try {
    const usage = summarizeUsage(loadUsageLedger())
    lines.push(
      `ledger=${usage.entries.length} calls, ¥${usage.total.cost.toFixed(4)}` +
        `${usage.total.unknownCost > 0 ? `, unknown_cost:${usage.total.unknownCost}` : ''} (${usage.byKind
          .map((row) => `${row.kind}:${row.count}`)
          .join(',')})`
    )
  } catch {
    lines.push('ledger=unknown')
  }
  // token 分布：回答「消耗变大了没有、大在哪」——输入/输出/缓存命中分别统计（不读正文）
  try {
    const entries = loadUsageLedger()
      .filter((entry) => entry.kind === 'chat' && entry.output > 0)
      .slice(0, 50)
    if (entries.length > 0) {
      const pick = (values: number[]) => {
        const sorted = [...values].sort((a, b) => a - b)
        const sum = sorted.reduce((total, value) => total + value, 0)
        return {
          p50: sorted[Math.floor(sorted.length / 2)],
          avg: Math.round(sum / sorted.length),
          max: sorted[sorted.length - 1],
        }
      }
      // ledger 的 input 已包含 cacheRead，不要再加一次
      const input = pick(entries.map((entry) => entry.input))
      const output = pick(entries.map((entry) => entry.output))
      const cacheRead = entries.reduce((total, entry) => total + entry.cacheRead, 0)
      const totalInput = entries.reduce((total, entry) => total + entry.input, 0)
      const ratio = totalInput > 0 ? Math.round((cacheRead / totalInput) * 100) : 0
      // 网关没给缓存明细时不要把缺失当成 0 命中
      const cacheDetail = entries.some((entry) => entry.cacheDetail !== false)
      lines.push(
        `chatTokens=count:${entries.length} in_p50:${input.p50} in_avg:${input.avg} in_max:${input.max}` +
          ` out_p50:${output.p50} out_avg:${output.avg} out_max:${output.max} cache:${cacheDetail ? `${ratio}%` : 'unknown'}`
      )
    }
  } catch {
    lines.push('chatTokens=unavailable')
  }
  // 模型与思考档位（思考会显著增加输出 token）
  try {
    const { useSettings } = await import('./settings.js')
    const settings = useSettings.getState()
    lines.push(
      `model=${settings.model} thinking:${settings.thinking ? 'on' : 'off'} effort:${settings.thinkingEffort} safety:${settings.safety}`
    )
  } catch {
    lines.push('model=unknown')
  }
  // 失败/重试次数：失败重试会重复计费
  try {
    const calls = useApiCalls.getState().entries
    lines.push(`apiFails=${calls.filter((call) => !call.ok).length}/${calls.length}`)
  } catch {
    lines.push('apiFails=unavailable')
  }
  // 请求前缀指纹：缓存为什么没命中、token 为什么大（只含哈希与字符数，不含正文）
  try {
    const { getPromptFingerprint } = await import('./chat/promptFingerprint.js')
    const fingerprint = getPromptFingerprint()
    if (fingerprint && fingerprint.comparable) {
      const system = fingerprint.systemSame
        ? 'same'
        : `changed(${fingerprint.systemChanged.slice(0, 6).join(',') || 'unknown'})`
      const history =
        fingerprint.history === 'break'
          ? `break@${fingerprint.historyBreakAt}`
          : fingerprint.history
      lines.push(
        `promptCache=system:${system} history:${history} segs:${fingerprint.segments}` +
          ` systemChars:${fingerprint.systemChars} historyChars:${fingerprint.historyChars} messages:${fingerprint.messages}`
      )
    } else {
      lines.push('promptCache=first-request')
    }
  } catch {
    lines.push('promptCache=unavailable')
  }
  // 历史图片：每轮都会带上的图片数（图片按 token 计费，是最容易「突然变贵」的来源之一）
  try {
    const { useChatStore } = await import('./chat/store.js')
    const cached = Object.values(useChatStore.getState().sessionCache)
    let messagesWithImages = 0
    let images = 0
    for (const session of cached) {
      for (const message of session.messages) {
        if (message.role !== 'user') {
          continue
        }
        const count = message.files.filter((file) => file.isImage).length
        if (count > 0) {
          messagesWithImages += 1
          images += count
        }
      }
    }
    lines.push(`historyImages=messages:${messagesWithImages} images:${images}`)
  } catch {
    lines.push('historyImages=unavailable')
  }
  return lines.join('\n')
}

/** 生成可导出的纯文本诊断报告；不含聊天正文与 API Key。 */
/** v2 结构化指标：会话配置、记忆、世界书、附件、上传、前缀指纹、存储占用、失败聚合 */
const extraMetrics = async (): Promise<string[]> => {
  const lines: string[] = []
  try {
    const { useSettings } = await import('./settings.js')
    const settings = useSettings.getState()
    lines.push(`extras.model=${settings.model}`)
    lines.push(`extras.thinking=${settings.thinking ? 'on' : 'off'}`)
    lines.push(`extras.effort=${settings.thinkingEffort}`)
    lines.push(`extras.safety=${settings.safety}`)
    lines.push(`extras.auto_memory=${settings.autoMemory ? 'on' : 'off'}`)
    lines.push(`extras.worldbook_enabled=${settings.worldbookEnabled ? 'on' : 'off'}`)
    lines.push(`appearance.theme_pref=${settings.themePreference}`)
    try {
      // 确认用户手上跑的是哪一份热修补丁（web 热修不改版本号，只能看入口 bundle 名）
      const script = document.querySelector<HTMLScriptElement>('script[src*="static/js/"]')
      if (script) {
        lines.push(`build.asset=${script.getAttribute('src') ?? '-'}`)
      }
    } catch {
      // 忽略
    }
    try {
      // 玻璃拟态 / 悬浮球是经典版滑动掉帧的可疑项，下次报告可以据此判断
      const { getClassicAppearance } = await import('./classicAppearance.js')
      const classic = getClassicAppearance()
      lines.push(`appearance.glass=${classic.glass ? 'on' : 'off'}`)
      lines.push(`appearance.glass_transparency=${classic.glassTransparency}`)
      lines.push(`appearance.floating_ball=${classic.floatingBall ? 'on' : 'off'}`)
      lines.push(`appearance.skin=${classic.skin}`)
    } catch {
      // 经典版外观模块不可用时省略
    }
    try {
      const { loadWorldbook } = await import('./worldbook.js')
      const entries = loadWorldbook()
      lines.push(`prompt.worldbook.entries=${entries.length}`)
      lines.push(`prompt.worldbook.constant=${entries.filter((entry) => entry.constant).length}`)
    } catch {
      // 世界书不可用时省略
    }
    const { useChatStore } = await import('./chat/store.js')
    const { getContextUsage } = await import('./chat/context.js')
    const { getFormatPresetForSession } = await import('./formatPresets.js')
    const sessions = Object.values(useChatStore.getState().sessionCache).sort(
      (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
    )
    let active: (typeof sessions)[number] | undefined = sessions[0]
    if (!active) {
      // 导出时若刚重启/在首页，sessionCache 还是空的：按当前打开的会话补读一次，
      // 否则报告里整段 session.active 缺失，看不到会话大小。
      try {
        const activeId = useChatStore.getState().activeId
        if (activeId) {
          const { loadSession } = await import('./chat/db.js')
          active = (await loadSession(activeId)) ?? undefined
        }
      } catch {
        // 读不到就保持缺失
      }
    }
    if (active) {
      const usage = getContextUsage(active)
      lines.push(`session.active.id=${active.id.slice(0, 8)}`)
      lines.push(`session.active.mode=${(active as { mode?: string }).mode ?? 'chat'}`)
      lines.push(`session.active.messages=${active.messages.length}`)
      lines.push(`session.active.rounds=${usage.rounds}`)
      lines.push(`session.active.folded=${usage.foldedRounds}`)
      lines.push(`session.active.context_pct=${Math.round(usage.ratio * 100)}`)
      lines.push(`session.active.tokens=${usage.usedTokens}/${usage.limitTokens}`)
      const notes = active.memory?.notes ?? []
      lines.push(`prompt.memory.notes=${notes.length}`)
      lines.push(
        `prompt.memory.chars=${notes.reduce((total, note) => total + (note.text?.length ?? 0), 0)}`
      )
      lines.push(
        `prompt.memory.checkpoint_chars=${active.memory?.checkpoint?.summary?.trim().length ?? 0}`
      )
      lines.push(`prompt.author_note.chars=${active.authorNote?.trim().length ?? 0}`)
      lines.push(`prompt.author_note.position=${active.authorNotePosition ?? 'chat'}`)
      lines.push(`prompt.format_preset=${getFormatPresetForSession(active.id) ?? 'off'}`)
      let images = 0
      let docs = 0
      for (const message of active.messages) {
        if (message.role !== 'user') {
          continue
        }
        for (const file of message.files) {
          if (file.isImage) {
            images += 1
          } else {
            docs += 1
          }
        }
      }
      lines.push(`attach.images=${images}`)
      lines.push(`attach.docs=${docs}`)
    }
    try {
      const { useUploads } = await import('./attachments.js')
      const tasks = Object.values(useUploads.getState().tasks)
      lines.push(`attach.uploads_failed=${tasks.filter((task) => task.status === 'error').length}`)
      lines.push(`attach.uploads_pending=${tasks.filter((task) => task.status === 'uploading').length}`)
    } catch {
      // 上传状态不可用时省略
    }
    const { getPromptFingerprint } = await import('./chat/promptFingerprint.js')
    const fingerprint = getPromptFingerprint()
    if (fingerprint) {
      lines.push(
        `prompt.cache.system=${fingerprint.systemSame ? 'same' : `changed(${fingerprint.systemChanged.join(',')})`}`
      )
      lines.push(
        `prompt.cache.history=${fingerprint.history === 'break' ? `break@${fingerprint.historyBreakAt}` : fingerprint.history}`
      )
      lines.push(`prompt.system.chars=${fingerprint.systemChars}`)
      lines.push(`prompt.system.tokens_est=${Math.round(fingerprint.systemChars / 4)}`)
      lines.push(`prompt.system.segments=${fingerprint.ids.join(',')}`)
      lines.push(`prompt.history.chars=${fingerprint.historyChars}`)
      lines.push(`prompt.history.messages=${fingerprint.messages}`)
      const memoryInSystem =
        fingerprint.ids.includes('memory-note') || fingerprint.ids.includes('memory-notes')
      lines.push(`prompt.memory.in_system=${memoryInSystem ? 'on' : 'off'}`)
      lines.push(`prompt.cache.comparable=${fingerprint.comparable ? 'yes' : 'no'}`)
    }
  } catch (error) {
    lines.push(`extras.metrics_error=${String(error).slice(0, 80)}`)
  }
  // 存储各键占用（只算长度，不读内容）
  try {
    let bytes = 0
    const sizes: { key: string; bytes: number }[] = []
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (!key) {
        continue
      }
      const size = key.length + (localStorage.getItem(key)?.length ?? 0)
      bytes += size
      sizes.push({ key, bytes: size })
    }
    sizes.sort((a, b) => b.bytes - a.bytes)
    lines.push(`storage.ls.keys=${localStorage.length}`)
    lines.push(`storage.ls.bytes=${bytes}`)
    lines.push(
      `storage.ls.top=${sizes
        .slice(0, 8)
        .map((row) => `${row.key}=${row.bytes}`)
        .join(',')}`
    )
  } catch {
    lines.push('storage.ls=unavailable')
  }
  // 网络失败聚合（按错误类型）
  try {
    const entries = useApiCalls.getState().entries
    const failures = entries.filter((call) => !call.ok)
    const byKind = new Map<string, number>()
    for (const call of failures) {
      const kind = call.status ? 'http' : (call.error ?? 'unknown').replace(/[=;\n]/g, '_').slice(0, 24)
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1)
    }
    lines.push(`network.fails_total=${failures.length}`)
    lines.push(
      `network.fails_by_kind=${[...byKind.entries()].map(([kind, count]) => `${kind}:${count}`).join(',') || 'none'}`
    )
    const last = failures[0]
    if (last) {
      lines.push(`network.last_fail.at=${new Date(last.at).toISOString()}`)
      lines.push(`network.last_fail.status=${last.status ?? '-'}`)
      lines.push(`network.last_fail.error=${(last.error ?? '-').slice(0, 60)}`)
      lines.push(`network.last_fail.request_id=${last.requestId ?? '-'}`)
    }
  } catch {
    lines.push('network.fails_by_kind=unavailable')
  }
  // 最近一次请求的图片使用、服务端实际输入 token、API 供应商
  try {
    const { getRequestImageStats, getActualInputTokens } = await import('./chat/actualTokens.js')
    const stats = getRequestImageStats()
    if (stats) {
      lines.push(`attach.request_images_included=${stats.imagesIncluded}`)
      lines.push(`attach.request_images_skipped=${stats.imagesSkipped}`)
    }
    const { useChatStore } = await import('./chat/store.js')
    const sessions = Object.values(useChatStore.getState().sessionCache).sort(
      (a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
    )
    const active = sessions[0]
    if (active) {
      const actual = getActualInputTokens(active.id)
      if (actual) {
        lines.push(`usage.actual_input_tokens=${actual}`)
      }
    }
    const { useSettings } = await import('./settings.js')
    const settings = useSettings.getState()
    lines.push(`extras.api_origin=${settings.apiOrigin ? new URL(settings.apiOrigin).host : 'api.deepseek.com'}`)
    lines.push(`extras.history_image_mode=${settings.historyImageMode}`)
    const { IMAGE_CAPS } = await import('./chat/imageBudget.js')
    lines.push(`extras.history_image_cap=${IMAGE_CAPS.recent.count}/${IMAGE_CAPS.recent.bytes}`)
  } catch (error) {
    lines.push(`attach.request_images=unavailable`)
  }
  // 事件计数、启动耗时、更新检查、附属功能
  try {
    const { getDiagnosticsSignals } = await import('./diagnosticsSignals.js')
    const signals = getDiagnosticsSignals()
    for (const [name, count] of Object.entries(signals.counts)) {
      lines.push(`${name}=${count}`)
    }
    for (const [name, detail] of Object.entries(signals.last)) {
      if (signals.counts[name]) {
        lines.push(`${name}.last=${detail}`)
      }
    }
    const boot = Object.entries(signals.boot)
    if (boot.length > 0) {
      lines.push(`perf.boot=${boot.map(([stage, ms]) => `${stage}:${ms}ms`).join(',')}`)
    }
    try {
      const { getPerfSnapshot } = await import('./perfMonitor.js')
      const perf = getPerfSnapshot()
      lines.push(`perf.dom_nodes=${document.getElementsByTagName('*').length}`)
      lines.push(`perf.rendered_messages=${document.querySelectorAll('[data-message-id]').length}`)
      lines.push(`perf.longtasks=${perf.longTasks}`)
      lines.push(`perf.longtask_max_ms=${perf.longTaskMax}`)
      lines.push(`perf.scroll_frames=${perf.scrollFrames}`)
      lines.push(`perf.scroll_slow=${perf.scrollSlow}`)
      lines.push(`perf.scroll_worst_ms=${perf.scrollWorst}`)
      lines.push(`perf.session_loads=${perf.sessionLoads}`)
      lines.push(`perf.session_load_last_ms=${perf.sessionLoadMsLast}`)
      lines.push(`perf.session_load_max_ms=${perf.sessionLoadMsMax}`)
      lines.push(`perf.stats_since=${new Date(perf.since).toISOString()}`)
      lines.push(`perf.images=${document.images.length}`)
      lines.push(`perf.videos=${document.getElementsByTagName('video').length}`)
    } catch {
      // 性能信息不可用时省略
    }
    if (signals.update.at) {
      lines.push(`build.update.at=${new Date(signals.update.at).toISOString()}`)
      lines.push(`build.update.result=${signals.update.result ?? '-'}`)
      if (signals.update.detail) {
        lines.push(`build.update.detail=${signals.update.detail}`)
      }
    }
    try {
      const { useDrafts } = await import('./chat/drafts.js')
      const { useUploads } = await import('./attachments.js')
      const tasks = useUploads.getState().tasks
      let attachments = 0
      let pending = 0
      let failed = 0
      let missing = 0
      for (const draft of useDrafts.getState().drafts.values()) {
        for (const item of draft.attachments) {
          attachments += 1
          const task = tasks[item.id]
          if (!task) {
            missing += 1
          } else if (task.status === 'uploading') {
            pending += 1
          } else if (task.status === 'error') {
            failed += 1
          }
        }
      }
      lines.push(`ui.draft_attachments=${attachments}`)
      lines.push(`ui.upload_pending=${pending}`)
      lines.push(`ui.upload_failed=${failed}`)
      lines.push(`ui.upload_missing_task=${missing}`)
      const liveStreams = await import('./chat/store.js')
      lines.push(`ui.streaming=${Object.keys(liveStreams.useChatStore.getState().streaming).length}`)
    } catch {
      // 草稿/上传信息不可用时省略
    }
    lines.push('extras.plugins=0')
    lines.push(`extras.tts=${typeof window !== 'undefined' && 'speechSynthesis' in window ? 'available' : 'unavailable'}`)
    const { useSettings } = await import('./settings.js')
    const settings = useSettings.getState() as { search?: boolean; twoStepSearch?: boolean }
    lines.push(`extras.search=${settings.search ? 'on' : 'off'}`)
    lines.push(`extras.two_step_search=${settings.twoStepSearch ? 'on' : 'off'}`)
  } catch (error) {
    lines.push(`extras.signals_error=${String(error).slice(0, 60)}`)
  }
  return lines
}

export const buildDiagnosticsReport = async (): Promise<string> => {
  const flat = [...environment().split('\n'), ...(await storageInfo()).split('\n')]
  let extras: string[] = []
  try {
    extras = await extraMetrics()
  } catch {
    extras = ['extras.metrics_error=unavailable']
  }
  const metrics = parseFlatLines([...flat, ...extras])
  expandUsageMetrics(metrics)
  const checks = buildChecks(metrics)
  const logs = loadDiagnostics()
    .slice(0, 60)
    .map(
      (entry) =>
        `[${new Date(entry.at).toISOString()}] ${entry.level}: ${entry.message}${entry.stack ? `\n${entry.stack}` : ''}`
    )
    .join('\n')
  const calls = useApiCalls
    .getState()
    .entries.slice(0, 40)
    .map(
      (call) =>
        `[${new Date(call.at).toISOString()}] kind=${call.kind} ${call.method} ${call.host}${call.path} status=${call.status ?? '-'} ttfb=${call.ms}ms ok=${call.ok}${call.model ? ` model=${call.model}` : ''}${call.error ? ` error=${call.error}` : ''}${call.requestId ? ` requestId=${call.requestId}` : ''}`
    )
    .join('\n')
  return formatDiagnosticsReport({
    variant: metrics['build.variant'] ?? 'unknown',
    version: metrics['build.version'] ?? currentVersion(),
    generated: new Date().toISOString(),
    metrics,
    checks,
    logs,
    calls,
  })
}

export const downloadDiagnostics = async () => {
  const report = await buildDiagnosticsReport()
  const blob = new Blob([report], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `yejian-diagnostics-${new Date().toISOString().slice(0, 10)}.txt`
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
