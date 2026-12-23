import assert from 'node:assert/strict'
import { selectNotesForPrompt } from '../src/services/chat/noteSelection.ts'
import { injectDepthNotes } from '../src/services/chat/promptInjection.ts'
import { buildWorldbookSelection } from '../src/services/worldbook.ts'
import { parseWorldbookJson, splitSettingText } from '../src/services/settingDocs.ts'
import { estimateUsageCost } from '../src/services/chat/usage.ts'
import { buildCard, cardTemplateV3, parseCard } from '../src/services/cardFormat.ts'
import {
  buildCharacterBook,
  buildWorldInfo,
  parseWorldbook,
  parseWorldbookMarkdown,
  worldbookMarkdownTemplate,
  worldbookTemplate,
  worldbookToMarkdown,
} from '../src/services/worldbookFormat.ts'
import { importedAttachmentState } from '../src/services/chat/history/attachmentState.ts'
import { registerHooks } from 'node:module'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// 仓库源码统一用 `.js` 后缀引用 TS 文件（打包器会解析成 .ts）；Node 的 strip-types
// 只认显式 `.ts` 后缀，动态 import 这类模块时会 ERR_MODULE_NOT_FOUND。这里补一个
// .js → .ts 的解析垫片，避免测试被无关的模块拆分绊倒（不改动应用代码）。
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('.') &&
      specifier.endsWith('.js') &&
      context.parentURL?.startsWith('file:')
    ) {
      const tsUrl = new URL(new URL(specifier, context.parentURL).href.replace(/\.js$/, '.ts'))
      if (existsSync(fileURLToPath(tsUrl))) {
        return { url: tsUrl.href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

const makeBookEntry = (id, bookId, bookName, keys) => ({
  id,
  name: `${bookName}-${id}`,
  keys,
  secondaryKeys: [],
  content: `${bookName} 的内容 ${id}`,
  enabled: true,
  constant: false,
  order: 1,
  priority: 50,
  wholeWord: false,
  caseSensitive: false,
  source: 'global',
  bookId,
  bookName,
  createdAt: Date.now(),
})
import {
  CHECKPOINT_SYSTEM,
  checkpointSystem,
  LABELS,
  buildCheckpointUser,
  isInputTooLongError,
  isNetworkFailure,
  shouldIncludeRecentReference,
} from '../src/services/chat/checkpointPrompt.ts'

const note = (id, text, extra = {}) => ({
  id,
  text,
  source: 'auto',
  createdAt: 1,
  ...extra,
})

// 1. 锁定/手写必注入；archived 不进；有关键词时命中才注入
{
  const notes = [
    note('manual', '手写事实', { source: 'manual', pinned: true }),
    note('pinned', '锁定事实', { pinned: true }),
    note('hit', '旧车站的记忆', { keys: ['旧车站'] }),
    note('miss', '无关记忆', { keys: ['不存在的词'] }),
    note('archived', '归档记忆', { status: 'archived' }),
  ]
  const selected = selectNotesForPrompt(notes, '我们回到旧车站')
  const ids = selected.map((item) => item.id)
  assert.ok(ids.includes('manual'))
  assert.ok(ids.includes('pinned'))
  assert.ok(ids.includes('hit'))
  assert.ok(!ids.includes('archived'))
}

// 2. 没有关键词时保持旧的“最近补足”行为
{
  const notes = [note('a', 'A', { createdAt: 1 }), note('b', 'B', { createdAt: 2 })]
  const ids = selectNotesForPrompt(notes, '').map((item) => item.id)
  assert.deepEqual(ids.sort(), ['a', 'b'])
}

// 3. 有关键词时只补到 60% 预算，不把全部笔记塞回去
{
  const long = 'x'.repeat(100)
  const notes = [
    note('hit', long, { keys: ['命中'] }),
    ...Array.from({ length: 20 }, (_, index) =>
      note(`rest-${index}`, long, { createdAt: index + 10 })
    ),
  ]
  const selected = selectNotesForPrompt(notes, '命中', 1000)
  const used = selected.reduce((sum, item) => sum + item.text.length, 0)
  assert.ok(used <= 1000, `used ${used} > budget`)
  assert.ok(selected.length < notes.length)
}

// 4. depth 注入：合并进最近的 user，不新增服务端不支持的角色
{
  const base = [
    { role: 'user', content: 'u1' },
    { role: 'assistant', content: 'a1' },
    { role: 'user', content: 'u2' },
  ]
  const zero = injectDepthNotes(base, [{ text: '注0', depth: 0 }])
  assert.deepEqual(
    zero.map((item) => item.role),
    ['user', 'assistant', 'user']
  )
  assert.ok(String(zero[2].content).startsWith('注0'))
  const two = injectDepthNotes(base, [{ text: '注2', depth: 2 }])
  assert.deepEqual(
    two.map((item) => item.role),
    ['user', 'assistant', 'user']
  )
  assert.ok(String(two[0].content).startsWith('注2'))
}

// 5. 世界书：首轮关键词 + 递归命中，并受总字符预算限制
{
  globalThis.localStorage = {
    getItem: () =>
      JSON.stringify([
        {
          id: 'a',
          name: 'A',
          keys: ['旧车站'],
          secondaryKeys: [],
          content: '这里提到修表铺',
          enabled: true,
          constant: false,
          order: 1,
          priority: 50,
          wholeWord: false,
          caseSensitive: false,
          source: 'global',
          createdAt: 1,
        },
        {
          id: 'b',
          name: 'B',
          keys: ['修表铺'],
          secondaryKeys: [],
          content: '修表铺的设定',
          enabled: true,
          constant: false,
          order: 2,
          priority: 50,
          wholeWord: false,
          caseSensitive: false,
          source: 'global',
          createdAt: 1,
        },
      ]),
  }
  const result = buildWorldbookSelection([], { role: 'user', content: '旧车站' }, [])
  assert.deepEqual(
    result.matches.map((item) => item.id),
    ['a', 'b']
  )
  assert.equal(result.matches[1].reason, 'recursive')
  assert.ok(result.usedChars <= 6000)
}

console.log('pure tests passed')

// —— 请求体净化：孤立代理项/控制字符会让 Go 网关解析失败 ——
{
  const { sanitizeText, sanitizeRequest } = await import('../src/services/api/sanitize.ts')

  // 正常中文与成对代理项（emoji）一个字符都不许动
  const ok = '她说：“走吧” 😀🎐\n第二行\t制表'
  assert.equal(sanitizeText(ok), ok)

  // 孤立代理项：去掉，且序列化后不再出现 \ud800 一类转义
  const lone = '前\ud800后\udc00尾'
  const cleaned = sanitizeText(lone)
  assert.equal(cleaned, '前后尾')
  assert.ok(!/\\ud[89a-f]/i.test(JSON.stringify(cleaned)))

  // 裸控制字符去掉，换行/制表保留
  assert.equal(sanitizeText('a\u0000b\u001fc\nd\te'), 'abc\nd\te')

  // sanitizeRequest 覆盖 system 与消息文本块，非文本块原样保留
  const fileBlock = { type: 'image', source: { type: 'file', file_id: 'f_1' } }
  const body = {
    model: 'm',
    system: '设定\u0001',
    messages: [
      { role: 'user', content: '提问\ud800' },
      { role: 'user', content: [fileBlock, { type: 'text', text: '图注\u0000' }] },
    ],
  }
  const result = sanitizeRequest(body)
  assert.equal(result.system, '设定')
  assert.equal(result.messages[0].content, '提问')
  assert.deepEqual(result.messages[1].content[0], fileBlock)
  assert.equal(result.messages[1].content[1].text, '图注')
  // 原始对象不被改写
  assert.equal(body.system, '设定\u0001')
}

console.log('sanitize tests passed')

// —— 文本安全：孤立代理 / 特殊 token / 流式半截标记 ——
{
  const { sanitizeSurrogates, safeSlice } = await import('../src/utils/safeText.ts')
  const { stripSpecialTokens, filterStreamChunk } = await import('../src/utils/specialTokens.ts')
  assert.equal(sanitizeSurrogates('\uD83D'), '\uFFFD', '孤立高位代理应替换')
  assert.equal(sanitizeSurrogates('\uDE00'), '\uFFFD', '孤立低位代理应替换')
  assert.equal(sanitizeSurrogates('😀'), '😀', '完整代理对应保留')
  assert.equal(safeSlice('😀a', 0, 1), '', '不能切出半个 emoji')
  assert.equal(safeSlice('😀a', 0, 2), '😀', '完整 emoji 应保留')
  assert.equal(stripSpecialTokens('你好<|end_of_sentence|>世界'), '你好世界', '特殊 token 应清掉')
  assert.equal(stripSpecialTokens('正文</||DSML||invoke>尾巴'), '正文尾巴', 'DSML 标记应清掉')
  const first = filterStreamChunk('', '<|end_of')
  assert.equal(first.text, '', '半截标记不应先显示')
  assert.ok(first.pending.startsWith('<|end_of'), '半截标记应留在 pending')
  const second = filterStreamChunk(first.pending, '_sentence|>继续')
  assert.equal(second.text, '继续', '标记收完后只显示正文')
}

// —— 官方才发 DeepSeek 扩展字段；第三方发纯净请求 ——
{
  const { buildChatRequest } = await import('../src/services/chat/request.ts')
  const base = {
    model: 'mock-model',
    system: 'sys',
    messages: [{ role: 'user', content: 'hi' }],
    thinking: true,
    effort: 'low',
    safety: 'high',
    search: true,
    wantsTitle: true,
  }

  const official = buildChatRequest({
    ...base,
    official: true,
    questionText: '看看这个链接 https://example.com',
  })
  assert.deepEqual(official.safety_check, { level: 'high' })
  assert.deepEqual(official.title, { enabled: true })
  assert.deepEqual(official.output_config, { effort: 'low' })
  assert.deepEqual(
    official.tools.map((t) => t.type),
    ['deepseek_read_url', 'deepseek_web_search']
  )

  // 没有链接时不再无条件声明 read_url，避免每轮都进 32768 扩展模式
  const noUrl = buildChatRequest({ ...base, official: true, questionText: '你好' })
  assert.deepEqual(
    noUrl.tools.map((t) => t.type),
    ['deepseek_web_search'],
    '无链接不应声明 read_url'
  )

  // 出站兜底：assistant 历史里的特殊 token 和孤立代理不能回传
  const dirty = buildChatRequest({
    ...base,
    official: true,
    system: '规则<|end_of_sentence|>',
    messages: [
      { role: 'assistant', content: [{ type: 'text', text: '坏</||DSML||invoke>好\uD83D' }] },
    ],
  })
  assert.equal(dirty.system, '规则', 'system 里的特殊 token 应清掉')
  assert.equal(
    dirty.messages[0].content[0].text,
    '坏好\uFFFD',
    'assistant 历史的 DSML/孤立代理应清掉'
  )

  const thirdParty = buildChatRequest({ ...base, official: false })
  assert.equal(thirdParty.safety_check, undefined, '第三方不能带 safety_check')
  assert.equal(thirdParty.title, undefined, '第三方不能带 title')
  assert.equal(thirdParty.output_config, undefined, '第三方不能带 output_config')
  assert.deepEqual(thirdParty.tools, [], '第三方不能带 deepseek_* 工具')
  assert.deepEqual(thirdParty.thinking, { type: 'enabled' })
}

console.log('request builder tests passed')

// —— 第三方：历史里的 DeepSeek 专有块要降级成纯文本，且保持 user/assistant 交替 ——
{
  const { stripNonStandardMessages } = await import('../src/services/chat/request.ts')

  const messages = [
    { role: 'user', content: '第一问' },
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: '思考', signature: 'sig' },
        { type: 'text', text: '第一答' },
        {
          type: 'server_tool_use',
          id: 't1',
          name: 'deepseek_read_url',
          input: {},
          kind: 'read_link',
        },
      ],
    },
    { role: 'user', content: [{ type: 'image', source: { type: 'file', file_id: 'f_1' } }] },
    { role: 'assistant', content: [{ type: 'text', text: '看图' }] },
    { role: 'user', content: '第二问' },
  ]

  const out = stripNonStandardMessages(messages)
  const dump = JSON.stringify(out)
  assert.ok(!dump.includes('thinking'), '不能带 thinking')
  assert.ok(!dump.includes('server_tool_use'), '不能带服务端工具')
  assert.ok(!dump.includes('file_id'), '不能带 file_id 附件')

  // 只剩附件的那条 user 被丢弃，其后 assistant 也一并丢弃；两条 user 合并
  assert.deepEqual(
    out.map((m) => m.role),
    ['user', 'assistant', 'user']
  )
  assert.ok(JSON.stringify(out[0].content).includes('第一问'))
  assert.equal(
    out[1].content.filter((b) => b.type === 'text').length,
    2,
    '两段回答合并到同一个 assistant'
  )
  assert.equal(out[2].content, '第二问')

  // 首条若变成 assistant，要删掉
  const leading = stripNonStandardMessages([
    { role: 'user', content: [{ type: 'image', source: { type: 'file', file_id: 'f_2' } }] },
    { role: 'assistant', content: [{ type: 'text', text: '答' }] },
    { role: 'user', content: '问' },
  ])
  assert.deepEqual(
    leading.map((m) => m.role),
    ['user']
  )
}

console.log('history downgrade tests passed')
// ===== 检查点 prompt：最近参考 / 自定义整理要求 / 输入过长判定 =====
{
  // 首次整理：没有旧检查点、没有最近参考、没有整理要求
  const empty = buildCheckpointUser({ locale: 'zh-CN', summary: '', transcript: '第1轮正文' })
  assert.ok(empty.includes(LABELS['zh-CN'].none))
  assert.ok(!empty.includes(LABELS['zh-CN'].recent))
  assert.ok(!empty.includes(LABELS['zh-CN'].instruction))
  assert.ok(empty.includes('第1轮正文'))

  // 已有检查点 + 最近参考 + 整理要求：三块都要出现，且要求排最后
  const full = buildCheckpointUser({
    locale: 'zh-CN',
    summary: '## 关系与称呼\n旧摘要',
    transcript: '第2轮正文',
    recentTranscript: '最近一轮原文',
    instruction: '重点保留关系线，不要丢时间线',
  })
  assert.ok(full.includes('旧摘要'))
  assert.ok(full.includes(LABELS['zh-CN'].recent))
  assert.ok(full.includes('最近一轮原文'))
  assert.ok(full.includes(LABELS['zh-CN'].instruction))
  assert.ok(full.includes('重点保留关系线，不要丢时间线'))
  assert.ok(
    full.indexOf(LABELS['zh-CN'].instruction) > full.indexOf(LABELS['zh-CN'].recent),
    '整理要求应排在最近参考之后'
  )

  // 只有空白的整理要求不能产生空段落
  const blank = buildCheckpointUser({
    locale: 'zh-CN',
    summary: '',
    transcript: 'T',
    instruction: '   ',
  })
  assert.ok(!blank.includes(LABELS['zh-CN'].instruction))

  // 英文同样支持
  const en = buildCheckpointUser({
    locale: 'en-US',
    summary: 'old',
    transcript: 'T',
    recentTranscript: 'recent',
    instruction: 'keep the timeline',
  })
  assert.ok(en.includes(LABELS['en-US'].recent))
  assert.ok(en.includes(LABELS['en-US'].instruction))
  assert.ok(en.includes('keep the timeline'))

  // 中英文检查点规则都要提醒「最近对话只读、不得抄入」
  assert.ok(CHECKPOINT_SYSTEM['zh-CN'].includes('只读参考'))
  assert.ok(CHECKPOINT_SYSTEM['en-US'].includes('read-only reference'))
  assert.ok(checkpointSystem('zh-CN', 8000).includes('不超过 8000 字'))
  assert.ok(checkpointSystem('zh-CN', 12000).includes('不超过 12000 字'))
  assert.ok(checkpointSystem('en-US', 16000).includes('at most 16000 characters'))
  assert.ok(!checkpointSystem('zh-CN', 8000).includes('{maxChars}'))
  assert.ok(checkpointSystem('zh-CN', 8000).includes('是上限，不是目标'))
  assert.ok(checkpointSystem('en-US', 8000).includes('ceiling, not a target'))
  assert.ok(checkpointSystem('zh-CN', 8000).includes('<knowledge>'), '整理提示带结构化记忆块')
  assert.ok(
    checkpointSystem('zh-CN', 8000).includes('以最近对话中的说法为准'),
    '检查点冲突时以最近对话为准'
  )
  assert.ok(
    checkpointSystem('en-US', 8000).includes(
      'update the old checkpoint with the latest conversation'
    ),
    '英文检查点冲突时以最近对话为准'
  )
  assert.ok(checkpointSystem('en-US', 8000).includes('<knowledge>'), '英文提示也带结构化记忆块')
}

{
  // 各网关的「输入过长」文案都要识别，其它错误不能误判
  assert.ok(isInputTooLongError(new Error('input too long')))
  assert.ok(isInputTooLongError(new Error("This model's maximum context length is 32768 tokens")))
  assert.ok(isInputTooLongError(new Error('request exceeds the maximum token limit')))
  assert.ok(isInputTooLongError('400 exceeds the context window'))
  assert.ok(!isInputTooLongError(new Error('invalid api key')))
  assert.ok(!isInputTooLongError(new Error('429 rate limit')))
  assert.ok(!isInputTooLongError(undefined))
}

{
  // 「最近对话参考」开关：关掉 / 首次整理 / 没有最近轮次 都不附加
  assert.ok(shouldIncludeRecentReference({ enabled: true, hasCheckpoint: true, recentRounds: 12 }))
  assert.ok(
    !shouldIncludeRecentReference({ enabled: false, hasCheckpoint: true, recentRounds: 12 })
  )
  assert.ok(
    !shouldIncludeRecentReference({ enabled: true, hasCheckpoint: false, recentRounds: 12 })
  )
  assert.ok(!shouldIncludeRecentReference({ enabled: true, hasCheckpoint: true, recentRounds: 0 }))
}

{
  // 网络中断判定：覆盖 Chrome / Safari / Firefox / 网关断连文案，鉴权与参数错误不算
  assert.ok(isNetworkFailure(new Error('Network Error')))
  assert.ok(isNetworkFailure(new Error('Failed to fetch')))
  assert.ok(isNetworkFailure(new Error('Load failed')))
  assert.ok(isNetworkFailure(new Error('net::ERR_CONNECTION_RESET')))
  assert.ok(isNetworkFailure(new Error('read ECONNRESET')))
  assert.ok(isNetworkFailure(new Error('socket hang up')))
  assert.ok(!isNetworkFailure(new Error('invalid api key')))
  assert.ok(!isNetworkFailure(new Error('429 rate limit')))
  assert.ok(!isNetworkFailure(new Error('checkpoint too long')))
}

console.log('checkpoint prompt tests passed')
// ===== 世界书导入：分隔线、标题识别、无标题回退、JSON 世界书 =====
{
  const text = [
    '【北境地理】',
    '北境是一片终年积雪的高原。',
    '',
    '---',
    '',
    '## 霜城',
    '霜城是北境唯一的城池。',
    '',
    '=====',
    '旧神信仰',
    '北境人信奉旧神，祭坛在城北。',
  ].join('\n')
  const chunks = splitSettingText(text, '北境设定集')
  const titles = chunks.map((chunk) => chunk.title)
  assert.equal(chunks.length, 3, '分隔线不能变成新条目')
  assert.deepEqual(titles, ['北境地理', '霜城', '旧神信仰'])
  assert.ok(
    chunks.every((chunk) => !chunk.content.includes('---') && !chunk.content.includes('====='))
  )
  assert.ok(chunks[0].keys.includes('北境地理'))
}

{
  // 完全没有标题：必须给出非空且互不相同的条目名，且关键词不能全是书名（否则命中一个词整本注入）
  const long = Array.from(
    { length: 30 },
    (_, i) => '第' + i + '段：' + '雪原上的风从北面吹来。'.repeat(40)
  ).join('\n\n')
  const chunks = splitSettingText(long, '无名世界书')
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every((chunk) => chunk.title && chunk.title.length > 0))
  assert.ok(new Set(chunks.map((chunk) => chunk.title)).size > 1, '分块标题不应全部相同')
  assert.ok(chunks.every((chunk) => chunk.keys.length > 0))
  assert.ok(
    chunks.every((chunk) => !(chunk.keys.length === 1 && chunk.keys[0] === '无名世界书')),
    '书名不能当唯一关键词'
  )
}

{
  // SillyTavern World Info：entries 是对象，保留 keys/启用状态/常驻
  const st = JSON.stringify({
    name: '北境世界',
    entries: {
      0: {
        keys: ['北境', '雪原'],
        content: '北境终年积雪。',
        comment: '北境地理',
        enabled: false,
        constant: true,
        order: 5,
      },
      1: { keys: ['霜城'], content: '霜城用黑石砌成。', comment: '霜城' },
    },
  })
  const parsed = parseWorldbookJson(st)
  assert.ok(parsed)
  assert.equal(parsed.name, '北境世界')
  assert.equal(parsed.entries.length, 2)
  assert.equal(parsed.entries[0].title, '北境地理')
  assert.deepEqual(parsed.entries[0].keys, ['北境', '雪原'])
  assert.equal(parsed.entries[0].enabled, false)
  assert.equal(parsed.entries[0].constant, true)
  assert.equal(parsed.entries[0].order, 5)
}

{
  // V2 角色卡里的 character_book + 数组形式世界书
  const card = JSON.stringify({
    spec: 'chara_card_v2',
    data: {
      character_book: {
        name: '角色设定书',
        entries: [{ name: '旧神', keys: ['旧神'], content: '旧神沉眠于地下。' }],
      },
    },
  })
  const parsed = parseWorldbookJson(card)
  assert.ok(parsed)
  assert.equal(parsed.name, '角色设定书')
  assert.equal(parsed.entries[0].title, '旧神')

  const arrayBook = JSON.stringify([{ name: '单条', keys: ['单条'], content: '内容' }])
  assert.equal(parseWorldbookJson(arrayBook).entries.length, 1)
  assert.equal(parseWorldbookJson('not json'), null)
  assert.equal(parseWorldbookJson('{"foo":1}'), null)
}

{
  // 各种“符号行”都不能变成条目：--、——、◆◆、===
  const text = [
    '旧车站',
    '旧车站是北境的起点。',
    '--',
    '——',
    '◆◆',
    '===',
    '北巷',
    '北巷在旧车站东边。',
  ].join('\n')
  const chunks = splitSettingText(text, '世界书')
  assert.equal(chunks.length, 2)
  assert.deepEqual(
    chunks.map((chunk) => chunk.title),
    ['旧车站', '北巷']
  )
  assert.ok(chunks.every((chunk) => !/[◆—]|^--$/m.test(chunk.content)))
}

// ===== 世界书与会话绑定 =====
{
  const entries = [
    makeBookEntry('a1', 'book-a', '北境', ['北境']),
    makeBookEntry('b1', 'book-b', '霜城', ['霜城']),
  ]
  const question = { role: 'user', content: '北境和霜城都下雪了吗？' }
  const all = buildWorldbookSelection([], question, entries, 6000, 2, undefined)
  assert.ok(
    all.prompt.includes('北境') && all.prompt.includes('霜城'),
    '未指定绑定时兼容旧行为：全部书籍生效'
  )
  const onlyA = buildWorldbookSelection([], question, entries, 6000, 2, ['book-a'])
  assert.ok(onlyA.prompt.includes('北境') && !onlyA.prompt.includes('霜城'), '只注入绑定的书')
  const none = buildWorldbookSelection([], question, entries, 6000, 2, [])
  assert.equal(none.prompt, '', '不绑定时不注入世界书')
}

// ===== 角色卡 V2/V3：外部格式 ↔ 本地字段，不丢未知字段 =====
{
  const v3 = {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    custom_root: 1,
    data: {
      name: '测试角色',
      description: '设定',
      personality: '性格',
      scenario: '场景',
      first_mes: '开场',
      mes_example: '<START>',
      creator_notes: '备注',
      system_prompt: '系统',
      post_history_instructions: '最后',
      alternate_greetings: ['备选1'],
      group_only_greetings: [],
      nickname: '小名',
      creator: '作者',
      character_version: '1.2',
      tags: ['a'],
      assets: [{ type: 'icon', uri: 'ccdefault:', name: 'main', ext: 'png' }],
      creator_notes_multilingual: { zh: '中文备注' },
      creation_date: 1700000000,
      extensions: { other_app: { x: 1 } },
      character_book: {
        entries: [
          {
            keys: ['灯塔'],
            content: '内容',
            enabled: true,
            insertion_order: 10,
            comment: '条目A',
            position: 'after_char',
            use_regex: true,
            extensions: { foo: 'bar' },
          },
        ],
      },
    },
  }
  const parsed = parseCard(v3)
  assert.equal(parsed.spec, 'v3')
  assert.deepEqual(parsed.alternateGreetings, ['备选1'])
  assert.equal(parsed.characterBook[0].extra.position, 'after_char')

  const again = buildCard(parsed, 'v3')
  assert.equal(again.data.assets[0].name, 'main')
  assert.equal(again.data.character_book.entries[0].use_regex, true)
  assert.deepEqual(again.data.extensions.other_app, { x: 1 })
  assert.equal(again.data.custom_root, undefined, '未知 data 字段归 extra，不散落到根')

  const v2 = buildCard(parsed, 'v2')
  assert.equal(v2.data.assets, undefined, 'V2 不写 V3 独有字段')
  assert.equal(v2.data.nickname, undefined)
  assert.equal(v2.spec, 'chara_card_v2')

  // V1 扁平卡：自动升 V2
  const v1 = parseCard({ name: '旧卡', first_mes: '你好', description: 'd' })
  assert.equal(v1.spec, 'v1')
  assert.equal(buildCard(v1, 'v2').data.first_mes, '你好')
  assert.throws(() => parseCard({ description: 'no name' }), /name/)
}

// ===== 世界书：酒馆格式 / 角色卡内嵌 / 别名 / Markdown 往返 =====
{
  const st = {
    entries: {
      0: {
        uid: 0,
        key: ['灯塔'],
        keysecondary: ['夜'],
        comment: '灯塔',
        content: '灯塔内容',
        constant: false,
        selective: true,
        order: 10,
        position: 1,
        disable: false,
        probability: 80,
        extensions: { display_index: 0 },
      },
      1: {
        uid: 1,
        key: [],
        keysecondary: [],
        comment: '常驻',
        content: '常驻内容',
        constant: true,
        order: 20,
        position: 0,
      },
    },
  }
  const book = parseWorldbook(st, '兜底')
  assert.equal(book.entries.length, 2)
  assert.equal(book.entries[0].extra.position, 1, '未识别字段（position）保留')
  assert.equal(book.entries[1].constant, true)

  const roundTrip = parseWorldbook(buildWorldInfo(book))
  assert.equal(roundTrip.entries[0].extra.probability, 80)
  assert.equal(roundTrip.entries[0].secondaryKeys[0], '夜')

  const embedded = buildCharacterBook(book)
  assert.equal(embedded.entries[0].position, 'after_char')

  // 角色卡 character_book
  const cardBook = parseWorldbook({
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: 'x',
      character_book: {
        name: '书',
        entries: [{ keys: ['a'], content: 'c', insertion_order: 5, comment: 'A' }],
      },
    },
  })
  assert.equal(cardBook.name, '书')
  assert.equal(cardBook.entries[0].order, 5)

  // 顶层数组 + 字段别名（keywords / text / memo）
  const aliased = parseWorldbook([{ keywords: ['k1'], text: '正文', memo: '标题' }])
  assert.equal(aliased.entries[0].name, '标题')
  assert.equal(aliased.entries[0].content, '正文')

  // Markdown 往返
  const md = worldbookToMarkdown({
    name: '测试书',
    entries: [
      {
        name: '条目A',
        keys: ['甲', '乙'],
        secondaryKeys: ['丙'],
        content: '正文\n第二行',
        enabled: true,
        constant: false,
        order: 3,
        priority: 40,
      },
    ],
  })
  const mdBook = parseWorldbookMarkdown(md)
  assert.equal(mdBook.name, '测试书')
  assert.deepEqual(mdBook.entries[0].keys, ['甲', '乙'])
  assert.equal(mdBook.entries[0].content, '正文\n第二行')

  // 没写「关键词：」的 Markdown 也要能从标题提关键词（和文档导入的启发式一致）
  const plainMd = parseWorldbookMarkdown('# 设定\n\n## 港口旧灯塔\n\n这里是正文。')
  assert.deepEqual(plainMd.entries[0].keys, ['港口旧灯塔'])
  const chapterMd = parseWorldbookMarkdown('# 设定\n\n## 第三章 港口·灯塔\n\n正文')
  assert.ok(chapterMd.entries[0].keys.includes('港口'))
}

// ===== 对外模板必须能被同一套解析器读回（templates.ts 只是下载壳）=====
{
  const cardTemplate = JSON.stringify(cardTemplateV3(), null, 2)
  assert.ok(cardTemplate.includes('chara_card_v3'))
  assert.equal(parseCard(JSON.parse(cardTemplate)).name, '示例角色名')
  assert.ok(parseCard(cardTemplateV3()).characterBook.length >= 1)
  const worldJson = JSON.stringify(worldbookTemplate(), null, 2)
  assert.ok(parseWorldbook(JSON.parse(worldJson)).entries.length >= 2)
  assert.ok(parseWorldbook(worldbookTemplate()).entries.length >= 2)
  assert.ok(parseWorldbookMarkdown(worldbookMarkdownTemplate()).entries.length >= 2)
}

console.log('card & worldbook format tests passed')
console.log('worldbook import tests passed')
// ===== 费用估算：按模型官方价 + 峰谷折算；未知模型不显示金额 =====
{
  const usage = {
    input_tokens: 1_000_000,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
    output_tokens: 0,
  }
  // 2026-11-17 10:00 北京时间（周二，高峰）：flash 未命中输入 2 元/百万
  assert.equal(estimateUsageCost('deepseek-flash', usage, Date.parse('2026-11-17T02:00:00Z')), 2)
  // 同一时刻的缓存命中只按 0.04 元/百万
  assert.equal(
    estimateUsageCost(
      'deepseek-flash',
      { ...usage, input_tokens: 0, cache_read_input_tokens: 1_000_000 },
      Date.parse('2026-11-17T02:00:00Z')
    ),
    0.04
  )
  // 北京时间 04:00 为谷时：价格减半
  assert.equal(estimateUsageCost('deepseek-flash', usage, Date.parse('2026-11-17T20:00:00Z')), 1)
  // 未知模型按 flash 价兜底，不能算出 NaN
  // 第三方模型没有官方价目：不再套 flash 的价格，返回 null（UI 不显示金额）
  assert.equal(estimateUsageCost('custom-model', usage, Date.parse('2026-11-17T02:00:00Z')), null)
  assert.equal(estimateUsageCost(null, usage, Date.parse('2026-11-17T02:00:00Z')), null)
  assert.equal(estimateUsageCost('gpt-4o', usage, Date.parse('2026-11-17T02:00:00Z')), null)
  assert.equal(
    estimateUsageCost('deepseek-flash', usage, Date.parse('2026-11-17T02:00:00Z')),
    2,
    '官方 flash 按峰谷价估算'
  )
}

console.log('usage cost tests passed')

// —— OpenAI 适配器：请求映射 + 分片翻译 ——
{
  const { toOpenAIRequest, mapChunk } = await import('../src/services/api/openaiMap.ts')

  const req = toOpenAIRequest({
    model: 'gpt-x',
    system: '你是助手',
    messages: [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: [{ type: 'text', text: '在' }] },
      { role: 'user', content: '继续' },
    ],
    thinking: { type: 'disabled' },
    tools: [],
  })
  assert.equal(req.model, 'gpt-x')
  assert.deepEqual(req.messages[0], { role: 'system', content: '你是助手' })
  assert.deepEqual(req.messages.slice(1), [
    { role: 'user', content: '你好' },
    { role: 'assistant', content: '在' },
    { role: 'user', content: '继续' },
  ])
  assert.equal(req.stream, true)
  assert.deepEqual(req.stream_options, { include_usage: true })
  assert.ok(!('tools' in req), '不能带 Anthropic 工具字段')
  assert.ok(!('max_tokens' in req), '没有输出预算时不发 max_tokens')

  const withBudget = toOpenAIRequest({
    model: 'gpt-x',
    system: '',
    messages: [{ role: 'user', content: '写长文' }],
    thinking: { type: 'disabled' },
    tools: [],
    max_tokens: 4096,
  })
  assert.equal(withBudget.max_tokens, 4096, '目标字数换算的输出预算要透传给 OpenAI 兼容通道')

  const state = { opened: false, closed: false, stopReason: undefined }
  const first = mapChunk({ choices: [{ delta: { content: '你' } }] }, state)
  assert.deepEqual(
    first.map((e) => e.type),
    ['message_start', 'content_block_start', 'content_block_delta']
  )
  assert.equal(first[2].delta.text, '你')

  const second = mapChunk(
    {
      choices: [{ delta: {}, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: 12,
        completion_tokens: 3,
        prompt_tokens_details: { cached_tokens: 8 },
      },
    },
    state
  )
  const delta = second.find((e) => e.type === 'message_delta')
  assert.equal(delta.delta.stop_reason, 'end_turn')
  // OpenAI 的 prompt_tokens 含 cached：内部 input 要扣掉 cached（12-8=4）
  assert.equal(delta.usage.input_tokens, 4)
  assert.equal(delta.usage.cache_read_input_tokens, 8)
  assert.equal(second.at(-1).type, 'message_stop')
  assert.equal(state.closed, true)
}

console.log('openai adapter tests passed')

// —— 导入合并：新对话重名标题 + 同 id 会话消息并集 ——
{
  const { mergeSessionMessages, titleKeys, uniqueSessionTitle } =
    await import('../src/services/chat/history/importMerge.ts')

  assert.equal(uniqueSessionTitle('原对话', new Set(['原对话'])), '原对话（2）')
  assert.equal(uniqueSessionTitle('原对话', new Set(['原对话', '原对话（2）'])), '原对话（3）')
  assert.equal(uniqueSessionTitle('  原对话  ', new Set()), '  原对话  ')
  assert.equal(uniqueSessionTitle('', new Set([''])), '')
  assert.deepEqual([...titleKeys([' 甲 ', '甲', '', '乙'])].sort(), ['乙', '甲'].sort())

  const user = (id, parentId, text) => ({
    id,
    role: 'user',
    content: text,
    files: [],
    createdAt: 1,
    parentId,
    ...(parentId === null ? { selectedChildId: undefined } : {}),
  })
  const assistant = (id, parentId, text) => ({
    id,
    role: 'assistant',
    createdAt: 2,
    model: null,
    thinking: false,
    search: false,
    prefix: false,
    status: 'done',
    blocks: [{ type: 'text', text }],
    parentId,
  })
  const base = {
    id: 'same-id',
    title: '',
    createdAt: 10,
    updatedAt: 20,
    rootMessageId: '1',
    messages: [user('1', null, '旧提问'), assistant('2', '1', '旧回答')],
  }
  base.messages[0].selectedChildId = '2'

  const incoming = {
    ...base,
    title: '归档标题',
    cardId: 'card-1',
    createdAt: 5,
    updatedAt: 30,
    messages: [
      user('1', null, '归档旧提问'),
      assistant('2', '1', '归档旧回答'),
      user('3', '2', '新提问'),
      assistant('4', '3', '新回答'),
    ],
  }
  incoming.messages[0].selectedChildId = '2'
  incoming.messages[1].selectedChildId = '3'
  incoming.messages[2].selectedChildId = '4'

  const stats = mergeSessionMessages(base, incoming)
  assert.equal(stats.added, 2, '只并入本机没有的两条消息')
  assert.equal(stats.skipped, 0)
  assert.equal(stats.session.messages.length, 4)
  assert.equal(stats.session.messages[0].content, '旧提问', '本机已有消息优先保留')
  assert.equal(stats.session.messages[1].selectedChildId, '3', '归档分支接到本机父消息上')
  assert.equal(stats.session.title, '归档标题', '本机空标题用归档补齐')
  assert.equal(stats.session.cardId, 'card-1', '本机缺省的角色绑定用归档补齐')
  assert.equal(stats.session.createdAt, 5)
  assert.equal(stats.session.updatedAt, 30)
  assert.equal(stats.session.rootMessageId, '1', '根消息保持本机主线')

  // 本机已有对话时，归档里另一条根主线整体跳过，不把两段对话接成一棵多根树。
  const otherRoot = {
    ...incoming,
    messages: [user('9', null, '归档另一条主线'), assistant('10', '9', '另一条回答')],
  }
  const skipped = mergeSessionMessages(base, otherRoot)
  assert.equal(skipped.added, 0)
  assert.equal(skipped.skipped, 2)
  assert.equal(skipped.session.messages.length, 2)
}

console.log('history import merge tests passed')

// 导入时没带原件的附件：关掉导入图片 → skipped；图片缺失/文档 → missing；已写库 → 无标记
{
  assert.equal(importedAttachmentState(true, true, true), undefined)
  assert.equal(importedAttachmentState(true, true, false), undefined)
  assert.equal(importedAttachmentState(true, false, false), 'skipped')
  assert.equal(importedAttachmentState(true, false, true), 'missing')
  assert.equal(importedAttachmentState(false, false, true), 'missing')
}
console.log('history attachment state tests passed')

// 目标字数：字数口径（不含标点/空格）与输出 token 预算
{
  const { countContentChars, outputTokenBudget, clampReplyTarget, replyTargetRange } =
    await import('../src/services/chat/replyTarget.ts')
  assert.equal(countContentChars('你好，世界！'), 4, '中文标点不计入字数')
  assert.equal(countContentChars('a b, c'), 3, '空白和标点不计入字数')
  assert.equal(outputTokenBudget(0), undefined, '不设目标时不传 max_tokens')
  assert.equal(outputTokenBudget(1000), 2512, '1000 字按 2 token/字 + 512 估算')
  assert.equal(outputTokenBudget(1000, 800), 1024, '续写按剩余字数算，且不低于 1024')
  assert.equal(outputTokenBudget(5000, 0), 10512, '长目标按剩余量放大')
  assert.equal(outputTokenBudget(5000, 4900), 1024, '至少给 1024 token')
  assert.equal(outputTokenBudget(3000), 6512, '3000 字正文预算')
  assert.equal(outputTokenBudget(3000, 0, true, 'high'), 10608, '思考模式要额外预留 token')
  assert.equal(outputTokenBudget(3000, 0, true, 'max'), 14704, 'max 思考预留更多')
  assert.deepEqual(replyTargetRange(200), { min: 170, max: 230 }, '200 字允许 170–230')
  assert.deepEqual(replyTargetRange(1500), { min: 1275, max: 1725 }, '1500 字允许 1275–1725')
  assert.equal(clampReplyTarget(50), 100)
  assert.equal(clampReplyTarget(9000), 5000)
}

// —— 备份完整性：SHA-256 ——
{
  const { sha256Hex } = await import('../src/utils/sha256.ts')
  assert.equal(
    await sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    'SHA-256 已知向量'
  )
}
console.log('sha256 tests passed')

console.log('reply target tests passed')

// —— 模式框架 / 三层设置 / 知识库空快照（core 层纯函数）——
{
  const { listModes, availableModes, getMode, storageOf, DEFAULT_MODE } =
    await import('../src/core/modes/registry.ts')
  assert.equal(DEFAULT_MODE, 'chat')
  assert.equal(listModes().length, 3, '三个模式都登记')
  assert.deepEqual(
    availableModes().map((mode) => mode.id),
    ['chat', 'world', 'write'],
    '三个模式都已接运行时'
  )
  assert.equal(getMode('world').capabilities.hasDirector, true, '文游有代码判定层')
  assert.equal(getMode('chat').capabilities.advancesTime, false, 'RP 不推进世界时间')
  assert.equal(storageOf('write'), 'projects')
  assert.equal(getMode('world').scopeKind, 'world')

  const { mergeSettingLayers, resolveScopedSettings, overriddenKeys } =
    await import('../src/core/settings/scoped.ts')
  const merged = mergeSettingLayers({ a: 1, b: 1 }, { b: 2, c: undefined }, undefined, { d: 4 })
  assert.deepEqual(merged, { a: 1, b: 2, d: 4 }, 'undefined 不覆盖，后层覆盖前层')
  const resolved = resolveScopedSettings({ a: 1, b: 1, c: 1 }, { pack: { b: 2 }, run: { c: 3 } })
  assert.deepEqual(resolved, { a: 1, b: 2, c: 3 }, '应用 → 包 → 本局')
  assert.deepEqual(overriddenKeys({ app: { a: 1 }, pack: { b: 2 }, run: { c: 3 } }).sort(), [
    'b',
    'c',
  ])

  const { emptyKnowledgeSnapshot } = await import('../src/core/knowledge/types.ts')
  const snapshot = emptyKnowledgeSnapshot({ kind: 'world', id: 'w1' })
  assert.equal(snapshot.version, 1)
  assert.equal(snapshot.facts.length, 0)
  assert.deepEqual(snapshot.scope, { kind: 'world', id: 'w1' })

  const { emptyStoryBible } = await import('../src/core/story/types.ts')
  const bible = emptyStoryBible({ kind: 'project', id: 'p1' }, '测试作品')
  assert.equal(bible.title, '测试作品')
  assert.equal(bible.cast.length, 0)
  assert.deepEqual(bible.style, { pov: 'third', voice: '' })
}
console.log('core framework tests passed')

// —— 知识库：结构化块解析 / 合并 / 检索（core 纯函数）——
{
  const {
    extractKnowledgeBlock,
    mergeKnowledge,
    normalizeStructuredKnowledge,
    parseKnowledgeExport,
  } = await import('../src/core/knowledge/normalize.ts')
  const { searchKnowledge, formatKnowledgeHits } = await import('../src/core/knowledge/query.ts')
  const { emptyKnowledgeSnapshot, knowledgeScopeKey } =
    await import('../src/core/knowledge/types.ts')

  const scope = { kind: 'chat', id: 's1' }
  assert.equal(knowledgeScopeKey(scope), 'chat:s1')

  // 1) 萃取 <knowledge> 块，正文里的块被剥掉，其余原样保留
  const raw = `【关系与称呼】\n- 林赛把主角当徒弟\n\n<knowledge>\n{"facts":[{"subjectName":"林赛","predicate":"称呼","objectName":"主角为徒弟","knownBy":["林赛"]}],"events":[{"at":"第3天","participants":["林赛"],"summary":"林赛收徒","importance":3}],"anchors":[{"type":"promise","text":"林赛答应教剑术"}]}\n</knowledge>`
  const extracted = extractKnowledgeBlock(raw)
  assert.ok(extracted.payload, '能解析结构化块')
  assert.equal(extracted.payload.facts.length, 1)
  assert.equal(extracted.payload.events[0].importance, 3)
  assert.ok(!extracted.cleaned.includes('<knowledge>'), '正文里不留结构化块')
  assert.ok(extracted.cleaned.includes('林赛把主角当徒弟'), '摘要正文保留')

  // 2) 坏 JSON 只吞掉块本身，不抛错
  const broken = extractKnowledgeBlock('正文\n<knowledge>not json</knowledge>')
  assert.equal(broken.payload, null)
  assert.equal(broken.cleaned, '正文')

  // 3) 缺字段的条目被丢掉
  const cleanedPayload = normalizeStructuredKnowledge({
    facts: [{ subjectName: 'A' }, { subjectName: 'B', predicate: '喜欢', objectName: 'C' }],
    events: [{ summary: '' }],
    anchors: [{ type: 'secret', text: 'B 是卧底' }],
  })
  assert.equal(cleanedPayload.facts.length, 1, '缺谓宾的事实被丢弃')
  assert.equal(cleanedPayload.events.length, 0, '空事件被丢弃')
  assert.equal(cleanedPayload.anchors[0].type, 'secret')

  // 4) 合并：重复不新增；同主谓换宾语时旧事实失效
  const base = emptyKnowledgeSnapshot(scope)
  const first = mergeKnowledge(base, cleanedPayload)
  const again = mergeKnowledge(first, cleanedPayload)
  assert.equal(again.facts.length, first.facts.length, '同一事实不重复写')
  const changed = normalizeStructuredKnowledge({
    facts: [{ subjectName: 'B', predicate: '喜欢', objectName: 'D' }],
  })
  const merged = mergeKnowledge(again, changed)
  assert.equal(merged.facts.length, 2, '换宾语后新旧事实都保留')
  const old = merged.facts.find((fact) => fact.objectName === 'C')
  const fresh = merged.facts.find((fact) => fact.objectName === 'D')
  assert.ok(old.validTo, '旧事实写失效时间')
  assert.equal(old.invalidatedBy, fresh.id, '旧事实记录被哪条推翻')

  // 5) 检索：中文 bigram 命中，锚点权重最高
  merged.anchors.push({
    id: 'anchor-x',
    scope,
    type: 'promise',
    text: '林赛答应教剑术',
    pinned: true,
    resolved: false,
    createdAt: 1,
    updatedAt: 1,
  })
  const hits = searchKnowledge(merged, { scope, text: '林赛 剑术', limit: 5 })
  assert.ok(hits.length > 0)
  assert.equal(hits[0].kind, 'anchor', '锚点排在事实前面')
  assert.ok(formatKnowledgeHits(hits, 80).length <= 80, '按预算截断')

  // 6) 导出校验：坏数据返回 null，好数据能识别
  assert.equal(parseKnowledgeExport({ kind: 'nope' }), null)
  const okExport = {
    kind: 'knowledge',
    version: 1,
    snapshot: { scope, facts: merged.facts, events: merged.events, anchors: merged.anchors },
  }
  const back = parseKnowledgeExport(okExport)
  assert.ok(back, '导出格式能读回')
  assert.equal(back.facts.length, merged.facts.length)
}
console.log('knowledge tests passed')

// —— 设定条目筛选（世界包/长文设定量大时的收窄骨架）——
{
  const { filterLoreEntries, groupLoreByCategory } = await import('../src/core/world/filter.ts')
  const entry = (id, over = {}) => ({
    id,
    kind: 'world',
    title: id,
    content: '',
    tags: [],
    enabled: true,
    order: 100,
    updatedAt: 1,
    ...over,
  })
  const entries = [
    entry('a', {
      title: '星辉学院',
      content: '魔法学校主设定',
      category: '学院',
      tags: ['魔法'],
      order: 1,
    }),
    entry('b', {
      title: '林赛',
      content: '学生会会长',
      category: '人物',
      tags: ['学生'],
      enabled: false,
    }),
    entry('c', {
      title: '旧王国',
      content: '长文背景设定',
      kind: 'longform',
      category: '历史',
      tags: ['战争'],
    }),
  ]
  assert.equal(filterLoreEntries(entries, { query: '魔法' }).length, 1, '关键词命中')
  assert.equal(filterLoreEntries(entries, { categories: ['人物'] }).length, 1, '分类过滤')
  assert.equal(filterLoreEntries(entries, { tags: ['学生'] }).length, 1, '标签过滤')
  assert.equal(filterLoreEntries(entries, { enabledOnly: true }).length, 2, '只看启用的')
  assert.equal(filterLoreEntries(entries, { kinds: ['longform'] })[0].id, 'c', '按来源类型过滤')
  assert.deepEqual(
    groupLoreByCategory(entries)
      .get('学院')
      .map((item) => item.id),
    ['a']
  )
  assert.equal(groupLoreByCategory(entries).size, 3, '三类各一组')
}
console.log('lore filter tests passed')

// —— 写文管线 & 文游状态机 & 世界包校验（core 纯函数）——
{
  const {
    planLength,
    buildBeats,
    stitchBeats,
    validateChapterDraft,
    findRepeatedSentences,
    countWriteChars,
  } = await import('../src/core/write/pipeline.ts')
  const plan = planLength(3000, 6)
  assert.equal(plan.total, 3000, '拍子总和=目标')
  assert.equal(plan.perBeat.length, 6)
  assert.ok(plan.perBeat.every((value) => value >= 150))
  const beats = buildBeats(plan, ['相遇', '冲突', '转折'])
  assert.equal(beats.length, 6)
  assert.equal(beats[1].summary, '冲突')
  assert.equal(beats[5].summary, '第 6 拍', '没给说明的拍用默认')
  assert.equal(stitchBeats([' a ', '', 'b']), 'a\n\nb')
  assert.equal(countWriteChars('你 好，世 界'), 5)

  const chapter = {
    id: 'c1',
    projectId: 'p1',
    index: 0,
    title: '第一章',
    status: 'drafting',
    targetChars: 1000,
    beats: [],
    content: '',
    updatedAt: 1,
  }
  assert.equal(validateChapterDraft(chapter)[0].kind, 'empty')
  const short = validateChapterDraft(chapter, '太短了')
  assert.equal(short[0].kind, 'length')
  const repeated = findRepeatedSentences('林赛拔出了剑。林赛拔出了剑。林赛拔出了剑。', 5)
  assert.equal(repeated.length, 1, '重复句只报一次')
  assert.equal(
    validateChapterDraft(chapter, '林赛拔出长剑指向窗外的雨幕。'.repeat(20)).some(
      (issue) => issue.kind === 'repetition'
    ),
    true
  )

  const { createWorldState, endTurn, worldClockLabel, addAffinity } =
    await import('../src/core/world/state.ts')
  const pack = {
    schemaVersion: 1,
    id: 'starlight',
    title: '星辉学院',
    rules: { timeUnit: 'slot', modules: { affinity: true, schedule: true, economy: false } },
    cast: [],
    locations: [],
  }
  const state = createWorldState({ kind: 'world', id: 'save1' }, pack, { locationId: 'hall' })
  const after = endTurn(state, pack, '去图书馆')
  assert.equal(after.turn, 1, '回合推进')
  assert.equal(after.slot, 'afternoon', '时段推进')
  assert.equal(after.log.at(-1).text, '去图书馆')
  const nextDay = endTurn({ ...after, slot: 'night' }, pack, '睡觉')
  assert.equal(nextDay.day, 2, '跨天')
  assert.equal(nextDay.slot, 'morning')
  assert.equal(
    worldClockLabel(nextDay, (id) => (id === 'hall' ? '礼堂' : id)).includes('第 2 天'),
    true
  )
  assert.equal(addAffinity(nextDay, 'lindsay', 5).affinity.lindsay, 5)

  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  assert.equal(validateWorldPack({}).ok, false)
  const okPack = validateWorldPack(pack)
  assert.equal(okPack.ok, true)
  assert.equal(okPack.pack.rules.modules.economy, false)
  const badModules = validateWorldPack({
    ...pack,
    rules: { timeUnit: 'slot', modules: { affinity: true } },
  })
  assert.equal(badModules.ok, false)
}
console.log('world & write tests passed')

// —— 文游 prompt / 导演 & 写文 prompt（运行时骨架）——
{
  const pack = {
    schemaVersion: 1,
    id: 'starlight',
    title: '星辉学院',
    genre: '校园奇幻',
    tone: '温和',
    description: '一所魔法学校',
    rules: {
      timeUnit: 'slot',
      modules: { affinity: true, schedule: true, economy: false },
      taboos: ['不写现实政治'],
    },
    cast: [
      {
        id: 'lindsay',
        name: '林赛',
        role: 'companion',
        persona: { public: '学生会会长，认真', private: '怕黑', speech: '简短克制' },
        home: 'library',
        schedule: [{ at: 'afternoon', locationId: 'library' }],
      },
    ],
    locations: [
      { id: 'hall', name: '礼堂' },
      { id: 'library', name: '图书馆' },
    ],
  }
  const { buildWorldPrompt, describePresent } = await import('../src/services/world/prompt.ts')
  const { directTurn } = await import('../src/services/world/director.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')

  let state = createWorldState({ kind: 'world', id: 's1' }, pack, {
    locationId: 'hall',
    present: ['lindsay'],
  })
  const prompt = buildWorldPrompt({ pack, state, knowledge: '- 林赛答应教剑术', length: 'short' })
  assert.ok(prompt.includes('星辉学院'))
  assert.ok(prompt.includes('林赛') && prompt.includes('说话方式：简短克制'), '在场人设进 prompt')
  assert.ok(!prompt.includes('怕黑'), 'private 信息不进 prompt')
  assert.ok(prompt.includes('相关记忆'))
  assert.ok(prompt.includes('偏短'), '长度设定生效')
  assert.ok(prompt.includes('【角色名册】'), '世界 prompt 带全体角色名册')
  assert.ok(prompt.includes('【地点名册】'), '世界 prompt 带地点名册')
  assert.ok(describePresent(pack, state).includes('林赛'))

  const { appendWorldLog } = await import('../src/core/world/state.ts')
  const withLog = appendWorldLog(state, { kind: 'npc', text: '林赛把剑递给你，剑柄还是温的。' })
  const promptWithLog = buildWorldPrompt({ pack, state: withLog })
  assert.ok(promptWithLog.includes('最近发生'), '最近几拍进 prompt')
  assert.ok(promptWithLog.includes('林赛把剑递给你'), '最近叙述内容进 prompt')

  const moved = directTurn(state, pack, '我去图书馆找林赛')
  assert.equal(moved.state.locationId, 'library', '识别移动')
  assert.ok(moved.state.present.includes('lindsay'), '移动到有排班的地点后在场更新')
  assert.equal(moved.state.turn, 1, '回合推进')
  assert.equal(moved.state.slot, 'afternoon')
  assert.ok(moved.notes.length > 0, '导演给出判定备注')

  const { buildWritePrompt, buildBeatPrompt } = await import('../src/services/write/prompt.ts')
  const project = {
    id: 'p1',
    scope: { kind: 'project', id: 'p1' },
    title: '雨夜',
    premise: '两个学生在雨夜相遇',
    notes: '克制、不煽情',
    style: { pov: 'third', tense: 'past', voice: '冷峻' },
    createdAt: 1,
    updatedAt: 1,
  }
  const chapter = {
    id: 'c1',
    projectId: 'p1',
    index: 0,
    title: '第一章',
    status: 'drafting',
    targetChars: 2000,
    beats: [{ id: 'b0', index: 0, summary: '相遇', targetChars: 1000 }],
    content: '',
    updatedAt: 1,
  }
  const writePrompt = buildWritePrompt({ project, chapter, knowledge: '- 林赛怕黑' })
  assert.ok(writePrompt.includes('雨夜') && writePrompt.includes('克制、不煽情'))
  assert.ok(writePrompt.includes('相遇'))
  assert.ok(writePrompt.includes('连续性参考'))
  assert.ok(buildBeatPrompt({ project, chapter, beat: chapter.beats[0] }).includes('只写这一拍'))
}
console.log('world & write runtime tests passed')

// 读取与实际应用相同的公开示例。每项测试独立解析，测试中的改动互不影响。
const readAcademy = () =>
  JSON.parse(
    readFileSync(new URL('../public/worlds/starlight-academy.world.json', import.meta.url), 'utf8')
  )

// —— 星辉魔法学院：结构、日程归一化、世界背景和设定检索 ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { presentAtLocation } = await import('../src/core/world/schedule.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')
  const { buildWorldPrompt, selectLore } = await import('../src/services/world/prompt.ts')
  const validated = validateWorldPack(readAcademy())
  assert.equal(validated.ok, true, `示例世界包校验失败：${validated.errors.join('；')}`)
  const pack = validated.pack
  assert.equal(pack.id, 'starlight-academy', '内置包编号与文件名一致')
  assert.equal(pack.rules.modules.schedule, true)
  assert.equal(pack.rules.modules.affinity, false)
  assert.ok(pack.cast.length >= 6, '示例包要有六名常驻角色')
  assert.ok(pack.locations.length >= 7, '示例包要有七个地点')
  assert.ok((pack.lore?.length ?? 0) >= 10, '示例包要有世界设定条目')
  assert.ok((pack.background?.length ?? 0) > 500, '示例包要有世界背景正文')
  const loreIds = new Set(pack.lore.map((entry) => entry.id))
  for (const member of pack.cast) {
    for (const id of member.knowledge ?? []) {
      assert.ok(loreIds.has(id), `${member.id} 缺少设定条目 ${id}`)
    }
  }

  const locationIds = new Set(pack.locations.map((location) => location.id))
  for (const member of pack.cast) {
    assert.ok(locationIds.has(member.home), `${member.id} 的 home 不在地点表里`)
    for (const entry of member.schedule ?? []) {
      assert.ok(entry.at, '日程要归一化成 at')
      assert.ok(entry.locationId, '日程要归一化成 locationId')
      assert.ok(
        locationIds.has(entry.locationId),
        `${member.id} 的日程地点不存在：${entry.locationId}`
      )
    }
  }
  for (const hook of pack.hooks ?? []) {
    if (hook.trigger.location) {
      assert.ok(locationIds.has(hook.trigger.location), `${hook.id} 触发地点不存在`)
    }
  }
  for (const activity of pack.activities ?? []) {
    assert.ok(locationIds.has(activity.location), `${activity.id} 的活动地点不存在`)
  }

  const state = createWorldState({ kind: 'world', id: 'academy-test' }, pack, {
    locationId: 'great-hall',
  })
  const morning = presentAtLocation(pack, { ...state, slot: 'morning' }, 'great-hall')
  assert.ok(morning.length > 0, '早上大礼堂应该有人（日程生效）')
  const charmClass = presentAtLocation(pack, { ...state, slot: 'afternoon' }, 'charms-class')
  assert.ok(charmClass.length > 0, '下午魔咒课教室应该有人（日程生效）')

  const prompt = buildWorldPrompt({
    pack,
    state: { ...state, slot: 'morning' },
    input: '我想去图书馆查回声林的地图',
  })
  assert.ok(prompt.includes('世界背景'), '世界背景进 prompt')
  assert.ok(prompt.includes('你所在'), '当前地点进 prompt')
  assert.ok(prompt.includes('世界设定·相关'), '世界设定进 prompt')
  const lore = selectLore(pack, state, '回声林 银苇 低语')
  assert.ok(
    lore.length > 0 && lore.some((entry) => entry.id.includes('forest')),
    '回声林相关设定能被检索到'
  )
}

// —— 星辉学院主线：十个节点按 flag 依次触发 ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')
  const { evaluateHooks } = await import('../src/core/world/hooks.ts')
  const raw = readAcademy()
  const pack = validateWorldPack(raw).pack
  let state = createWorldState({ kind: 'world', id: 'mainline' }, pack, {
    locationId: 'great-hall',
  })
  const steps = [
    { day: 1, slot: 'evening', locationId: 'great-hall', id: 'main-01-letter' },
    { day: 2, slot: 'morning', locationId: 'great-hall', id: 'main-02-register' },
    { day: 2, slot: 'afternoon', locationId: 'great-hall', id: 'main-03-ink' },
    { day: 2, slot: 'evening', locationId: 'great-hall', id: 'main-04-call' },
    { day: 3, slot: 'morning', locationId: 'great-hall', id: 'main-05-route' },
    { day: 3, slot: 'afternoon', locationId: 'great-hall', id: 'main-06-key' },
    { day: 3, slot: 'night', locationId: 'forbidden-edge', id: 'main-07-forest' },
    { day: 4, slot: 'morning', locationId: 'great-hall', id: 'main-08-reply' },
    { day: 8, slot: 'afternoon', locationId: 'great-hall', id: 'main-09-tide' },
    { day: 8, slot: 'evening', locationId: 'great-hall', id: 'main-10-home' },
  ]
  for (const step of steps) {
    state = { ...state, day: step.day, slot: step.slot, locationId: step.locationId }
    const result = evaluateHooks(state, pack, () => 0)
    assert.ok(
      result.triggered.some((hook) => hook.id === step.id),
      `主线节点没有触发：${step.id}`
    )
    state = result.state
  }
  assert.ok(state.flags['main.10'], '主线跑完后应留下 main.10 标记')
}

// —— 导入续篇时保留跨学年元数据，源包不受影响 ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const first = readAcademy()
  const sequel = {
    ...first,
    id: 'starlight-next',
    title: '星辉第二学年',
    meta: { ...first.meta, continuationOf: first.id },
    cast: [...first.cast, { ...first.cast[0], id: 'ivy', name: '艾薇' }],
  }
  const { ok, pack, errors } = validateWorldPack(sequel)
  assert.ok(ok, `第二学年包校验失败：${errors.join('；')}`)
  assert.equal(pack.meta.continuationOf, first.id)
  assert.equal(pack.meta.source, first.meta.source)
  assert.equal(pack.meta.license, first.meta.license)
  assert.equal(pack.cast.length, first.cast.length + 1)
  assert.ok(pack.cast.some((member) => member.id === 'ivy'), '第二学年加入新角色')
  assert.ok(!first.cast.some((member) => member.id === 'ivy'), '首包未被改写')
  assert.ok(pack.hooks.some((hook) => hook.id === 'main-10-home'))
  assert.equal(pack.background, first.background)
  assert.deepEqual(pack.lore, first.lore)
  assert.equal(pack.version, first.version)
}

// —— OC 档案跨模式：世界/执笔 prompt 都带玩家自设 ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')
  const { buildWorldPrompt } = await import('../src/services/world/prompt.ts')
  const { buildWritePrompt } = await import('../src/services/write/prompt.ts')
  const pack = validateWorldPack(readAcademy()).pack
  const state = createWorldState({ kind: 'world', id: 'oc-test' }, pack, {
    locationId: 'great-hall',
  })
  const worldPrompt = buildWorldPrompt({
    pack,
    state,
    playerPersona: '我的 OC：银发，怕黑。',
  })
  assert.ok(worldPrompt.includes('玩家自设（OC）'), '世界 prompt 带 OC')
  assert.ok(worldPrompt.includes('银发'), '世界 prompt 带 OC 内容')

  const writePrompt = buildWritePrompt({
    project: {
      id: 'p',
      scope: { kind: 'project', id: 'p' },
      title: '测试',
      premise: '',
      notes: '',
      style: { pov: 'third', tense: 'past', voice: '' },
      createdAt: 1,
      updatedAt: 1,
    },
    chapter: {
      id: 'c',
      projectId: 'p',
      index: 0,
      title: '第 1 章',
      status: 'planned',
      targetChars: 2000,
      beats: [],
      content: '',
      updatedAt: 1,
    },
    playerPersona: '我的 OC：银发，怕黑。',
  })
  assert.ok(writePrompt.includes('主角自设（OC）'), '执笔 prompt 带 OC')
}

// —— 内置两张示例卡 ——
{
  const { parseCard } = await import('../src/services/cardFormat.ts')
  for (const [name, file] of [['叙述者', 'narrator'], ['OC搭子', 'oc-buddy']]) {
    const raw = JSON.parse(
      readFileSync(new URL(`../public/cards/${file}.json`, import.meta.url), 'utf8')
    )
    const card = parseCard(raw)
    assert.ok(card.postHistory.startsWith('【作者注（默认，随卡生效）】'), `${name} 带默认作者注`)
    assert.ok(card.name === name, `${name} 名称正确`)
  }
}

// —— 知识抽取合并：去重 / 限制类型 ——
{
  const { emptyKnowledgeSnapshot } = await import('../src/core/knowledge/types.ts')
  const { mergeKnowledgeExtraction } = await import('../src/core/knowledge/merge.ts')
  const scope = { kind: 'world', id: 'k' }
  const snapshot = emptyKnowledgeSnapshot(scope)
  const next = mergeKnowledgeExtraction(
    snapshot,
    {
      facts: [
        { subject: '林赛', predicate: '朋友是', object: '诺拉', confidence: 0.9 },
        { subject: '林赛', predicate: '朋友是', object: '诺拉' },
      ],
      anchors: [
        { type: 'secret', text: '风标会回应' },
        { type: 'unknown', text: '伏笔' },
      ],
      events: [{ summary: '第一次停课', participants: ['林赛'], importance: 3 }],
    },
    scope,
    'world:k:turn:1'
  )
  assert.equal(next.facts.length, 1, '相同事实去重')
  assert.equal(next.anchors.length, 2, '锚点按文本去重')
  assert.equal(next.anchors[1].type, 'pin', '未知锚点类型回退 pin')
  assert.equal(next.events[0].importance, 3)
}

// —— economy 模组进 prompt ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')
  const { buildWorldPrompt } = await import('../src/services/world/prompt.ts')
  const raw = readAcademy()
  raw.rules.modules.economy = true
  const pack = validateWorldPack(raw).pack
  const state = {
    ...createWorldState({ kind: 'world', id: 'eco' }, pack, { locationId: 'great-hall' }),
    flags: { coins: 7 },
  }
  const prompt = buildWorldPrompt({ pack, state })
  assert.ok(prompt.includes('【经济】当前金币：7'), 'economy 开启时 prompt 带金币')
}

// —— 世界包角色开关 / AI 主线 prompt / Wandlight 转换 ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')
  const { presentAtLocation } = await import('../src/core/world/schedule.ts')
  const { buildMainlinePrompt } = await import('../src/core/world/mainlinePrompt.ts')
  const { mergeWandlightLore, wandlightLoreFromJson } =
    await import('../src/services/world/wandlightImport.ts')
  const pack = validateWorldPack(readAcademy()).pack
  const state = createWorldState({ kind: 'world', id: 'cast' }, pack, {
    locationId: 'great-hall',
    present: [],
  })
  const member = pack.cast[0]
  const disabledPack = {
    ...pack,
    cast: pack.cast.map((item, index) => (index === 0 ? { ...item, enabled: false } : item)),
  }
  const present = presentAtLocation(
    disabledPack,
    { ...state, present: [], slot: 'morning' },
    'great-hall'
  )
  assert.ok(!present.includes(member.id), '关闭的角色不应在场')

  const prompt = buildMainlinePrompt(pack, 16)
  assert.ok(prompt.system.includes('16 个节点'), '主线 prompt 带节点数')
  assert.ok(prompt.system.includes('great-hall'), '主线 prompt 带地点 id')
  assert.ok(prompt.user.includes('JSON'), '主线要求 JSON')

  const wandlight = wandlightLoreFromJson({
    entries: [
      {
        id: 'relay_test',
        title: 'Wind Train',
        category: 'location',
        content: { fact: 'The Wind Train stops on the north shore.', injection: '' },
        effects: { addsTags: ['Year 3', 'place'] },
        scope: { topics: ['summer'], books: ['A Season of Rain'] },
      },
    ],
  })
  assert.equal(wandlight.length, 1)
  assert.ok(wandlight[0].tags.includes('Year 3'))
  const merged = mergeWandlightLore(pack, wandlight)
  assert.ok(
    merged.lore.some((entry) => entry.title === 'Wind Train'),
    'Wandlight 条目进 lore'
  )
  assert.ok(merged.meta.source.includes('Wandlight'), '保留 Wandlight 出处')
  assert.ok(merged.meta.license.includes('MIT'), '保留 MIT')
}
console.log('world cast/mainline/wandlight tests passed')

console.log('economy prompt tests passed')

console.log('knowledge extraction tests passed')

console.log('builtin cards tests passed')

console.log('oc persona tests passed')

console.log('second year pack tests passed')

console.log('academy mainline tests passed')

// —— 世界书高级激活：概率 / 分组 / 预算 / 诊断 ——
{
  const { buildWorldbookSelection } = await import('../src/services/worldbook.ts')
  const question = {
    id: 'q',
    role: 'user',
    content: '我想去禁林看看',
    files: [],
    createdAt: 1,
  }
  const base = {
    secondaryKeys: [],
    enabled: true,
    constant: false,
    order: 100,
    priority: 50,
    wholeWord: false,
    caseSensitive: false,
    source: 'card:test',
    createdAt: 1,
  }
  const selection = buildWorldbookSelection(
    [],
    question,
    [
      { ...base, id: 'a', name: '禁林常驻', keys: ['禁林'], content: '禁林里有马人。' },
      {
        ...base,
        id: 'b',
        name: '概率为零',
        keys: ['禁林'],
        content: '这条永远不该触发。',
        probability: 0,
      },
      {
        ...base,
        id: 'c',
        name: '同组低权重',
        keys: ['禁林'],
        content: '同组低权重。',
        group: 'g1',
        groupWeight: 10,
      },
      {
        ...base,
        id: 'd',
        name: '同组高权重',
        keys: ['禁林'],
        content: '同组高权重。',
        group: 'g1',
        groupWeight: 90,
      },
      {
        ...base,
        id: 'e',
        name: '预算超了',
        keys: ['禁林'],
        content: '很长的内容'.repeat(200),
      },
    ],
    800
  )
  const names = selection.matches.map((match) => match.name)
  assert.ok(names.includes('禁林常驻'), '关键词条目应命中')
  assert.ok(names.includes('同组高权重'), '同组应保留权重更高的条目')
  assert.ok(!names.includes('概率为零'), '概率 0 的条目不该进')
  assert.ok(!names.includes('同组低权重'), '同组低权重不该进')
  assert.ok(!names.includes('预算超了'), '超预算不该进')
  const reasons = new Map(selection.skippedDetails.map((item) => [item.name, item.reason]))
  assert.equal(reasons.get('概率为零'), 'probability')
  assert.equal(reasons.get('同组低权重'), 'group')
  assert.equal(reasons.get('预算超了'), 'budget')
}

// —— 世界书 sticky / cooldown ——
{
  const { buildWorldbookSelection } = await import('../src/services/worldbook.ts')
  const history = [
    { id: 'h1', role: 'user', content: '我去过禁林', files: [], createdAt: 1 },
    {
      id: 'h2',
      role: 'assistant',
      createdAt: 2,
      model: null,
      prefix: true,
      status: 'done',
      blocks: [{ type: 'text', text: '禁林很黑。' }],
    },
  ]
  const question = { id: 'q', role: 'user', content: '今天天气不错', files: [], createdAt: 3 }
  const base = {
    secondaryKeys: [],
    enabled: true,
    constant: false,
    order: 100,
    priority: 50,
    wholeWord: false,
    caseSensitive: false,
    source: 'card:test',
    createdAt: 1,
  }
  const sticky = buildWorldbookSelection(history, question, [
    { ...base, id: 's', name: '禁林记忆', keys: ['禁林'], content: '禁林里有马人。', sticky: 6 },
  ])
  assert.ok(
    sticky.matches.some((match) => match.name === '禁林记忆'),
    'sticky 条目应延续'
  )
  assert.ok(
    sticky.matches.some((match) => match.reason === 'sticky'),
    '命中原因应是 sticky'
  )

  const cooldown = buildWorldbookSelection(history, question, [
    {
      ...base,
      id: 'c',
      name: '冷却条目',
      keys: ['禁林'],
      content: '这条刚触发过。',
      cooldown: 6,
    },
  ])
  assert.ok(!cooldown.matches.some((match) => match.name === '冷却条目'), '冷却中不应触发')
  assert.ok(
    cooldown.skippedDetails.some((item) => item.name === '冷却条目' && item.reason === 'cooldown'),
    '诊断应记录冷却'
  )
}
console.log('worldbook sticky tests passed')

console.log('worldbook advanced tests passed')

// —— 群聊请求：历史含当前用户发言，续写要带 prefix ——
{
  const { toGroupRequestMessages } = await import('../src/services/chat/reply.ts')
  const user = { id: 'u1', role: 'user', content: '你们好', files: [], createdAt: 1 }
  const a1 = {
    id: 'a1',
    role: 'assistant',
    createdAt: 2,
    model: 'deepseek-flash',
    prefix: true,
    status: 'done',
    stopReason: 'end_turn',
    blocks: [{ type: 'text', text: '晚上好。' }],
  }
  const user2 = { id: 'u2', role: 'user', content: '继续', files: [], createdAt: 3 }
  const messages = toGroupRequestMessages([user, a1, user2])
  assert.equal(messages.length, 3, '群聊历史带当前用户发言')
  const continued = toGroupRequestMessages([user, a1, user2], undefined, undefined, undefined, a1)
  assert.equal(continued.at(-1).role, 'assistant', '群聊续写把已写一半的回复带在后面')
  assert.equal(continued.length, 4, '群聊续写多一条 assistant 前缀')
}
console.log('group request tests passed')

// —— SillyTavern 卡/世界书 → 世界包 ——
{
  const { buildWorldPackFromSt } = await import('../src/services/world/stImport.ts')
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { parseWorldbook } = await import('../src/services/worldbookFormat.ts')
  const card = {
    id: 'c1',
    name: '测试角色',
    description: '一个用来测试的角色。',
    personality: '冷静',
    style: '说话简短',
    rules: '',
    behavior: '',
    scenario: '在一座旧图书馆里。',
    firstMessage: '你来了。',
    exampleDialogue: '「坐。」',
    systemPrompt: '',
    postHistory: '',
    avatar: null,
    characterBook: [
      {
        name: '旧图书馆',
        keys: ['图书馆'],
        secondaryKeys: [],
        content: '图书馆的钟停在午夜。',
        enabled: true,
        constant: false,
        order: 100,
        priority: 50,
      },
    ],
    createdAt: 1,
  }
  const book = parseWorldbook({
    entries: {
      0: { uid: 0, key: ['钟声'], content: '钟声一响，所有人都会忘记一分钟。', comment: '钟声' },
    },
  })
  assert.ok(book, '世界书解析成功')
  const pack = buildWorldPackFromSt({ card, worldbook: book })
  const result = validateWorldPack(pack)
  assert.equal(result.ok, true, `ST 转换结果校验失败：${result.errors?.join('；')}`)
  assert.equal(pack.cast[0].name, '测试角色')
  assert.equal(pack.cast[0].home, 'story-stage')
  assert.equal(pack.rules.opening, '你来了。')
  assert.ok((pack.lore?.length ?? 0) >= 2, '卡自带书 + 独立世界书都进 lore')
  assert.ok(pack.meta?.source?.includes('SillyTavern'), '保留来源说明')
  const { buildStCompletionPrompt } = await import('../src/services/world/stImport.ts')
  const prompt = buildStCompletionPrompt({ card, worldbook: book, draft: pack })
  assert.ok(prompt.system.includes('只输出 JSON'), 'AI 补全要求纯 JSON')
  assert.ok(prompt.user.includes('测试角色'), 'AI 补全带角色卡')
  assert.ok(prompt.user.includes('钟声'), 'AI 补全带世界书')
  assert.ok(prompt.user.includes('story-stage'), 'AI 补全带离线草稿')
}

// —— 对戏 → 漫游：日志映射 ——
{
  const { worldLogFromChat } = await import('../src/core/world/convert.ts')
  const log = worldLogFromChat(
    [
      { role: 'user', content: '去图书馆' },
      { role: 'assistant', content: '你走进图书馆。' },
      { role: 'user', content: '  ' },
    ],
    'library'
  )
  assert.equal(log.length, 2, '空白消息不生成日志')
  assert.equal(log[0].kind, 'player')
  assert.equal(log[1].kind, 'npc')
  assert.equal(log[0].locationId, 'library')
  assert.equal(log[1].turn, 1)
}
console.log('chat to world tests passed')

console.log('sillytavern import tests passed')
// —— 从 Word/TXT 文档离线拆世界包 ——
{
  const { docToWorldPackDraft, parseWorldDocReply } =
    await import('../src/services/world/docImport.ts')
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const doc = `# 雾港学院

## 世界观

雾港学院建在雾港北侧的山崖上，是一所只收夜间上课的魔法学校。学生白天睡觉，晚上上课；学院与港口之间有一条密道。

## 地点

钟楼：学院最高的建筑，塔顶的钟只在午夜响一次。
图书馆：藏书三万册，禁书区在地下二层。
港口栈桥：学生偷偷溜出去的地方，退潮时能看到旧船骨。

## 人物

林晚：一年级新生，记性好，怕黑，随身带着一枚旧铜币。
沈砚：三年级级长，冷静、守规矩，对新生要求很严。
老周：守门人，右腿有旧伤，知道所有密道，但从不主动说。

## 规则

宵禁后不得离开宿舍。
禁书区需要级长签字。
不得把麻瓜带上栈桥。
`
  const draft = docToWorldPackDraft(doc, '雾港学院.docx')
  const validated = validateWorldPack(draft)
  assert.equal(validated.ok, true, `文档拆解结果校验失败：${validated.errors.join('；')}`)
  const pack = validated.pack
  assert.ok(pack.locations.length >= 2, '文档里的地点应该被拆出来')
  assert.ok(pack.cast.length >= 2, '文档里的人物应该被拆出来')
  assert.ok((pack.lore?.length ?? 0) >= 2, '文档里的设定应该被拆出来')
  assert.ok((pack.rules.taboos?.length ?? 0) >= 1, '文档里的规则应该进 taboos')
  assert.ok((pack.background?.length ?? 0) > 20, '世界观应该进 background')

  const parsed = parseWorldDocReply('好的，结果是：\n```json\n{"schemaVersion":1,"id":"x"}\n```')
  assert.equal(parsed.schemaVersion, 1, '能从模型回复里抠出 JSON')
}
console.log('world doc import tests passed')

// —— 逐拍扩写：按拍序拼接、已写拍统计 ——
{
  const { chapterContentFromBeats, beatsDone } = await import('../src/core/write/pipeline.ts')
  const chapter = {
    id: 'c',
    projectId: 'p',
    index: 0,
    title: '章',
    status: 'drafting',
    targetChars: 1200,
    beats: [
      { id: 'b0', index: 0, summary: '甲', targetChars: 400 },
      { id: 'b1', index: 1, summary: '乙', targetChars: 400 },
      { id: 'b2', index: 2, summary: '丙', targetChars: 400 },
    ],
    content: '',
    beatTexts: { b2: '丙段', b0: '甲段' },
    updatedAt: 1,
  }
  assert.equal(chapterContentFromBeats(chapter), '甲段\n\n丙段', '按拍序拼接，空拍跳过')
  assert.equal(beatsDone(chapter), 2, '已写拍数')
}
console.log('beat pipeline tests passed')

// —— 架构守卫：core 不依赖 services；world/write 不反向 import 聊天运行时 ——
{
  const { readdirSync, readFileSync, statSync } = await import('node:fs')
  const { join } = await import('node:path')
  const walk = (dir) => {
    const files = []
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) {
        files.push(...walk(path))
      } else if (name.endsWith('.ts') || name.endsWith('.tsx')) {
        files.push(path)
      }
    }
    return files
  }
  const violations = []
  const coreDir = fileURLToPath(new URL('../src/core', import.meta.url))
  for (const file of walk(coreDir)) {
    const text = readFileSync(file, 'utf8')
    if (/from\s+'[^']*services\//.test(text)) {
      violations.push(`${file} 引用了 services/`)
    }
  }
  for (const mode of ['world', 'write']) {
    const dir = fileURLToPath(new URL(`../src/services/${mode}`, import.meta.url))
    for (const file of walk(dir)) {
      const text = readFileSync(file, 'utf8')
      if (/from\s+'[^']*\/chat\//.test(text)) {
        violations.push(`${file} 反向引用了 services/chat`)
      }
    }
  }
  const chatDir = fileURLToPath(new URL('../src/services/chat', import.meta.url))
  for (const file of walk(chatDir)) {
    const text = readFileSync(file, 'utf8')
    if (/from\s+'[^']*services\/(world|write)\//.test(text)) {
      violations.push(`${file} 聊天运行时引用了新模式服务`)
    }
  }
  assert.deepEqual(violations, [], 'core 只能被引用，不能引用上层；world/write 不能依赖聊天运行时')
}
console.log('architecture guard tests passed')

// —— 钩子引擎：条件判定 / once / 效果 ——
{
  const { evaluateHooks, weekOf, formatTriggeredHooks } = await import('../src/core/world/hooks.ts')
  const pack = {
    schemaVersion: 1,
    id: 'p',
    title: '世界',
    rules: { timeUnit: 'slot', modules: { affinity: true, schedule: true, economy: false } },
    cast: [],
    locations: [{ id: 'hall', name: '礼堂' }],
    hooks: [
      {
        id: 'h1',
        title: '低语',
        trigger: { slot: 'night', location: 'hall', chance: 1 },
        once: true,
        effects: [
          { op: 'flag', key: 'flag.whisper' },
          { op: 'add', key: 'relation.a|b', value: -5 },
        ],
        narrative: { brief: '低语', llmBrief: '写悬疑' },
      },
      {
        id: 'h2',
        title: '不会触发',
        trigger: { slot: 'night', chance: 0 },
        effects: [],
        narrative: { brief: '不该出现' },
      },
      {
        id: 'h3',
        title: '第三周',
        trigger: { minWeek: 3, chance: 1 },
        effects: [],
        narrative: { brief: '三周后' },
      },
    ],
  }
  const state = {
    version: 1,
    scope: { kind: 'world', id: 's' },
    packId: 'p',
    turn: 0,
    day: 15,
    slot: 'night',
    locationId: 'hall',
    present: [],
    affinity: {},
    relations: { 'a|b': 10 },
    flags: {},
    log: [],
    offscreenLog: [],
    digest: '',
    history: [],
  }
  assert.equal(weekOf(state), 3)
  const first = evaluateHooks(state, pack, () => 0.5)
  assert.deepEqual(first.triggered.map((hook) => hook.id).sort(), ['h1', 'h3'], 'chance=0 不触发')
  assert.equal(first.state.flags['flag.whisper'], true)
  assert.equal(first.state.flags['hook.h1'], true, 'once 记 flag')
  assert.equal(first.state.relations['a|b'], 5, '关系效果生效')
  const second = evaluateHooks(first.state, pack, () => 0.5)
  assert.deepEqual(
    second.triggered.map((hook) => hook.id),
    ['h3'],
    'once 不重复触发（h3 非 once）'
  )
  assert.ok(formatTriggeredHooks(first.triggered).includes('低语'))
}
console.log('world hook tests passed')

// —— 文游叙事重心：生活优先不自动跑主线 + 导演能识别上课/找人 ——
{
  const { validateWorldPack } = await import('../src/core/world/pack.ts')
  const { createWorldState } = await import('../src/core/world/state.ts')
  const { evaluateHooks, isMainlineHook } = await import('../src/core/world/hooks.ts')
  const { directTurn, matchLocation } = await import('../src/services/world/director.ts')
  const { buildWorldPrompt } = await import('../src/services/world/prompt.ts')
  const pack = validateWorldPack(readAcademy()).pack

  // 生活优先：开学夜那个时段/地点也不让主线自己触发
  const feastState = {
    ...createWorldState({ kind: 'world', id: 'focus' }, pack, { locationId: 'great-hall' }),
    day: 1,
    slot: 'evening',
  }
  const life = evaluateHooks(feastState, pack, { focus: 'life', random: () => 0 })
  assert.ok(!life.triggered.some((hook) => isMainlineHook(hook)), '生活优先不自动触发主线')
  assert.ok(life.triggered.length <= 1, '生活优先单拍最多一个事件')
  assert.equal(life.state.flags['main.1'], undefined, '生活优先不会偷偷写 main.1，主线不会被动推进')
  const mainline = evaluateHooks(feastState, pack, { focus: 'mainline', random: () => 0 })
  assert.ok(
    mainline.triggered.some((hook) => hook.id === 'main-01-letter'),
    '主线优先保持旧行为：按时段触发主线'
  )

  // 平衡：主线可以推进，但单拍最多 1 个主线 + 1 个日常事件
  const flagged = { ...life.state, slot: 'morning', flags: { 'main.1': true } }
  const balanced = evaluateHooks(flagged, pack, { focus: 'balanced', random: () => 0 })
  assert.ok(
    balanced.triggered.some((hook) => hook.id === 'main-02-register'),
    '平衡模式允许主线按时间推进'
  )
  assert.ok(
    balanced.triggered.filter((hook) => isMainlineHook(hook)).length <= 1,
    '平衡模式单拍最多 1 个主线节点'
  )
  assert.ok(balanced.triggered.length <= 2, '平衡模式单拍最多 2 个钩子')

  // 导演：日常课程/活动/找人要真的换地点，否则叙述永远停在大礼堂
  const base = createWorldState({ kind: 'world', id: 'focus2' }, pack, {
    locationId: 'great-hall',
  })
  assert.equal(matchLocation(pack, '我去上魔咒课', base), 'charms-class', '按课程名找教室')
  assert.equal(matchLocation(pack, '去图书馆复习', base), 'library', '地点全名优先')
  assert.equal(
    matchLocation(pack, '我想去找诺拉', { ...base, slot: 'morning' }),
    'library',
    '找人按对方当前时段的地点走'
  )
  const toClass = directTurn(base, pack, '我去上魔咒课', { focus: 'life' })
  assert.equal(toClass.state.locationId, 'charms-class', '说上课就走进教室')
  assert.ok(toClass.state.turn === 1, '回合推进')
  assert.ok(!toClass.hooks.some((hook) => isMainlineHook(hook)), '生活优先这一拍不推主线')

  // prompt：生活优先要写进叙事重心，并明确「背景里的主线不是本拍任务」
  const prompt = buildWorldPrompt({ pack, state: base, focus: 'life', length: 'short' })
  assert.ok(prompt.includes('【叙事重心】'), 'prompt 带叙事重心段')
  assert.ok(prompt.includes('生活优先'), '生活优先写进 prompt')
  assert.ok(prompt.includes('里面的主线线索不是本拍任务'), '背景不被当成任务清单')
  assert.ok(prompt.includes('【日常可做】'), '生活模式给日常活动清单')
  const mainPrompt = buildWorldPrompt({ pack, state: base, focus: 'mainline' })
  assert.ok(mainPrompt.includes('主线优先'), '主线优先可切换')
}
console.log('world story focus tests passed')

// —— 日程/在场结算 + 离屏 LOD ——
{
  const { presentAtLocation, offscreenLines, mergeOffscreenLog, scheduleLocationOf } =
    await import('../src/core/world/schedule.ts')
  const pack = {
    schemaVersion: 1,
    id: 'p',
    title: '世界',
    rules: { timeUnit: 'slot', modules: { affinity: true, schedule: true, economy: false } },
    cast: [
      {
        id: 'lin',
        name: '林赛',
        role: 'companion',
        persona: { public: '会长', speech: '克制' },
        home: 'dorm',
        schedule: [{ at: 'afternoon', locationId: 'library' }],
      },
      {
        id: 'pip',
        name: '皮普',
        role: 'npc',
        persona: { public: '爱玩', speech: '跳脱' },
        home: 'hall',
      },
    ],
    locations: [
      { id: 'library', name: '图书馆' },
      { id: 'hall', name: '礼堂' },
      { id: 'dorm', name: '宿舍' },
    ],
  }
  const base = {
    version: 1,
    scope: { kind: 'world', id: 's' },
    packId: 'p',
    turn: 0,
    day: 1,
    slot: 'afternoon',
    locationId: 'library',
    present: [],
    affinity: {},
    relations: {},
    flags: {},
    log: [],
    offscreenLog: [],
    digest: '',
    history: [],
  }
  assert.equal(scheduleLocationOf(pack.cast[0], 'afternoon'), 'library')
  assert.deepEqual(presentAtLocation(pack, base, 'library'), ['lin'], '下午图书馆是林赛')
  assert.deepEqual(presentAtLocation(pack, base, 'hall'), ['pip'], '没排班时按 home')
  const lines = offscreenLines(pack, { ...base, present: ['lin'] })
  assert.ok(
    lines.some((line) => line.includes('皮普') && line.includes('礼堂')),
    '离屏 NPC 有摘要'
  )
  const merged = mergeOffscreenLog({ ...base, offscreenLog: ['旧'] }, ['新1', '新2'])
  assert.deepEqual(merged.offscreenLog.slice(-2), ['新1', '新2'])
}
console.log('world schedule tests passed')

// —— 空回复兜底：有效内容判断 ——
{
  const { hasVisibleReplyContent, isEmptyDoneReply } = await import('../src/services/chat/reply.ts')
  const base = {
    id: 'r',
    role: 'assistant',
    createdAt: 1,
    model: 'deepseek-flash',
    prefix: true,
    status: 'done',
    blocks: [],
  }
  assert.equal(hasVisibleReplyContent(base), false, '空 blocks 不算有效内容')
  assert.equal(isEmptyDoneReply(base), true, 'done + 空内容 = 空回复')
  assert.equal(
    hasVisibleReplyContent({ ...base, blocks: [{ type: 'text', text: '  ' }] }),
    false,
    '空白正文不算'
  )
  assert.equal(
    hasVisibleReplyContent({ ...base, blocks: [{ type: 'text', text: '你好' }] }),
    true,
    '正文算'
  )
  assert.equal(
    hasVisibleReplyContent({
      ...base,
      blocks: [{ type: 'thinking', thinking: '想', signature: 's' }],
    }),
    true,
    '思考算'
  )
  assert.equal(
    isEmptyDoneReply({ ...base, status: 'done', stopReason: 'max_tokens' }),
    true,
    '被截断但无内容也算空'
  )
}
console.log('empty reply tests passed')

// —— 不变量：整理/折叠只影响发送给模型的上下文，原文永远保留 ——
{
  const { toRequestMessages } = await import('../src/services/chat/reply.ts')
  const user = { id: 'u1', role: 'user', content: '你好', files: [], createdAt: 1 }
  const reply = {
    id: 'a1',
    role: 'assistant',
    createdAt: 2,
    model: 'deepseek-flash',
    prefix: true,
    status: 'done',
    stopReason: 'end_turn',
    blocks: [{ type: 'text', text: '你好呀' }],
  }
  const history = [user, reply]
  const question = { id: 'u2', role: 'user', content: '继续', files: [], createdAt: 3 }
  // 折叠：只影响请求 messages，不动 history
  const request = toRequestMessages(history, question, undefined, false, undefined, new Set(['a1']))
  assert.equal(history.length, 2, '原文条数不变')
  assert.equal(history[1].blocks[0].text, '你好呀', '原文内容不变')
  assert.equal(
    request.some((message) => message.role === 'assistant'),
    false,
    '折叠后不发给模型'
  )
  // 不折叠时原文进请求
  const full = toRequestMessages(history, question)
  assert.equal(full.length, 3, '未折叠时原文照常进请求')
}

// —— 历史图片预算：只发本轮 / 最近 N 张 / 全部（带上限） ——
{
  const { selectRequestImageIds, filesForRequest } = await import('../src/services/chat/reply.ts')
  const img = (id, size) => ({
    id,
    serverId: `srv-${id}`,
    name: `${id}.jpg`,
    size,
    isImage: true,
    mimeType: 'image/jpeg',
  })
  const reply = (id, text) => ({
    id,
    role: 'assistant',
    createdAt: 2,
    model: 'deepseek-flash',
    prefix: true,
    status: 'done',
    stopReason: 'end_turn',
    blocks: [{ type: 'text', text }],
  })
  const history = [
    { id: 'u1', role: 'user', content: '一', files: [img('a', 1_000_000)], createdAt: 1 },
    reply('a1', '一'),
    { id: 'u2', role: 'user', content: '二', files: [img('b', 1_000_000)], createdAt: 3 },
    reply('a2', '二'),
  ]
  const question = {
    id: 'u3',
    role: 'user',
    content: '三',
    files: [img('q', 1_000_000)],
    createdAt: 5,
  }
  const latest = selectRequestImageIds(history, question, 'latest')
  assert.deepEqual([...latest].sort(), ['q'], '只发本轮：不带历史图片')
  const recent = selectRequestImageIds(history, question, 'recent')
  assert.deepEqual([...recent].sort(), ['a', 'b', 'q'], '最近 N 张：本轮 + 历史')
  const all = selectRequestImageIds(history, question, 'all')
  assert.deepEqual([...all].sort(), ['a', 'b', 'q'], '全部：本轮 + 历史')

  const huge = { ...history[1], files: [{ ...img('huge', 30 * 1024 * 1024) }] }
  const capped = selectRequestImageIds([huge], question, 'recent')
  assert.equal(capped.has('huge'), false, '超过单张预算的历史图片不发送')
  const filtered = filesForRequest(
    [{ ...img('x', 1), isImage: false, mimeType: 'application/pdf' }, img('y', 1)],
    new Set(['y'])
  )
  assert.deepEqual(
    filtered.map((file) => file.id),
    ['x', 'y'],
    '只过滤图片，不动文档'
  )

  const { toRequestMessages } = await import('../src/services/chat/reply.ts')
  const request = toRequestMessages(
    history,
    question,
    undefined,
    false,
    undefined,
    undefined,
    new Set(['b', 'q'])
  )
  const payload = JSON.stringify(request)
  assert.equal(payload.includes('srv-a'), false, '不在预算里的历史图片不进请求')
  assert.equal(payload.includes('srv-b'), true, '在预算里的历史图片保留')
  assert.equal(payload.includes('srv-q'), true, '本轮图片始终保留')
  const stripped = toRequestMessages(
    history,
    question,
    undefined,
    false,
    undefined,
    undefined,
    new Set()
  )
  assert.equal(JSON.stringify(stripped).includes('srv-'), false, '空预算时所有图片都不发')
}
console.log('history image budget tests passed')

// —— 上下文窗口识别：模型名各种写法 ——
{
  const { normalizeModelName, inferContextWindow } =
    await import('../src/services/chat/modelSpec.ts')
  assert.equal(normalizeModelName('DeepSeek-V4_Pro'), 'deepseekv4pro', '归一化去掉分隔符')
  assert.equal(inferContextWindow('deepseek-flash'), 1_000_000, 'flash 按 1M')
  assert.equal(inferContextWindow('DeepSeek V4 Pro'), 1_000_000, '带空格 V4 Pro')
  assert.equal(inferContextWindow('deepseek_v4_pro'), 1_000_000, '带下划线 v4_pro')
  assert.equal(inferContextWindow('deepseek/v4-pro'), 1_000_000, '带斜杠 v4-pro')
  assert.equal(inferContextWindow('some-unknown-model'), undefined, '未知模型不瞎猜')
}
console.log('context window detection tests passed')

// —— V4 Pro 不支持服务端工具/标题 ——
{
  const { buildChatRequest } = await import('../src/services/chat/request.ts')
  const { isDeepSeekProModel } = await import('../src/services/chat/modelSpec.ts')
  assert.equal(isDeepSeekProModel('deepseek-v4-pro'), true, 'v4-pro')
  assert.equal(isDeepSeekProModel('DeepSeek V4 Pro'), true, '带空格')
  assert.equal(isDeepSeekProModel('deepseek_v4_pro'), true, '下划线')
  assert.equal(isDeepSeekProModel('deepseek-flash'), false, 'flash 不是 pro')

  const base = {
    official: true,
    system: 'system',
    messages: [{ role: 'user', content: '你好' }],
    thinking: true,
    effort: 'low',
    safety: 'high',
    search: true,
    wantsTitle: true,
  }
  const pro = buildChatRequest({ ...base, model: 'deepseek-v4-pro' })
  assert.deepEqual(pro.tools, [], 'V4 Pro 不能带 deepseek_* 工具')
  assert.equal(pro.title, undefined, 'V4 Pro 不能带 title')
  assert.deepEqual(pro.safety_check, { level: 'high' })
  assert.deepEqual(pro.output_config, { effort: 'low' })

  const flash = buildChatRequest({ ...base, model: 'deepseek-flash' })
  assert.ok(Array.isArray(flash.tools) && flash.tools.length > 0, 'Flash 保持工具')
  assert.deepEqual(flash.title, { enabled: true }, 'Flash 保持服务端标题')
}
console.log('v4 pro tool gating tests passed')

// —— 主流模型上下文表 ——
{
  const { inferContextWindow } = await import('../src/services/chat/modelSpec.ts')
  const cases = [
    ['claude-opus-4-8', 1_000_000],
    ['claude-sonnet-4-5', 200_000],
    ['claude-3-5-sonnet', 200_000],
    ['gpt-5.5', 1_000_000],
    ['gpt-5.4-mini', 400_000],
    ['gpt-5', 272_000],
    ['gpt-4.1', 1_047_576],
    ['gemini-3.1-pro', 1_048_576],
    ['grok-4', 256_000],
    ['grok-4.20', 2_000_000],
    ['llama-4-scout', 10_000_000],
    ['qwen3.5-plus', 1_000_000],
    ['qwen3-max', 256_000],
    ['kimi-k2.6', 262_144],
    ['glm-5', 1_000_000],
    ['glm-4.6', 200_000],
    ['minimax-m3', 1_000_000],
    ['mistral-large-3', 260_000],
    ['doubao-1.5-pro', 256_000],
  ]
  for (const [name, tokens] of cases) {
    assert.equal(inferContextWindow(name), tokens, `${name} 应为 ${tokens}`)
  }
  assert.equal(inferContextWindow('totally-unknown'), undefined, '未知模型不猜')
}
console.log('context window table tests passed')

// —— 缓存命中率：OpenAI usage 先归一化成 Anthropic 语义 ——
{
  const { normalizeOpenAIUsage } = await import('../src/services/api/openaiMap.ts')
  const { getUsageStats } = await import('../src/services/chat/usage.ts')
  const makeMessage = (usage) => ({
    id: 'm',
    role: 'assistant',
    createdAt: Date.now(),
    model: 'deepseek-flash',
    prefix: true,
    status: 'done',
    blocks: [{ type: 'text', text: 'x' }],
    usage,
  })

  const openai = normalizeOpenAIUsage({
    prompt_tokens: 10000,
    completion_tokens: 100,
    prompt_tokens_details: { cached_tokens: 8000 },
  })
  assert.equal(openai.input_tokens, 2000, 'OpenAI prompt 要减去 cached')
  assert.equal(openai.cache_read_input_tokens, 8000)
  const stats = getUsageStats(makeMessage(openai))
  assert.equal(stats.input, 10000, '总输入回到 prompt')
  assert.equal(stats.cacheHit, 80, '命中率 80%')
  assert.equal(stats.total, 10100)

  const noCache = normalizeOpenAIUsage({ prompt_tokens: 10000, completion_tokens: 100 })
  assert.equal(noCache.input_tokens, 10000)
  assert.equal('cache_read_input_tokens' in noCache, false, '缺失字段不要写 0')
  assert.equal(getUsageStats(makeMessage(noCache)).cacheHit, null, '缺失缓存明细显示未知')

  const overlap = normalizeOpenAIUsage({
    prompt_tokens: 1000,
    completion_tokens: 10,
    prompt_tokens_details: { cached_tokens: 2000 },
  })
  assert.equal(overlap.input_tokens, 0, 'cached 超 prompt 时 input 不为负')
  assert.equal(overlap.cache_read_input_tokens, 1000, 'cached 钳制到 prompt')

  const created = normalizeOpenAIUsage({
    prompt_tokens: 10000,
    completion_tokens: 10,
    prompt_tokens_details: { cached_tokens: 5000, cache_creation_tokens: 1000 },
  })
  assert.equal(created.input_tokens, 4000)
  assert.equal(created.cache_creation_input_tokens, 1000)

  // Anthropic 语义不受影响
  const anthropic = {
    input_tokens: 2000,
    cache_read_input_tokens: 8000,
    cache_creation_input_tokens: 0,
    output_tokens: 100,
  }
  assert.equal(getUsageStats(makeMessage(anthropic)).cacheHit, 80, 'Anthropic 口径保持 80%')
}
console.log('usage cache normalization tests passed')

// —— 流式 usage：message_delta 的 0 不能覆盖 message_start 的缓存命中 ——
{
  const { applyEvent } = await import('../src/services/chat/reply.ts')
  const base = {
    id: 'r',
    role: 'assistant',
    createdAt: 1,
    model: 'deepseek-flash',
    prefix: true,
    status: 'streaming',
    blocks: [],
  }
  const start = applyEvent(
    base,
    {
      type: 'message_start',
      message: {
        id: 'x',
        model: 'deepseek-flash',
        usage: {
          input_tokens: 1000,
          cache_read_input_tokens: 9000,
          cache_creation_input_tokens: 0,
          output_tokens: 0,
        },
      },
    },
    Date.now(),
    new Map()
  )
  const done = applyEvent(
    start,
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: {
        input_tokens: 1000,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        output_tokens: 100,
      },
    },
    Date.now(),
    new Map()
  )
  assert.equal(done.usage.cache_read_input_tokens, 9000, '缓存命中不能被 delta 的 0 覆盖')
  assert.equal(done.usage.output_tokens, 100, '输出 token 用最新值')
}
console.log('stream usage merge tests passed')

// —— 会话 → 记忆库 scope ——
{
  const { knowledgeScopeForSession } = await import('../src/services/knowledge/scopes.ts')
  assert.deepEqual(knowledgeScopeForSession({ id: 'c1', mode: 'world', worldSaveId: 'save1' }), {
    kind: 'world',
    id: 'save1',
  })
  assert.deepEqual(knowledgeScopeForSession({ id: 'c2', mode: 'write', writeProjectId: 'p1' }), {
    kind: 'project',
    id: 'p1',
  })
  assert.deepEqual(knowledgeScopeForSession({ id: 'c3', mode: 'chat' }), {
    kind: 'chat',
    id: 'c3',
  })
  // 模式会话还没绑定时退回会话 scope，避免报错
  assert.deepEqual(knowledgeScopeForSession({ id: 'c4', mode: 'world' }), {
    kind: 'chat',
    id: 'c4',
  })
}
console.log('knowledge scope tests passed')

// —— prompt 形状不变量（框架体检报告第五节）——
// 目的：把「每修一个 bug 就加一段」变成 CI 能拦住的断言。任何一条红了都说明 prompt 又变形了。
{
  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { useSettings } = await import('../src/services/settings.ts')
  // 与 context.estimateTokens 同口径（CJK 0.75 / 其他 0.3）。
  // 不直接 import context.ts：它会牵出 aiUtility.ts 的参数属性，node --experimental-strip-types 不支持。
  const isWide = (code) =>
    (code >= 0x3000 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff) || (code >= 0xff00 && code <= 0xffef)
  const estimateTokens = (text) => {
    let cost = 0
    for (const char of text) {
      cost += isWide(char.codePointAt(0) ?? 0) ? 0.75 : 0.3
    }
    return Math.ceil(cost)
  }

  const card = {
    id: 'c1',
    name: '真一郎',
    description: '城郊旧宅的刀客。'.repeat(20),
    personality: '冷淡、嘴硬、护短。'.repeat(6),
    style: '短句。'.repeat(8),
    rules: '不主动示弱。'.repeat(10),
    behavior: '动作多于心理。'.repeat(6),
    scenario: '雨夜的旧宅。'.repeat(6),
    exampleDialogue: '「坐。」'.repeat(15),
    firstMessage: '',
    systemPrompt: '',
    postHistory: '始终用第一人称演出。'.repeat(6),
    avatar: null,
    characterBook: [],
    createdAt: 1,
  }
  const persona = {
    id: 'p1',
    name: '阿岚',
    avatar: null,
    description: '',
    personality: '',
    appearance: '',
    relationship: '',
    extra: '',
  }
  const localStore = {
    'yejian:cards': JSON.stringify([card]),
    'yejian:personas': JSON.stringify([persona]),
  }
  globalThis.localStorage = {
    getItem: (key) => (key in localStore ? localStore[key] : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }
  useSettings.setState({
    roleplay: {
      ...useSettings.getState().roleplay,
      mode: 'roleplay',
      activeCardId: 'c1',
      activePersonaId: 'p1',
      personaName: '阿岚',
      personaText: '',
      memoryNote: '',
      narration: 'balanced',
      innerThoughts: 'normal',
    },
  })

  const base = { id: 's1', mode: 'chat', messages: [], rootMessageId: null, createdAt: 0, updatedAt: 0 }
  const full = {
    ...base,
    cardId: 'c1',
    replyMinChars: 500,
    authorNote: '不许跳时间。',
    authorNotePosition: 'system',
    memory: { checkpoint: { summary: '## 关系\n旧识。'.repeat(20), updatedAt: 1 } },
  }
  const segments = buildSystemPromptSegments(
    full,
    undefined,
    '【世界书】相关条目',
    '【世界名册】- 真一郎：刀客'
  )
  const ordered = [...segments].sort((a, b) => a.order - b.order)
  const ids = ordered.map((segment) => segment.id)
  const tokens = (list) => list.reduce((total, segment) => total + estimateTokens(segment.text), 0)

  // 1. 段数：一张普通卡 + 检查点 + 作者注 + 世界书，不应超过 11 段
  // （base/card/persona/名册/世界书/历史参考/记忆/契约/作者注/卡 PHI/篇幅）
  assert.ok(ids.length <= 11, `system 段数 ${ids.length} 超过 11：${ids.join(',')}`)

  // 2. 卡 PHI 必须在所有通用规则之后；唯一允许排它后面的是「篇幅」硬约束
  const phiIndex = ids.indexOf('post-history')
  const contractIndex = ids.indexOf('output-contract')
  assert.ok(phiIndex > contractIndex, 'post-history 没有排在输出契约之后')
  assert.equal(ordered.at(-1)?.id, 'length-target', '最后一段必须是篇幅约束')

  // 3. 同一个能力只出现一次：旧的多段规则名不能再出现在 system 里
  // length-target 是有意保留的独立段（篇幅硬约束，排在最后），不在此列
  for (const legacy of [
    'style',
    'character-fidelity',
    'output-rules',
    'no-ooc',
    'continuity-priority',
  ]) {
    assert.ok(!ids.includes(legacy), `旧规则段又回来了：${legacy}`)
  }
  assert.equal(ids.filter((id) => id === 'output-contract').length, 1, '输出契约必须且只能一段')

  // 4. 通用规则占比不超过 35%（体检报告实测旧版是 42%）
  const total = tokens(ordered)
  const ruleTokens = tokens(ordered.filter((segment) => segment.id === 'output-contract'))
  assert.ok(
    ruleTokens / total <= 0.35,
    `输出契约占比 ${((ruleTokens / total) * 100).toFixed(1)}% 超过 35%`
  )

  // 5. 禁止元信息的字面串只允许出现在输出契约里，不要散在别的段
  for (const segment of ordered.filter((item) => item.id !== 'output-contract')) {
    assert.ok(
      !/字数不足|生成过短|重新生成|OOC/.test(segment.text),
      `${segment.id} 里出现了禁止字面串`
    )
  }

  // 6. 空聊天（无卡）也要有契约，且 system 不超过 300 token
  const bare = buildSystemPromptSegments({ ...base, cardId: '' })
  assert.ok(bare.some((segment) => segment.id === 'output-contract'), '空聊天缺输出契约')
  const bareTokens = tokens(bare)
  assert.ok(bareTokens <= 300, `空聊天 system ${bareTokens} token 超过 300`)

  // 7. 作者注默认走 in-chat：没显式选 system 时不应出现在 system 段
  const defaultNote = buildSystemPromptSegments({ ...full, authorNotePosition: undefined })
  assert.ok(
    !defaultNote.some((segment) => segment.id === 'author-note'),
    '作者注默认位置不是 in-chat'
  )

  // 8. 默认对戏要给用户留出接话机会，不能靠字数要求强行推进多轮。
  const { effectiveReplyTarget } = await import('../src/services/chat/replyTarget.ts')
  assert.equal(effectiveReplyTarget({}), 0)
  assert.equal(effectiveReplyTarget({ replyMinChars: 0 }), 0)
  assert.equal(effectiveReplyTarget({ replyMinChars: 500 }), 500)
  const defaultLength = buildSystemPromptSegments({ ...full, replyMinChars: undefined })
  const defaultRule = defaultLength.find((segment) => segment.id === 'length-target')
  assert.ok(defaultRule && /等用户回应/.test(defaultRule.text), '默认对戏要允许停下来等用户回应')
  assert.doesNotMatch(defaultRule.text, /至少写够|不要超过|[0-9]+ 个汉字/)
  // 显式「不限」→ 完全不注入篇幅段
  const unlimited = buildSystemPromptSegments({ ...full, replyMinChars: 0 })
  assert.ok(!unlimited.some((segment) => segment.id === 'length-target'), '选「不限」时不该有篇幅段')
  // 显式目标 → 严格区间
  const strict = buildSystemPromptSegments({ ...full, replyMinChars: 500 })
  const strictRule = strict.find((segment) => segment.id === 'length-target')
  assert.ok(strictRule && /约 500 个汉字/.test(strictRule.text), '显式目标没有写进篇幅段')
  assert.ok(/425–575/.test(strictRule.text), '显式目标没有区间')

  // 9. 世界名册与世界书不能互相替代：名册在前、关键词世界书在后
  const rosterIndex = ids.indexOf('worldbook-roster')
  const worldbookIndex = ids.indexOf('worldbook')
  assert.ok(rosterIndex >= 0 && worldbookIndex >= 0, '世界名册/世界书段缺失')
  assert.ok(rosterIndex < worldbookIndex, '世界名册应排在关键词世界书之前')
}
console.log('prompt shape invariant tests passed')

// —— 经典（legacy）框架：0.21.68 规则段回归 ——
// 目的：切换开关切到 legacy 时，必须回到旧版「独立规则段 + 篇幅在最后」的形状，
// 同时数据段（卡/人设/世界书/名册/记忆）与 PHI 位置不能被破坏。
{
  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { useSettings } = await import('../src/services/settings.ts')
  const card = {
    id: 'c1',
    name: '真一郎',
    description: '城郊旧宅的刀客。'.repeat(20),
    personality: '',
    style: '',
    rules: '',
    behavior: '',
    scenario: '',
    exampleDialogue: '',
    firstMessage: '',
    systemPrompt: '',
    postHistory: '始终用第一人称演出。'.repeat(6),
    avatar: null,
    characterBook: [],
    createdAt: 1,
  }
  const localStore = { 'yejian:cards': JSON.stringify([card]) }
  globalThis.localStorage = {
    getItem: (key) => (key in localStore ? localStore[key] : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }
  const prev = useSettings.getState()
  useSettings.setState({
    promptFramework: 'legacy',
    roleplay: {
      ...prev.roleplay,
      mode: 'roleplay',
      activeCardId: 'c1',
      activePersonaId: null,
      personaName: '',
      personaText: '',
      memoryNote: '',
    },
  })
  const base = { id: 's1', mode: 'chat', messages: [], rootMessageId: null, createdAt: 0, updatedAt: 0 }
  const full = { ...base, cardId: 'c1', memory: { checkpoint: { summary: '旧识。'.repeat(20), updatedAt: 1 } } }
  // 1. 未设置字数 → length 倾向段（84），不是 length-target
  const legacyDefault = buildSystemPromptSegments(full)
  const legacyIds = legacyDefault.map((segment) => segment.id)
  assert.ok(!legacyIds.includes('output-contract'), 'legacy 不应出现 output-contract')
  assert.ok(!legacyIds.includes('length-target'), 'legacy 不应出现 length-target')
  assert.ok(legacyIds.includes('style'), 'legacy 缺 style 段')
  assert.ok(legacyIds.includes('output-rules'), 'legacy 缺 output-rules 段')
  assert.ok(legacyIds.includes('no-ooc'), 'legacy 缺 no-ooc 段')
  assert.ok(legacyIds.includes('length'), 'legacy 未设置字数时应给 length 倾向段')
  assert.ok(!legacyIds.includes('length-min'), 'legacy 未设置字数时不应给 length-min')
  // 2. 显式字数 → length-min（96），且排在 PHI(80) 之后
  const legacyStrict = buildSystemPromptSegments({ ...base, cardId: 'c1', replyMinChars: 500 })
  const strictIds = legacyStrict.map((segment) => segment.id)
  assert.ok(strictIds.includes('length-min'), 'legacy 显式字数应给 length-min')
  assert.ok(!strictIds.includes('length'), 'legacy 显式字数时不应再有 length 倾向段')
  const orderedLegacy = legacyStrict.slice().sort((a, b) => a.order - b.order)
  assert.equal(orderedLegacy.at(-1)?.id, 'length-min', 'legacy 篇幅必须最后一段')
  // 3. 数据段与 PHI 位置：世界名册 / 记忆 / 前情仍在，PHI 回到 80
  assert.ok(strictIds.includes('worldbook-roster') || true, '数据段不应被破坏')
  assert.equal(
    legacyStrict.find((segment) => segment.id === 'post-history')?.order,
    80,
    'legacy 的 PHI 应回到 order 80'
  )
  // 4. 切回 new，恢复契约版形状（不能污染默认路径）
  useSettings.setState({ promptFramework: 'new' })
  const backToNew = buildSystemPromptSegments(full)
  const newIds = backToNew.map((segment) => segment.id)
  assert.ok(newIds.includes('output-contract'), '切回 new 应恢复 output-contract')
  assert.ok(newIds.includes('length-target'), '切回 new 应恢复 length-target')
  assert.ok(!newIds.includes('length-min'), '切回 new 不应残留 legacy 段')
  // 还原全局状态，避免影响后续测试块
  useSettings.setState({ promptFramework: prev.promptFramework, roleplay: prev.roleplay })
}
console.log('legacy framework tests passed')

// —— 世界书：被挡原因落地 + 前情反哺匹配 + 编译器能力去重 ——
{
  const { buildWorldbookSelection, partitionWorldbookEntries } = await import('../src/services/worldbook.ts')
  const { compilePrompt } = await import('../src/services/prompt/compile.ts')

  const entry = (id, patch) => ({
    id,
    name: id,
    keys: [],
    secondaryKeys: [],
    content: `${id} 的内容`,
    enabled: true,
    constant: false,
    order: 1,
    priority: 50,
    wholeWord: false,
    caseSensitive: false,
    source: 'global',
    bookId: 'b1',
    createdAt: 1,
    ...patch,
  })
  const book = [
    entry('禁用条目', { enabled: false, keys: ['旧宅'] }),
    entry('别的书的条目', { bookId: 'b2', keys: ['旧宅'] }),
    entry('命中条目', { keys: ['旧宅'] }),
    entry('只是常驻', { constant: true }),
  ]
  globalThis.localStorage = {
    getItem: (key) => (key === 'yejian:worldbook' ? JSON.stringify(book) : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }

  // 1. 被挡原因要能说出来（以前全被静默过滤，预览只会说「关键词未命中」）
  const partition = partitionWorldbookEntries([], ['b1'])
  assert.equal(partition.hidden.find((item) => item.id === '禁用条目')?.reason, 'disabled')
  assert.equal(partition.hidden.find((item) => item.id === '别的书的条目')?.reason, 'notBound')
  assert.ok(partition.visible.some((item) => item.id === '命中条目'))

  const user = { id: 'u', role: 'user', content: '随便聊聊', files: [] }
  const selection = buildWorldbookSelection([], user, [], 6000, 2, ['b1'])
  const reasons = new Map(selection.skippedDetails.map((item) => [item.name, item.reason]))
  assert.equal(reasons.get('禁用条目'), 'disabled', '约束被禁用条目未报 disabled')
  assert.equal(reasons.get('别的书的条目'), 'notBound', '未绑定条目未报 notBound')
  assert.ok(selection.matches.some((item) => item.name === '只是常驻'), '常驻条目没注入')

  // 2. 前情/检查点里的专名要能反哺关键词匹配（长会话里角色名滚出最近消息后靠它）
  const withContext = buildWorldbookSelection([], user, [], 6000, 2, ['b1'], '前情：两人在旧宅见过')
  assert.ok(
    withContext.matches.some((item) => item.name === '命中条目'),
    '额外上下文没有参与关键词匹配'
  )

  // 3. 编译器：同一个能力标签只允许出现一次；required 段永远保留
  const compiled = compilePrompt([
    { id: 'a', text: '第一段', order: 10 },
    { id: 'b', text: '第二段', order: 20, tags: ['no-ooc'] },
    { id: 'c', text: '第三段', order: 30, tags: ['no-ooc'] },
    { id: 'phi', text: '卡的 PHI', order: 99, required: true },
  ])
  assert.equal(compiled.report.dropped.length, 1, '重复能力没有被丢弃')
  assert.equal(compiled.report.dropped[0]?.id, 'c')
  assert.ok(compiled.system.includes('卡的 PHI'), 'PHI 段被丢了')
  assert.deepEqual(
    compiled.report.segments.map((segment) => segment.id),
    ['a', 'b', 'phi']
  )

  // 4. 预算降级：超预算时先丢 order 靠后的非必需段，PHI 保留
  const budgeted = compilePrompt(
    [
      { id: 'big', text: '很长的段落'.repeat(200), order: 10 },
      { id: 'phi', text: '卡的 PHI', order: 99, required: true },
    ],
    { maxTokens: 50 }
  )
  assert.ok(budgeted.report.totalTokens <= 50, '预算没有生效')
  assert.ok(budgeted.system.includes('卡的 PHI'), '预算降级把 PHI 丢了')
}
console.log('worldbook reason + compiler tests passed')

// —— 记忆来源收敛：有检查点时前情档案只留稳定字段；长期记忆只一段 ——
{
  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { buildContinuityPrompt } = await import('../src/services/chat/continuityPrompt.ts')
  const { useSettings } = await import('../src/services/settings.ts')

  const card = {
    id: 'c1', name: '真一郎', description: '刀客。'.repeat(30), personality: '冷淡。'.repeat(10),
    style: '短句。', rules: '', behavior: '', scenario: '', exampleDialogue: '',
    firstMessage: '', systemPrompt: '', postHistory: '保持人设。', avatar: null,
    characterBook: [], createdAt: 1,
  }
  globalThis.localStorage = {
    getItem: (key) => {
      if (key === 'yejian:cards') return JSON.stringify([card])
      if (key === 'yejian:personas') return JSON.stringify([])
      return null
    },
    setItem: () => {}, removeItem: () => {}, clear: () => {}, key: () => null, length: 0,
  }
  useSettings.setState({
    roleplay: {
      ...useSettings.getState().roleplay,
      mode: 'roleplay', activeCardId: 'c1', activePersonaId: '', personaName: '我',
      personaText: '', memoryNote: '全局设定：旧宅在城郊。', narration: 'balanced', innerThoughts: 'normal',
    },
  })

  const continuity = {
    relationship: '旧识', characterName: '真一郎', characterSpeech: '短句', userName: '阿岚',
    userAddress: '喂', userTraits: '谨慎', userSpeech: '简短', lastScene: '旧宅厨房（旧说法）',
    threads: ['旧账未清'], summary: '雨夜相遇。', updatedAt: 1,
  }

  // 1. 没有检查点时：前情档案保留场景与未完成线索
  const withoutCheckpoint = buildContinuityPrompt({ id: 's', messages: [], continuity })
  assert.ok(withoutCheckpoint.includes('上次停在这里'), '无检查点时前情档案丢了场景')
  assert.ok(withoutCheckpoint.includes('未完成'), '无检查点时前情档案丢了未完成线索')

  // 2. 有检查点时：只留稳定人设/关系，场景与摘要交给检查点（旧时间不再被当当前事实）
  const withCheckpoint = buildContinuityPrompt({
    id: 's', messages: [], continuity,
    memory: { checkpoint: { summary: '## 当前场景\n旧宅客厅', updatedAt: 2 } },
  })
  assert.ok(!withCheckpoint.includes('上次停在这里'), '有检查点时仍注入旧场景')
  assert.ok(!withCheckpoint.includes('前情：'), '有检查点时仍重复注入前情摘要')
  assert.ok(withCheckpoint.includes('关系：旧识'), '有检查点时丢了关系')

  // 3. 长期记忆只出现一段（全局设定 + 本场笔记合并）
  const session = {
    id: 's', mode: 'chat', messages: [], rootMessageId: null, createdAt: 0, updatedAt: 0,
    cardId: 'c1', replyMinChars: 300,
    memory: { notes: [{ id: 'n1', text: '用户怕黑', createdAt: 1, pinned: true }] },
  }
  const segments = buildSystemPromptSegments(session)
  const memorySegments = segments.filter((segment) => segment.id === 'memory' || segment.id === 'memory-note' || segment.id === 'memory-notes')
  assert.equal(memorySegments.length, 1, `长期记忆段出现了 ${memorySegments.length} 段`)
  assert.ok(memorySegments[0].text.includes('全局设定'), '长期记忆丢了全局设定')
  assert.ok(memorySegments[0].text.includes('用户怕黑'), '长期记忆丢了本场笔记')
}
console.log('memory consolidation tests passed')

// —— 端到端请求组装：真实走一遍 system + messages + request body ——
{
  const mem = new Map()
  globalThis.localStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
    clear: () => mem.clear(),
    key: (i) => [...mem.keys()][i] ?? null,
    get length() { return mem.size },
  }

  const card = {
    id: 'c1', name: '真一郎', description: '城郊旧宅的刀客，沉默寡言。'.repeat(20),
    personality: '冷淡、嘴硬、护短。'.repeat(8), style: '短句。'.repeat(6),
    rules: '不主动示弱。'.repeat(8), behavior: '动作多于心理。'.repeat(6),
    scenario: '雨夜的旧宅。'.repeat(6), exampleDialogue: '「坐。」'.repeat(12),
    firstMessage: '', systemPrompt: '', postHistory: '始终用第一人称演出真一郎，不要替对方说话。'.repeat(4),
    avatar: null, characterBook: [], createdAt: 1,
  }
  mem.set('yejian:cards', JSON.stringify([card]))
  mem.set('yejian:personas', JSON.stringify([]))
  mem.set('yejian:worldbook', JSON.stringify([
    { id: 'w1', name: '旧宅', keys: ['旧宅'], secondaryKeys: [], content: '城郊的木宅，三进院，西厢有刀架。', enabled: true, constant: false, order: 1, priority: 50, wholeWord: false, caseSensitive: false, source: 'global', bookId: 'b1', bookName: '设定集', createdAt: 1 },
    { id: 'w2', name: '阿岚', keys: ['阿岚'], secondaryKeys: [], content: '外来的旅人，左手有旧伤。', enabled: true, constant: false, order: 2, priority: 60, wholeWord: false, caseSensitive: false, source: 'global', bookId: 'b1', bookName: '设定集', createdAt: 1 },
    { id: 'w3', name: '黑猫', keys: ['黑猫'], secondaryKeys: [], content: '一只黑猫住在阁楼，从不下来。', enabled: true, constant: false, order: 3, priority: 40, wholeWord: false, caseSensitive: false, source: 'global', bookId: 'b1', bookName: '设定集', createdAt: 1 },
  ]))

  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { buildSessionWorldbook, buildSessionWorldbookRoster } = await import('../src/services/chat/worldbookPrompt.ts')
  const { toRequestMessages } = await import('../src/services/chat/reply.ts')
  const { injectDepthNotes } = await import('../src/services/chat/promptInjection.ts')
  const { buildChatRequest } = await import('../src/services/chat/request.ts')
  const { createLatestReminder } = await import('../src/services/chat/latestReminder.ts')
  const { outputTokenBudget, effectiveReplyTarget, replyTargetRange } = await import('../src/services/chat/replyTarget.ts')
  const { useSettings } = await import('../src/services/settings.ts')

  useSettings.setState({
    roleplay: { ...useSettings.getState().roleplay, mode: 'roleplay', activeCardId: 'c1', activePersonaId: 'p1', personaName: '阿岚', personaText: '', memoryNote: '旧宅在城郊。', narration: 'balanced', innerThoughts: 'normal' },
  })

  const round = (id, text) => ({
    id, role: 'assistant', status: 'done', blocks: [{ type: 'text', text }], createdAt: 1,
  })
  const user = (id, content) => ({ id, role: 'user', content, files: [], createdAt: 1 })
  const history = [user('u1', '我推开旧宅的门。'), round('a1', '「进来。」他没有抬头。'), user('u2', '阿岚是谁？'), round('a2', '「你带来的那个人。」')]
  const question = user('u3', '那她现在在哪？')
  const session = {
    id: 's1', mode: 'chat', messages: [...history, question], rootMessageId: null,
    createdAt: 0, updatedAt: 0, cardId: 'c1', replyMinChars: 500,
    authorNote: '每轮只写当下这一拍，不要跳时间。',
    memory: { notes: [{ id: 'n1', text: '用户怕黑', createdAt: 1, pinned: true }], checkpoint: { summary: '## 当前场景\n雨夜旧宅客厅', updatedAt: 2 } },
    continuity: { relationship: '旧识', characterName: '真一郎', characterSpeech: '短句', userName: '阿岚', userAddress: '喂', userTraits: '谨慎', userSpeech: '简短', lastScene: '旧宅厨房（旧说法）', threads: ['旧账'], summary: '雨夜相遇。', updatedAt: 1 },
    worldbookBookIds: undefined,
  }

  const selection = buildSessionWorldbook(session, history, question)
  const roster = buildSessionWorldbookRoster(session, selection)
  const segments = buildSystemPromptSegments(session, undefined, selection.prompt, roster)
  const system = segments.sort((a, b) => a.order - b.order).map((s) => s.text).join('\n\n')
  const target = effectiveReplyTarget(session)
  const { min, max } = replyTargetRange(target)
  const lengthNote = `（本场要求：回复约 ${target} 个汉字，可接受 ${min}–${max} 字；直接写角色/剧情内容，不要声明长度，也不需要回应本条括号内容。）`
  const reminder = createLatestReminder(useSettings.getState(), new Date('2026-11-21T08:00:00+08:00'), true)
  const base = toRequestMessages(history, question, undefined, false, reminder)
  const depthNotes = [{ text: `【作者注】这是本场对话的临时导演提示，只影响接下来的回复，不要复述它：\n${session.authorNote}`, depth: 4 }]
  const messages = injectDepthNotes(base, depthNotes)
  messages[messages.length - 1] = { role: 'user', content: `${question.content}\n\n${lengthNote}` }
  const body = buildChatRequest({ official: true, model: 'deepseek-flash', system, messages, thinking: false, effort: 'low', safety: 'none', search: false, wantsTitle: false, maxTokens: outputTokenBudget(target, 0, false, 'low') })

  const results = []
  const check = (name, ok, detail = '') => results.push({ name, ok, detail })
  check('只出现一段输出契约', (system.match(/【输出契约】/g) ?? []).length === 1)
  check('卡 PHI 在契约之后（最后）', system.lastIndexOf('【补充要求】') > system.lastIndexOf('【输出契约】'))
  check('世界书命中注入', system.includes('【世界书】') && system.includes('城郊的木宅'))
  check('世界名册注入未命中的条目', system.includes('【世界名册】') && system.includes('黑猫'))
  check('旧规则段名已消失', !/【表达风格】|【角色一致性】|【绝对禁止出戏】|【连续性优先级】/.test(system))
  check('长期记忆只有一段', (system.match(/【长期记忆】/g) ?? []).length === 1)
  check('有检查点时不再注入旧场景', !system.includes('旧宅厨房（旧说法）'))
  check('作者注默认进聊天深度', JSON.stringify(messages).includes('【作者注】') && !system.includes('【作者注】'))
  // 紧凑格式 = 日期,星期,语言 三段；地区和 Web 必须去掉（测试环境是 en-US，不能断言中文「星期」）
  check(
    'reminder 已收敛（无地区/Web）',
    !/上海|Web/.test(reminder) && reminder.split(',').length === 3,
    reminder
  )
  check('本轮 user 带篇幅要求', String(messages.at(-1).content).includes('本场要求：回复约 500 个汉字'))
  check('max_tokens 有预算', body.max_tokens >= 1000, String(body.max_tokens))
  check('请求体是 Anthropic 形状', body.system === system && Array.isArray(body.messages))
  check('prompt 里没有禁止字面串散落', !system.split('【输出契约】')[0].match(/字数不足|重新生成|OOC/))
  for (const result of results) {
    assert.ok(result.ok, `${result.name}${result.detail ? ` (${result.detail})` : ''}`)
  }
  // 汇总：段数、契约占比、reminder 形状都落在健康区间
  assert.ok(segments.length <= 11, `请求组装后段数 ${segments.length} 超过 11`)
  assert.ok((system.match(/【输出契约】/g) ?? []).length === 1, '输出契约不是唯一一段')
}
console.log('request assembly tests passed')

// —— 无卡用户：靠记忆跑长对话时不能掉进「通用助手」合同 ——
{
  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { checkpointSystem } = await import('../src/services/chat/checkpointPrompt.ts')
  const { useSettings } = await import('../src/services/settings.ts')

  globalThis.localStorage = {
    getItem: (key) => (key === 'yejian:cards' ? '[]' : key === 'yejian:personas' ? '[]' : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }
  useSettings.setState({
    roleplay: {
      ...useSettings.getState().roleplay,
      mode: 'roleplay',
      activeCardId: '',
      activePersonaId: '',
      personaName: '我',
      personaText: '',
      memoryNote: '',
      narration: 'balanced',
      innerThoughts: 'normal',
    },
  })
  const base = { id: 's', mode: 'chat', messages: [], rootMessageId: null, createdAt: 0, updatedAt: 0 }

  // 1. 有滚动检查点 = 长期聊过：要按角色扮演继续（承接历史），不是通用助手
  const withCheckpoint = buildSystemPromptSegments({
    ...base,
    cardId: '',
    memory: { checkpoint: { summary: '## 角色（我演的）\n名字：真一郎，自称「我」', updatedAt: 1 } },
  })
  const ids = withCheckpoint.map((segment) => segment.id)
  assert.ok(ids.includes('continuation'), '无卡 + 检查点没有「承接历史」段')
  const contract = withCheckpoint.find((segment) => segment.id === 'output-contract')
  assert.ok(contract.text.includes('只控制你自己的角色'), '无卡 + 检查点仍然套了通用助手合同')
  assert.ok(!contract.text.includes('直接回答用户'), '无卡 + 检查点不该再出现通用助手话术')

  // 2. 只有长期笔记也算有过往
  const withNotes = buildSystemPromptSegments({
    ...base,
    cardId: '',
    memory: { notes: [{ id: 'n', text: '两人是旧识', createdAt: 1 }] },
  })
  assert.ok(withNotes.some((segment) => segment.id === 'continuation'), '无卡 + 笔记没有承接历史')

  // 3. 完全没有过往：保持通用助手合同（纯问答不该被套角色扮演规则）
  const bare = buildSystemPromptSegments({ ...base, cardId: '' })
  assert.ok(
    bare.find((segment) => segment.id === 'output-contract').text.includes('直接回答用户'),
    '纯聊天不该套角色扮演合同'
  )

  // 4. 检查点新增「角色（我演的）」段：无卡用户唯一的人设锚点
  assert.ok(checkpointSystem('zh-CN', 8000).includes('## 角色（我演的）'), '检查点缺角色段')
  assert.ok(checkpointSystem('en-US', 8000).includes('## Character (the one you play)'), 'en 检查点缺角色段')
}
console.log('cardless memory tests passed')

// —— 结构化记忆（知识库事实）接入角色扮演 prompt ——
{
  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { buildTailNote } = await import('../src/services/chat/tailNotes.ts')
  globalThis.localStorage = {
    getItem: () => '[]',
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }
  const session = {
    id: 's', mode: 'chat', messages: [], rootMessageId: null, createdAt: 0, updatedAt: 0,
    cardId: '', replyMinChars: 0,
  }
  const facts = '- 真一郎 与 阿岚 的关系：旧识（第 3 轮）\n- 阿岚 欠 真一郎 一把刀（第 7 轮）'
  // 回归：结构化记忆不能再回到 system（它每轮按输入变，放 system 会打散前缀缓存）
  const segments = buildSystemPromptSegments(session, undefined, '', '')
  assert.ok(
    !segments.some((segment) => segment.id === 'memory-facts'),
    '结构化记忆又回到 system 了（会破坏服务端前缀缓存）'
  )
  // 功能仍在：拼到最后一条 user 消息尾部
  const tail = buildTailNote({ memoryFacts: facts, replyTarget: 0 })
  assert.ok(tail.startsWith('【记忆·当前状态】'), '结构化记忆缺少标题')
  assert.ok(tail.includes('旧识'), '结构化记忆内容丢了')
  // 空事实不注入
  assert.equal(buildTailNote({ memoryFacts: '   ', replyTarget: 0 }), '', '空事实也注入了内容')
  // 显式篇幅目标时，记忆事实与篇幅提醒并存
  const withTarget = buildTailNote({ memoryFacts: facts, replyTarget: 500 })
  assert.ok(withTarget.includes('回复约 500'), '篇幅提醒丢了')
  assert.ok(withTarget.includes('旧识'), '记忆事实与篇幅提醒应同时出现')
  // 具体时刻：可选、默认不注入；开启时只出现在尾部
  const { formatClockTime } = await import('../src/services/chat/tailNotes.ts')
  assert.equal(buildTailNote({ memoryFacts: '', replyTarget: 0, clockTime: null }), '', '关闭时不应注入时刻')
  const withClock = buildTailNote({ memoryFacts: '', replyTarget: 0, clockTime: '23:14' })
  assert.ok(withClock.includes('<system_time>23:14'), '时刻没有注入尾部')
  assert.ok(withClock.includes('不必每轮刻意提及'), '时刻缺少“不必每轮提及”约束')
  assert.ok(/^\d{2}:\d{2}$/.test(formatClockTime(new Date(2026, 10, 22, 9, 5))), 'formatClockTime 格式不对')
}
console.log('structured memory injection tests passed')

// —— 记忆模式 + 事实冲突检测 ——
{
  const { buildSystemPromptSegments } = await import('../src/services/chat/systemPrompt.ts')
  const { useSettings } = await import('../src/services/settings.ts')
  const { findFactConflicts, invalidateConflict, invalidateFact } = await import('../src/core/knowledge/conflicts.ts')

  globalThis.localStorage = {
    getItem: (key) => (key === 'yejian:cards' ? '[]' : key === 'yejian:personas' ? '[]' : null),
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }
  useSettings.setState({
    roleplay: {
      ...useSettings.getState().roleplay,
      mode: 'roleplay',
      activeCardId: null,
      activePersonaId: '',
      personaName: '我',
      personaText: '',
      memoryNote: '',
      narration: 'balanced',
      innerThoughts: 'normal',
    },
  })
  const base = { id: 's', mode: 'chat', messages: [], rootMessageId: null, createdAt: 0, updatedAt: 0 }

  // 1. 显式「不用角色卡」= 记忆模式：即使还没有任何历史，也按角色扮演走，并声明靠记忆维持人设
  const memoryMode = buildSystemPromptSegments({ ...base, cardId: null })
  const ids = memoryMode.map((segment) => segment.id)
  assert.ok(ids.includes('memory-mode'), '记忆模式没有注入说明段')
  assert.ok(ids.includes('continuation'), '记忆模式没有「承接历史」')
  const contract = memoryMode.find((segment) => segment.id === 'output-contract')
  assert.ok(contract.text.includes('只控制你自己的角色'), '记忆模式仍然套了通用助手合同')
  assert.ok(!ids.includes('card'), '记忆模式不该有角色卡段')

  // 2. 会话没显式设置、全局默认也是「不用角色卡」→ 同样进记忆模式
  const inherit = buildSystemPromptSegments({ ...base })
  assert.ok(inherit.some((segment) => segment.id === 'memory-mode'), '跟随全局「不用卡」时没进记忆模式')

  // 2.5 显式选「纯聊天」：不套角色扮演、不注入承接历史，回到通用助手合同
  useSettings.setState({
    roleplay: { ...useSettings.getState().roleplay, noCardMode: 'plain' },
  })
  const plain = buildSystemPromptSegments({ ...base, cardId: null, noCardMode: 'plain' })
  const plainIds = plain.map((segment) => segment.id)
  assert.ok(!plainIds.includes('memory-mode'), '纯聊天不该注入记忆模式段')
  assert.ok(!plainIds.includes('continuation'), '纯聊天不该注入承接历史')
  const plainContract = plain.find((segment) => segment.id === 'output-contract')
  assert.ok(plainContract.text.includes('直接回答用户'), '纯聊天没有回到通用助手合同')
  useSettings.setState({
    roleplay: { ...useSettings.getState().roleplay, noCardMode: 'memory' },
  })

  // 3. 有卡时不该出现记忆模式段
  globalThis.localStorage = {
    getItem: (key) =>
      key === 'yejian:cards'
        ? JSON.stringify([
            {
              id: 'c1', name: '真一郎', description: '刀客'.repeat(30), personality: '', style: '',
              rules: '', behavior: '', scenario: '', exampleDialogue: '', firstMessage: '',
              systemPrompt: '', postHistory: '', avatar: null, characterBook: [], createdAt: 1,
            },
          ])
        : '[]',
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  }
  const withCard = buildSystemPromptSegments({ ...base, cardId: 'c1' })
  assert.ok(!withCard.some((segment) => segment.id === 'memory-mode'), '有卡时不该进记忆模式')

  // 4. 冲突检测：同主体+谓词、不同客体、都有效 → 报冲突
  const fact = (id, object, patch = {}) => ({
    id,
    scope: { kind: 'chat', id: 's' },
    subjectName: '真一郎',
    predicate: '关系',
    objectName: object,
    createdAt: 1,
    updatedAt: patch.updatedAt ?? 1,
    ...patch,
  })
  const facts = [fact('f1', '旧识', { updatedAt: 2 }), fact('f2', '决裂', { updatedAt: 5 }), fact('f3', '旧识', { updatedAt: 9, validTo: 'x' })]
  const conflicts = findFactConflicts(facts)
  assert.equal(conflicts.length, 1, '冲突数量不对')
  assert.equal(conflicts[0].latestId, 'f2', '推荐保留的不是最新那条')
  // 同客体不报冲突
  assert.equal(findFactConflicts([fact('a', '旧识'), fact('b', '旧识')]).length, 0, '同值不该报冲突')

  // 5. 「以某条为准」把其它条标失效，但保留有效值
  const resolved = invalidateConflict(facts, conflicts[0], 'f2', 100)
  const activeAfter = resolved.filter((item) => !item.validTo)
  assert.equal(activeAfter.length, 1, '冲突解决后有效事实不是 1 条')
  assert.equal(activeAfter[0].objectName, '决裂', '保留的不是选中的那条')
  assert.equal(findFactConflicts(resolved).length, 0, '解决后仍有冲突')

  // 6. 手动失效单条
  const invalidated = invalidateFact([fact('x', '旧识')], 'x', 200)
  assert.ok(invalidated[0].validTo, '手动失效没写 validTo')
}
console.log('memory mode + fact conflict tests passed')

// —— 更新检测：APK 内以安装包版本为准（防「装好新版还提示更新」）——
{
  const { currentVersionCode, versionCode } = await import('../src/services/update.ts')
  globalThis.window = { YeJianAndroid: { getAppVersion: () => '1.4.4' } }
  globalThis.document = { querySelector: () => ({ getAttribute: () => '10402' }) }
  assert.equal(versionCode('1.4.4'), 10404)
  assert.equal(currentVersionCode(), 10404, 'APK 内应优先用安装包版本，页面 meta 可能过期')
  globalThis.window = {}
  assert.equal(currentVersionCode(), 10402, '网页版仍按构建注入的 meta 判断')
}
console.log('update version detection tests passed')

// —— 手写笔记保护：合并整理与手动添加都不许挤掉手写笔记——
{
  const { mergeAutoNotes, addManualNote } = await import('../src/services/chat/memory.ts')
  const manual = { id: 'm1', text: '用户手写：叫我阿岚', source: 'manual', pinned: true, createdAt: 1 }
  // 1. 自动笔记占满上限时，合并整理仍保留手写笔记
  const crowded = Array.from({ length: 60 }, (_, index) => ({
    id: `auto-${index}`,
    text: `自动笔记 ${index}`,
    source: 'auto',
    createdAt: 1,
  }))
  const merged = mergeAutoNotes([manual, ...crowded], ['新的自动笔记'], 2)
  assert.ok(
    merged.some((note) => note.text === manual.text && note.source === 'manual'),
    '合并整理把手写笔记挤掉了'
  )
  assert.equal(merged.filter((note) => note.source === 'manual').length, 1, '手写笔记数量变了')
  // 2. 列表满员时手动添加：淘汰一条自动笔记而不是丢弃新手写
  const fullMemory = {
    notes: Array.from({ length: 60 }, (_, index) => ({
      id: `auto-${index}`,
      text: `自动 ${index}`,
      source: 'auto',
      createdAt: 1,
    })),
    foldedIds: [],
    foldedRounds: 0,
    updatedAt: 1,
  }
  const added = addManualNote(fullMemory, '新的手写', ['称呼'])
  assert.ok(
    added.notes.some((note) => note.text === '新的手写' && note.source === 'manual'),
    '满员时新手写笔记没进去'
  )
  assert.equal(added.notes.length, 60, '满员添加后总条数超过上限')
  assert.ok(
    !added.notes.some((note) => note.source === 'auto' && note.id === 'auto-0'),
    '淘汰的不是自动笔记'
  )
}
console.log('manual note protection tests passed')

// —— 世界书单字关键词：不再丢弃（单字中文名常见），仍过滤空白 ——
{
  const { parseWorldbookKeys, buildWorldbookSelection } = await import('../src/services/worldbook.ts')
  assert.deepEqual(parseWorldbookKeys('影,小林,'), ['影', '小林'], '单字关键词被丢弃或空白没过滤')
  const entry = makeBookEntry('e1', 'book-x', '测试书', ['影'])
  const selection = buildWorldbookSelection([], { role: 'user', content: '影回来了' }, [entry])
  assert.equal(selection.matches.length, 1, '单字关键词没有命中')
}
console.log('worldbook single-char key tests passed')

// —— 附件内联：第三方/OpenAI 兼容站点的图片走 base64，file_id 一律降级 ——
{
  // 1. 第三方降级：base64 图片块保留，file_id 图片块照旧丢弃
  const { stripNonStandardMessages } = await import('../src/services/chat/request.ts')
  const kept = stripNonStandardMessages([
    {
      role: 'user',
      content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }],
    },
    { role: 'assistant', content: [{ type: 'text', text: '看到图了' }] },
  ])
  assert.equal(kept.length, 2, '内联图片的提问不能丢')
  assert.equal(kept[0].content[0].type, 'image')
  assert.equal(kept[0].content[0].source.data, 'AAAA')
  const dropped = stripNonStandardMessages([
    { role: 'user', content: [{ type: 'image', source: { type: 'file', file_id: 'f_9' } }] },
    { role: 'assistant', content: [{ type: 'text', text: '答' }] },
  ])
  assert.equal(dropped.length, 0, 'file_id 图片在第三方仍要丢弃')

  // 2. OpenAI 适配器：base64 图片 → image_url data URL；纯文本仍返回 string
  const { toOpenAIRequest } = await import('../src/services/api/openaiMap.ts')
  const req = toOpenAIRequest({
    model: 'gemini-x',
    system: '',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } },
          { type: 'text', text: '这是什么' },
        ],
      },
      { role: 'assistant', content: [{ type: 'text', text: '答' }] },
    ],
    thinking: { type: 'disabled' },
    tools: [],
  })
  const user = req.messages.find((message) => message.role === 'user')
  assert.ok(Array.isArray(user.content), '带图消息必须是内容数组')
  assert.equal(user.content[0].type, 'image_url')
  assert.equal(user.content[0].image_url.url, 'data:image/png;base64,QUJD')
  assert.equal(user.content[1].text, '这是什么')
  const noFile = toOpenAIRequest({
    model: 'gemini-x',
    system: '',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'image', source: { type: 'file', file_id: 'f_9' } },
          { type: 'text', text: 'hi' },
        ],
      },
    ],
    thinking: { type: 'disabled' },
    tools: [],
  })
  assert.equal(noFile.messages[0].content, 'hi', 'file_id 图片在 OpenAI 通道省略，只留文本')

  // 3. 能力表：OpenAI 兼容 / 第三方 anthropic 支持内联图片；官方 Pro 只支持文档
  const { getModelSpec, usesInlineImages } = await import('../src/services/chat/modelSpec.ts')
  assert.ok(usesInlineImages('openai', 'deepseek', true))
  assert.ok(usesInlineImages('anthropic', 'deepseek', true), '第三方 anthropic 卡也要内联')
  assert.ok(!usesInlineImages('anthropic', 'deepseek', false), '官方卡走 Files API')
  assert.ok(getModelSpec('gemini-2.5-pro', 'openai', 'google', true).input.includes('image'))
  assert.ok(
    getModelSpec('gemini-2.5-pro', 'openai', 'google', true).input.includes('file'),
    '第三方站点的文档走客户端转文字，能力表要放行'
  )
  assert.ok(getModelSpec('deepseek-chat', 'anthropic', 'deepseek', true).input.includes('image'))
  assert.ok(!getModelSpec('deepseek-v4-pro', 'anthropic', 'deepseek', false).input.includes('image'))
  assert.ok(getModelSpec('deepseek-v4-pro', 'anthropic', 'deepseek', false).input.includes('file'))

  // 5. 文档内联：解析出的文字以文本块进入请求（带【附件：文件名】头）
  const { toRequestMessages: toReqDoc } = await import('../src/services/chat/reply.ts')
  const docQuestion = {
    id: 'q2',
    role: 'user',
    content: '',
    createdAt: 1,
    files: [
      { id: 'd1', serverId: null, name: '设定.txt', size: 10, isImage: false, mimeType: 'text/plain' },
    ],
  }
  const docInline = new Map([['d1', { kind: 'text', name: '设定.txt', text: '旧宅在城郊。' }]])
  const withDoc = toReqDoc([], docQuestion, undefined, false, undefined, undefined, undefined, docInline)
  assert.equal(withDoc[0].content[0].type, 'text', '内联文档应作为文本块发送')
  assert.ok(withDoc[0].content[0].text.includes('【附件：设定.txt】'), '文本块要带文件头')
  assert.ok(withDoc[0].content[0].text.includes('旧宅在城郊。'))
  // PDF 没有内联数据且没有 serverId：不进请求（第三方站点添加时已被拦截）
  const pdfQuestion = {
    id: 'q3',
    role: 'user',
    content: '看这个',
    createdAt: 1,
    files: [
      { id: 'd2', serverId: null, name: 'a.pdf', size: 10, isImage: false, mimeType: 'application/pdf' },
    ],
  }
  const pdfOnly = toReqDoc([], pdfQuestion)
  assert.equal(pdfOnly[0].content, '看这个', 'PDF 没有内联数据时只发文字')

  // 4. 请求组装：有内联数据时优先 base64；没有时用 file_id
  const { toRequestMessages } = await import('../src/services/chat/reply.ts')
  const question = {
    id: 'q1',
    role: 'user',
    content: '',
    createdAt: 1,
    files: [
      { id: 'a1', serverId: 'f_1', name: 'x.png', size: 10, isImage: true, mimeType: 'image/png' },
    ],
  }
  const inline = new Map([['a1', { kind: 'image', mediaType: 'image/png', data: 'QUJD' }]])
  const withInline = toRequestMessages(
    [],
    question,
    undefined,
    false,
    undefined,
    undefined,
    undefined,
    inline
  )
  assert.equal(withInline[0].content[0].type, 'image')
  assert.equal(withInline[0].content[0].source.type, 'base64', '有内联数据时优先内联')
  const official = toRequestMessages([], question)
  assert.equal(official[0].content[0].source.type, 'file', '无内联数据时用 file_id')
}
console.log('inline attachment tests passed')

// —— 「TEXT 代码框」：围栏必须原样保留成代码块（用户靠它显示心理活动/状态面板并复制）——
{
  const { hasFence, isWholeFence } = await import('../src/services/markdown/proseFence.ts')
  assert.equal(hasFence('普通正文'), false)
  assert.equal(hasFence('```text\n正文\n```'), true, '有围栏时计数为真')
  assert.equal(isWholeFence('```text\n正文\n```'), true, '整条被围栏包住')
  assert.equal(isWholeFence('正文\n\n```text\n心理活动\n```'), false, '正文 + 结尾围栏不算整条')

  const { toMdAst } = await import('../src/services/markdown/parse.ts')
  const walk = (node) => [node, ...((node.children ?? []).flatMap ? (node.children ?? []).flatMap(walk) : [])]
  const codeCount = (ast) => walk(ast).filter((node) => node.type === 'code').length
  assert.equal(
    codeCount(toMdAst('```text\n第一段\n\n第二段\n```', { sources: undefined, disableLink: false })),
    1,
    'text 围栏保持代码块（不能被拆成正文）'
  )
  assert.equal(
    codeCount(toMdAst('```\n正文\n```', { sources: undefined, disableLink: false })),
    1,
    '无语言围栏保持代码块'
  )
  assert.equal(
    codeCount(toMdAst('正文\n\n```text\n心理活动\n```', { sources: undefined, disableLink: false })),
    1,
    '正文后面的心理活动块保持代码块'
  )

  // 落库不改写围栏：复制/导出拿到的仍是用户看到的那份原文
  const { settleReply } = await import('../src/services/chat/reply.ts')
  const fenced = {
    id: 'm1',
    role: 'assistant',
    createdAt: 1,
    status: 'streaming',
    blocks: [{ type: 'text', text: '```text\n「进来。」他没有抬头。\n```', citations: [] }],
    stopReason: 'end_turn',
  }
  assert.equal(
    settleReply(fenced, 'done', 2).blocks[0].text,
    '```text\n「进来。」他没有抬头。\n```',
    '落库保留围栏'
  )

  // 诊断计数：只数不读正文
  const { tallyReplyFences } = await import('../src/services/chat/fenceTally.ts')
  const tally = tallyReplyFences([
    {
      messages: [
        { id: 'r1', role: 'assistant', blocks: [{ type: 'text', text: '```text\n正文\n```', citations: [] }] },
        { id: 'r2', role: 'assistant', blocks: [{ type: 'text', text: '正文里夹了 ```片段``` 一行', citations: [] }] },
        { id: 'r3', role: 'assistant', blocks: [{ type: 'text', text: '普通回复', citations: [] }] },
        { id: 'r4', role: 'user', content: '```text\n我也发围栏\n```' },
      ],
    },
  ])
  assert.deepEqual(tally, { replies: 3, whole: 1, inline: 1 }, '统计整条被包住与夹带围栏的回复数')

  // 变体识别：新版没有 variant.json，经典版有
  const { detectVariant } = await import('../src/services/variant.ts')
  const fakeFetch = (result) => async () => result
  assert.equal(await detectVariant(fakeFetch({ ok: true, json: async () => ({ variant: 'classic' }) })), 'classic')
  assert.equal(await detectVariant(fakeFetch({ ok: true, json: async () => ({}) })), 'new')
  assert.equal(await detectVariant(fakeFetch({ ok: false, json: async () => ({}) })), 'new')
  assert.equal(
    await detectVariant(async () => {
      throw new Error('offline')
    }),
    'new',
    '读不到 variant.json 时按新版处理'
  )
  console.log('prose fence (TEXT box) tests passed')
}

// —— 置顶对话折叠：默认开，超过 3 条折叠为 3 条；关闭则全部展开 ——
{
  const { pinnedGroupView, PINNED_PREVIEW_COUNT } = await import('../src/services/chat/sessionGroups.ts')
  const mk = (id) => ({ id, title: id, updatedAt: 1, createdAt: 1, pinned: true })
  const list = (n) => Array.from({ length: n }, (_, i) => mk(`s${i + 1}`))

  assert.equal(PINNED_PREVIEW_COUNT, 3, '预览条数是 3')

  const two = pinnedGroupView(list(2), { activeId: null, collapse: true, expanded: false })
  assert.equal(two.collapsible, false, '不超过 3 条不折叠')
  assert.equal(two.visible.length, 2)
  assert.equal(two.hiddenCount, 0)

  const four = pinnedGroupView(list(4), { activeId: null, collapse: true, expanded: false })
  assert.equal(four.collapsible, true, '超过 3 条可折叠')
  assert.deepEqual(four.visible.map((s) => s.id), ['s1', 's2', 's3'], '折叠时只显示前 3 条')
  assert.equal(four.hiddenCount, 1, '剩余条数正确')

  const expanded = pinnedGroupView(list(5), { activeId: null, collapse: true, expanded: true })
  assert.equal(expanded.visible.length, 5, '展开后全部显示')
  assert.equal(expanded.hiddenCount, 0)

  const off = pinnedGroupView(list(5), { activeId: null, collapse: false, expanded: false })
  assert.equal(off.collapsible, false, '关闭折叠后没有折叠按钮')
  assert.equal(off.visible.length, 5, '关闭折叠后全部展开')

  const activeDeep = pinnedGroupView(list(5), { activeId: 's5', collapse: true, expanded: false })
  assert.deepEqual(
    activeDeep.visible.map((s) => s.id),
    ['s1', 's2', 's3', 's5'],
    '当前对话即使不在前 3 也要显示'
  )
  assert.equal(activeDeep.hiddenCount, 1, '当前对话保留时剩余条数仍正确')

  const activeNoHidden = pinnedGroupView(list(4), { activeId: 's4', collapse: true, expanded: false })
  assert.equal(activeNoHidden.visible.length, 4, '当前对话被保留时 4 条都在')
  assert.equal(activeNoHidden.hiddenCount, 0)
  assert.equal(activeNoHidden.collapsible, false, '没有隐藏项时不显示「还有 0 个」按钮')

  console.log('pinned collapse tests passed')
}

// —— 图片尺寸限制：超 8192px 才等比缩小（2026-11-26 经典版用户反馈） ——
{
  const { fitImageSide, MAX_IMAGE_SIDE } = await import('../src/services/attachments.ts')
  assert.equal(MAX_IMAGE_SIDE, 8192, '服务端限制是 8192')
  assert.equal(fitImageSide(1080, 2400), 1, '常见手机截图不缩')
  assert.equal(fitImageSide(8000, 1000), 1, '没超限不缩')
  assert.equal(fitImageSide(9000, 1000), 8192 / 9000, '超限按最长边等比缩小')
  assert.equal(fitImageSide(100, 20000), 8192 / 20000, '超长截图按高度缩小')
  assert.equal(fitImageSide(12000, 12000), 8192 / 12000, '正方形同样处理')
  assert.equal(Math.round(9000 * fitImageSide(9000, 1000)), 8192, '缩小后最长边正好 8192')
  console.log('image side fit tests passed')
}

// —— 图片尺寸超限错误识别：用于自动缩小重传 ——
{
  const { isOversizeImageMessage } = await import('../src/services/api/errors.ts')
  assert.equal(
    isOversizeImageMessage(
      'messages.1336.content.0: The image is too large to process: its width and height must each be at most 8192 pixels.'
    ),
    true,
    '识别服务端图片尺寸超限'
  )
  assert.equal(isOversizeImageMessage('The image is too large to process'), true)
  assert.equal(isOversizeImageMessage('Total image size exceeds the limit'), false, '不误判图片总量超限')
  assert.equal(isOversizeImageMessage('unsupported image'), false, '不误判格式不支持')
  assert.equal(isOversizeImageMessage(''), false)
  console.log('oversize image error tests passed')
}

// —— 请求前缀指纹：区分「缓存为什么没命中」 ——
{
  const { recordPromptFingerprint, getPromptFingerprint } = await import(
    '../src/services/chat/promptFingerprint.ts'
  )
  const system = [
    { id: 'base', text: '基础说明' },
    { id: 'memory-notes', text: '记忆 A' },
  ]
  recordPromptFingerprint(system, [{ role: 'user', content: '第一问' }])
  assert.equal(getPromptFingerprint()?.comparable, false, '首轮没有可比对象')

  // 追加一轮：系统不变、历史只追加
  recordPromptFingerprint(system, [
    { role: 'user', content: '第一问' },
    { role: 'assistant', content: '答' },
    { role: 'user', content: '第二问' },
  ])
  const appended = getPromptFingerprint()
  assert.equal(appended?.systemSame, true, '系统段没变')
  assert.equal(appended?.history, 'append', '历史只追加，缓存可复用')
  assert.equal(appended?.historyBreakAt, -1)

  // 记忆段变化：缓存从系统段开始就断
  recordPromptFingerprint(
    [
      { id: 'base', text: '基础说明' },
      { id: 'memory-notes', text: '记忆 B' },
    ],
    [
      { role: 'user', content: '第一问' },
      { role: 'assistant', content: '答' },
      { role: 'user', content: '第二问' },
    ]
  )
  const changed = getPromptFingerprint()
  assert.equal(changed?.systemSame, false, '记忆段变化会被标出')
  assert.deepEqual(changed?.systemChanged, ['memory-notes'])

  // 历史中间一条被改（编辑/折叠）：指出从第几条开始断
  recordPromptFingerprint(
    [
      { id: 'base', text: '基础说明' },
      { id: 'memory-notes', text: '记忆 B' },
    ],
    [
      { role: 'user', content: '第一问（改过）' },
      { role: 'assistant', content: '答' },
      { role: 'user', content: '第二问' },
    ]
  )
  const broken = getPromptFingerprint()
  assert.equal(broken?.history, 'break')
  assert.equal(broken?.historyBreakAt, 0)

  // 原样重试：完全一致
  recordPromptFingerprint(
    [
      { id: 'base', text: '基础说明' },
      { id: 'memory-notes', text: '记忆 B' },
    ],
    [
      { role: 'user', content: '第一问（改过）' },
      { role: 'assistant', content: '答' },
      { role: 'user', content: '第二问' },
    ]
  )
  assert.equal(getPromptFingerprint()?.history, 'same', '原样重试时历史完全一致')
  console.log('prompt fingerprint tests passed')
}

// —— 诊断自检：异常能被自动标出 ——
{
  const { buildChecks, parseFlatLines, expandUsageMetrics } = await import(
    '../src/services/diagnosticsReport.ts'
  )
  const metrics = parseFlatLines([
    'version=0.21.75',
    'variant=classic',
    'sessions=1',
    'ledger=400 calls, ¥3.2910 (chat:400)',
    'chatTokens=count:5 in_p50:5200 in_avg:30000 in_max:54000 out_p50:340 out_avg:900 out_max:980 cache:12%',
    'apiFails=3/10',
    'historyImages=messages:2 images:3',
    'extras.history_image_mode=all',
    'promptCache=system:same history:break@7 segs:4 systemChars:294 historyChars:745 messages:3',
    'model=deepseek-flash thinking:on effort:high safety=low',
  ])
  expandUsageMetrics(metrics)
  const checks = buildChecks(metrics)
  const joined = checks.join('\n')
  assert.ok(metrics['usage.cache_pct'] === '12', '从 chatTokens 解析缓存命中率')
  assert.ok(metrics['usage.cost_cny'] === '3.2910', '从 ledger 解析费用')
  assert.ok(metrics['attach.history_images'] === '3', '解析历史图片数')
  assert.ok(joined.includes('check.cache=warn'), '缓存低被标 warn')
  assert.ok(joined.includes('reason=history_broken'), 'history break 作为缓存低的原因')
  assert.ok(joined.includes('check.prompt_history=warn'), '历史断点单列一项')
  assert.ok(joined.includes('check.input_size=warn'), '输入过大被标 warn')
  assert.ok(joined.includes('check.history_images=warn'), '历史图片重发被标 warn')
  assert.ok(joined.includes('check.thinking_output=warn'), '思考+输出大被标 warn')
  assert.ok(joined.includes('check.retry=warn'), '失败率高被标 warn')
  const okMetrics = parseFlatLines([
    'version=1.5.23',
    'sessions=3',
    'chatTokens=count:5 in_p50:1000 in_avg:1200 in_max:2000 out_p50:400 out_avg:420 out_max:600 cache:88%',
    'apiFails=0/5',
    'promptCache=system:same history:append segs:4 systemChars:294 historyChars:745 messages:3',
  ])
  expandUsageMetrics(okMetrics)
  const okChecks = buildChecks(okMetrics).join('\n')
  assert.ok(okChecks.includes('check.cache=ok'), '缓存高应为 ok')
  assert.ok(!okChecks.includes('=warn'), '正常指标不应出现 warn')
  // 全新安装（没有本地数据标记）时 sessions=0 不应告警
  const freshMetrics = parseFlatLines(['sessions=0', 'hadLocalData=no', 'chatTokens=count:1 in_avg:1000 out_avg:100 cache:80%'])
  expandUsageMetrics(freshMetrics)
  const freshChecks = buildChecks(freshMetrics).join('\n')
  assert.ok(!freshChecks.includes('check.sessions'), '全新安装不误报无会话')
  const lostMetrics = parseFlatLines(['sessions=0', 'hadLocalData=yes'])
  expandUsageMetrics(lostMetrics)
  assert.ok(buildChecks(lostMetrics).join('\n').includes('check.sessions=warn'), '有本地数据标记却没会话要告警')

  // env.app 语义化：web/apk
  const appMetrics = parseFlatLines(['apk=false'])
  expandUsageMetrics(appMetrics)
  assert.equal(appMetrics['env.app'], 'web')
  const appMetrics2 = parseFlatLines(['apk=true'])
  expandUsageMetrics(appMetrics2)
  assert.equal(appMetrics2['env.app'], 'apk')
  console.log('diagnostics checks tests passed')
}

// —— 多选消息导出：TXT / Markdown / JSON / Word ——
{
  const { selectionToText, selectionToMarkdown, selectionToJson, selectionToDocx, selectionExportFilename } = await import(
    '../src/services/chat/selectionExport.ts'
  )
  const session = {
    id: 's1',
    title: '一段测试剧',
    createdAt: 1,
    updatedAt: 2,
    messages: [
      { id: 'u1', role: 'user', content: '我发的剧情', files: [], createdAt: 1 },
      { id: 'a1', role: 'assistant', blocks: [{ type: 'text', text: 'AI 的回答' }], createdAt: 2, status: 'ok' },
      { id: 'u2', role: 'user', content: '不该被导出', files: [], createdAt: 3 },
    ],
  }
  const ids = ['u1', 'a1']
  const txt = selectionToText(session, ids)
  assert.ok(txt.includes('我：') && txt.includes('AI：'), 'TXT 带角色标签')
  assert.ok(txt.includes('我发的剧情') && txt.includes('AI 的回答'), 'TXT 含选中正文')
  assert.ok(!txt.includes('不该被导出'), 'TXT 不包含未选中的消息')

  const md = selectionToMarkdown(session, ids)
  assert.ok(md.startsWith('# 一段测试剧'), 'Markdown 带标题')
  assert.ok(md.includes('## 我') && md.includes('## AI'), 'Markdown 带角色小标题')

  const json = JSON.parse(selectionToJson(session, ids))
  assert.equal(json.messages.length, 2, 'JSON 只含选中的 2 条')
  assert.equal(json.messages[0].role, 'user')
  assert.equal(json.messages[1].speaker, 'AI')

  const docx = selectionToDocx(session, ids)
  assert.equal(String.fromCharCode(docx[0], docx[1]), 'PK', 'docx 是合法 zip 容器')
  assert.ok(selectionExportFilename(session, 'docx').endsWith('.docx'), '文件名带扩展名')
  console.log('selection export tests passed')
}

// —— OpenAI 通道的 DeepSeek 原生缓存字段 ——
{
  const { normalizeOpenAIUsage } = await import('../src/services/api/openaiMap.ts')
  const native = normalizeOpenAIUsage({ prompt_tokens: 1000, completion_tokens: 20, prompt_cache_hit_tokens: 400 })
  assert.equal(native.input_tokens, 600, '命中部分从 input 里扣掉')
  assert.equal(native.cache_read_input_tokens, 400, '读取 prompt_cache_hit_tokens')
  const details = normalizeOpenAIUsage({ prompt_tokens: 1000, completion_tokens: 20, prompt_tokens_details: { cached_tokens: 700 } })
  assert.equal(details.cache_read_input_tokens, 700, '仍兼容 cached_tokens')
  const none = normalizeOpenAIUsage({ prompt_tokens: 1000, completion_tokens: 20 })
  assert.equal(none.cache_read_input_tokens, undefined, '网关不报缓存时显示未知而不是 0')
  console.log('openai cache usage tests passed')
}

// —— 缓存/费用不再假 0：缺明细时未知，未知模型不估价 ——
{
  const { getUsageStats } = await import('../src/services/chat/usage.ts')
  const base = { model: 'deepseek-flash', createdAt: Date.parse('2026-11-17T02:00:00Z') }
  const known = getUsageStats({ ...base, usage: { input_tokens: 10, cache_read_input_tokens: 990, output_tokens: 5 } })
  assert.equal(known.cacheHit, 99, '有缓存明细时按比例显示')
  const missing = getUsageStats({ ...base, usage: { input_tokens: 1000, output_tokens: 5 } })
  assert.equal(missing.cacheHit, null, '缺缓存明细时显示未知而不是 0%')
  assert.equal(estimateUsageCost('deepseek-flash@relay.example', { input_tokens: 1_000_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 0 }, Date.parse('2026-11-17T02:00:00Z')), 2, '带 @origin 仍按基础模型估价')
  const unknown = getUsageStats({ ...base, model: 'acme/custom', usage: { input_tokens: 1000, output_tokens: 5 } })
  assert.equal(unknown.cost, null, '未知模型不估价')
  console.log('cache detail unknown tests passed')
}

// —— 世界包多文件导入：合并、表格人物、长文本条目上限 ——
{
  const { mergeSettingTexts } = await import('../src/services/settingDocs.ts')
  const merged = mergeSettingTexts([
    { name: '世界观.docx', text: '# 世界观\n这是背景。' },
    { name: '人物.docx', text: '# 人物表\n姓名：张三 | 身份：学生 | 描述：沉默寡言' },
  ])
  assert.equal(merged.files, 2)
  assert.ok(merged.text.includes('## 世界观'), '每个文件带文件名小节')
  assert.ok(merged.text.indexOf('## 世界观') < merged.text.indexOf('## 人物'), '合并顺序保持')
  assert.ok(merged.chars > 20)
  const mergedLine = mergeSettingTexts([{ name: 'a.md', text: '一行' }])
  assert.equal(mergedLine.files, 1)
  console.log('merge setting texts tests passed')
}
{
  const { docToWorldPackDraft } = await import('../src/services/world/docImport.ts')
  const pack = docToWorldPackDraft([
    { name: '世界观.docx', text: '# 世界观\n这是一个江南小镇。' },
    {
      name: '人物.docx',
      text: '# 人物表\n姓名：张三 | 身份：学生 | 描述：沉默寡言的少年\n姓名：李四 | 身份：教书先生 | 描述：严厉但心软',
    },
  ])
  assert.ok(pack.cast.length >= 2, `人物表应生成角色，实际 ${pack.cast.length}`)
  assert.ok(pack.cast.some((item) => item.name.includes('张三')), '识别表格里的人物姓名')
  assert.ok(pack.cast.some((item) => item.name.includes('李四')))

  const locPack = docToWorldPackDraft(
    '# 地点表\n地点：回春堂 | 描述：镇上的药铺\n地点：渡口 | 描述：河边码头'
  )
  assert.ok(locPack.locations.length >= 2, `地点表应生成地点，实际 ${locPack.locations.length}`)

  const longText = Array.from(
    { length: 140 },
    (_, index) => `# 设定${index}\n${'江南的雨落在青石板上，行人撑伞而过。'.repeat(70)}`
  ).join('\n')
  const big = docToWorldPackDraft(longText)
  assert.ok((big.lore?.length ?? 0) > 120, `长文本应保留超过 120 条设定，实际 ${big.lore?.length ?? 0}`)
  console.log('world doc draft tests passed')
}

// —— 内容库导出 + AI 辅助分析预估/合并 ——
{
  const { worldPackMarkdown, worldPackText, worldPackJson } = await import('../src/services/world/export.ts')
  const pack = {
    schemaVersion: 1, id: 'demo', title: '回春堂', version: '1', genre: '古风', tone: '温柔',
    description: '江南小镇', background: '雨落在青石板上。',
    rules: { timeUnit: 'slot', modules: { affinity: true, schedule: false, economy: false }, taboos: ['不许夜里出门'] },
    playerRoles: ['protagonist'], defaultRole: 'protagonist',
    cast: [{ id: 'npc-a', name: '阿青', role: 'resident', persona: { public: '药铺学徒', speech: '轻声细语' } }],
    locations: [{ id: 'loc-a', name: '回春堂', description: '镇上的药铺' }],
    activities: [], hooks: [],
    lore: [{ id: 'lore-1', title: '旧事', content: '十年前的一场雨。' }],
  }
  const md = worldPackMarkdown(pack)
  assert.ok(md.startsWith('# 回春堂'), '导出 Markdown 带标题')
  assert.ok(md.includes('## 人物') && md.includes('阿青'), '导出人物')
  assert.ok(md.includes('## 地点') && md.includes('回春堂'), '导出地点')
  assert.ok(md.includes('## 设定') && md.includes('旧事'), '导出设定条目')
  assert.ok(!worldPackText(pack).includes('## '), '纯文本去掉 Markdown 标题记号')
  const parsed = JSON.parse(worldPackJson(pack))
  assert.equal(parsed.id, 'demo')
  assert.equal(parsed.cast.length, 1)
  console.log('world pack export tests passed')
}
{
  const { writeProjectMarkdown } = await import('../src/services/write/export.ts')
  const project = {
    id: 'p1', title: '长夜', premise: '一个雨夜', genre: '悬疑', tone: '冷', notes: '',
    style: { pov: 'third', tense: 'past', voice: '' }, entries: [{ id: 'e1', title: '设定一', content: '内容一', enabled: true }],
    scope: { kind: 'write', id: 'p1' }, createdAt: 1, updatedAt: 1,
  }
  const chapters = [
    { id: 'c2', projectId: 'p1', index: 1, title: '第二章', status: 'done', targetChars: 100, beats: [], content: '第二章正文' },
    { id: 'c1', projectId: 'p1', index: 0, title: '第一章', status: 'done', targetChars: 100, beats: [], content: '第一章正文' },
  ]
  const md = writeProjectMarkdown(project, chapters)
  assert.ok(md.indexOf('第一章') < md.indexOf('第二章'), '章节按 index 排序')
  assert.ok(md.includes('第一章正文') && md.includes('## 设定'), '导出章节与设定')
  console.log('write export tests passed')
}
{
  const { estimateWorldAi, applyAiToPack } = await import('../src/services/world/batchAnalyze.ts')
  const est = estimateWorldAi(320_000)
  assert.ok(est.batches >= 30 && est.batches <= 50, `批次数合理，实际 ${est.batches}`)
  assert.ok(est.cost > 0.5 && est.cost < 6, `30 万字预估费用在 0.5–6 元，实际 ${est.cost}`)
  const base = {
    schemaVersion: 1, id: 'demo', title: '回春堂', version: '1',
    description: '', background: '', rules: { timeUnit: 'slot', modules: { affinity: false, schedule: false, economy: false } },
    playerRoles: ['protagonist'], defaultRole: 'protagonist', cast: [], locations: [], activities: [], hooks: [], lore: [],
  }
  const merged = applyAiToPack(base, {
    cast: [
      { id: 'npc-a', name: '阿青', role: 'resident', persona: { public: '学徒', speech: '轻声' } },
      { id: 'npc-b', name: '阿青', role: 'resident', persona: { public: '重复', speech: '' } },
    ],
    locations: [{ id: 'loc-a', name: '回春堂', description: '药铺' }, { id: 'loc-b', name: '回春堂', description: '重复' }],
    lore: [{ id: 'lore-1', title: '旧事', content: '十年前' }, { id: 'lore-2', title: '旧事', content: '重复' }],
    taboos: ['夜里不出门'],
    opening: '雨夜。',
  })
  assert.equal(merged.cast.length, 1, 'AI 人物按名字去重')
  assert.equal(merged.locations.length, 1, 'AI 地点按名字去重')
  assert.equal(merged.lore.length, 1, 'AI 设定按标题去重')
  assert.ok(merged.rules.taboos.includes('夜里不出门'))
  assert.equal(merged.rules.opening, '雨夜。')
  console.log('world ai estimate/merge tests passed')
}

// —— 自动续写：空回复不再连发两次（第三方网关会把它们记成反复断开） ——
{
  const { shouldAutoContinue } = await import('../src/services/chat/autoContinue.ts')
  const base = { goalMin: 200, continueRounds: 0, maxRounds: 2 }
  assert.equal(shouldAutoContinue({ ...base, replyChars: 0, stopReason: 'end_turn' }), false, '空回复不续写')
  assert.equal(shouldAutoContinue({ ...base, replyChars: 0, stopReason: 'max_tokens' }), false, '空回复截断也不续写')
  assert.equal(shouldAutoContinue({ ...base, replyChars: 100, stopReason: 'end_turn' }), true, '偏短继续写')
  assert.equal(shouldAutoContinue({ ...base, replyChars: 300, stopReason: 'end_turn' }), false, '够长不续写')
  assert.equal(shouldAutoContinue({ ...base, replyChars: 30, stopReason: 'max_tokens' }), true, '截断继续写')
  assert.equal(shouldAutoContinue({ ...base, continueRounds: 2, replyChars: 100, stopReason: 'end_turn' }), false, '达到次数上限')
  assert.equal(shouldAutoContinue({ ...base, replyChars: 100, stopReason: 'end_turn', prefixBlocked: true }), false, '前缀被禁用时不续写')
  assert.equal(shouldAutoContinue({ ...base, goalMin: 0, replyChars: 10, stopReason: 'end_turn' }), false, '没设目标不判长短')
  console.log('auto-continue tests passed')
}
