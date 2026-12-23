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

import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// 仓库源码统一用 `.js` 后缀引用 TS 文件（打包器会解析成 .ts）；Node 的 strip-types
// 只认显式 `.ts` 后缀，动态 import 这类模块时会 ERR_MODULE_NOT_FOUND。这里补一个
// .js → .ts 的解析垫片（与新版的 test-pure 一致），避免测试被无关的模块拆分绊倒。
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
  assert.deepEqual(zero.map((item) => item.role), ['user', 'assistant', 'user'])
  assert.ok(String(zero[2].content).startsWith('注0'))
  const two = injectDepthNotes(base, [{ text: '注2', depth: 2 }])
  assert.deepEqual(two.map((item) => item.role), ['user', 'assistant', 'user'])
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
  assert.deepEqual(result.matches.map((item) => item.id), ['a', 'b'])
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

  const official = buildChatRequest({ ...base, official: true })
  assert.deepEqual(official.safety_check, { level: 'high' })
  assert.deepEqual(official.title, { enabled: true })
  assert.deepEqual(official.output_config, { effort: 'low' })
  assert.deepEqual(official.tools.map((t) => t.type), ['deepseek_read_url', 'deepseek_web_search'])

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
        { type: 'server_tool_use', id: 't1', name: 'deepseek_read_url', input: {}, kind: 'read_link' },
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
  assert.equal(out[1].content.filter((b) => b.type === 'text').length, 2, '两段回答合并到同一个 assistant')
  assert.equal(out[2].content, '第二问')

  // 首条若变成 assistant，要删掉
  const leading = stripNonStandardMessages([
    { role: 'user', content: [{ type: 'image', source: { type: 'file', file_id: 'f_2' } }] },
    { role: 'assistant', content: [{ type: 'text', text: '答' }] },
    { role: 'user', content: '问' },
  ])
  assert.deepEqual(leading.map((m) => m.role), ['user'])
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
  assert.ok(!shouldIncludeRecentReference({ enabled: false, hasCheckpoint: true, recentRounds: 12 }))
  assert.ok(!shouldIncludeRecentReference({ enabled: true, hasCheckpoint: false, recentRounds: 12 }))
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
  assert.ok(chunks.every((chunk) => !chunk.content.includes('---') && !chunk.content.includes('=====')))
  assert.ok(chunks[0].keys.includes('北境地理'))
}

{
  // 完全没有标题：必须给出非空且互不相同的条目名，且关键词不能全是书名（否则命中一个词整本注入）
  const long = Array.from({ length: 30 }, (_, i) => '第' + i + '段：' + '雪原上的风从北面吹来。'.repeat(40)).join('\n\n')
  const chunks = splitSettingText(long, '无名世界书')
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every((chunk) => chunk.title && chunk.title.length > 0))
  assert.ok(new Set(chunks.map((chunk) => chunk.title)).size > 1, '分块标题不应全部相同')
  assert.ok(chunks.every((chunk) => chunk.keys.length > 0))
  assert.ok(chunks.every((chunk) => !(chunk.keys.length === 1 && chunk.keys[0] === '无名世界书')), '书名不能当唯一关键词')
}

{
  // SillyTavern World Info：entries 是对象，保留 keys/启用状态/常驻
  const st = JSON.stringify({
    name: '北境世界',
    entries: {
      0: { keys: ['北境', '雪原'], content: '北境终年积雪。', comment: '北境地理', enabled: false, constant: true, order: 5 },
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
    data: { character_book: { name: '角色设定书', entries: [{ name: '旧神', keys: ['旧神'], content: '旧神沉眠于地下。' }] } },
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
  const text = ['旧车站', '旧车站是北境的起点。', '--', '——', '◆◆', '===', '北巷', '北巷在旧车站东边。'].join('\n')
  const chunks = splitSettingText(text, '世界书')
  assert.equal(chunks.length, 2)
  assert.deepEqual(chunks.map((chunk) => chunk.title), ['旧车站', '北巷'])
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
  assert.ok(all.prompt.includes('北境') && all.prompt.includes('霜城'), '未指定绑定时兼容旧行为：全部书籍生效')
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
      1: { uid: 1, key: [], keysecondary: [], comment: '常驻', content: '常驻内容', constant: true, order: 20, position: 0 },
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
    data: { name: 'x', character_book: { name: '书', entries: [{ keys: ['a'], content: 'c', insertion_order: 5, comment: 'A' }] } },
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
      { name: '条目A', keys: ['甲', '乙'], secondaryKeys: ['丙'], content: '正文\n第二行', enabled: true, constant: false, order: 3, priority: 40 },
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
// ===== 费用估算：按模型价 + 峰谷折算 =====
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
  // 未知模型不估价：返回 null，界面显示「费用未知」而不是按官方价乱算
  assert.equal(estimateUsageCost('custom-model', usage, Date.parse('2026-11-17T02:00:00Z')), null)
  // 模型名带 @origin 时仍按基础模型匹配
  assert.equal(estimateUsageCost('deepseek-flash@relay.example', usage, Date.parse('2026-11-17T02:00:00Z')), 2)

  const { getUsageStats } = await import('../src/services/chat/usage.ts')
  const baseMessage = { model: 'deepseek-flash', createdAt: Date.parse('2026-11-17T02:00:00Z') }
  const withCache = getUsageStats({ ...baseMessage, usage: { input_tokens: 10, cache_read_input_tokens: 990, output_tokens: 5 } })
  assert.equal(withCache.cacheHit, 99, '有缓存明细时按命中比例显示')
  const noCacheFields = getUsageStats({ ...baseMessage, usage: { input_tokens: 1000, output_tokens: 5, cache_detail: false } })
  assert.equal(noCacheFields.cacheHit, null, '网关不给缓存明细时显示未知而不是 0%')
  const unknownModel = getUsageStats({ ...baseMessage, model: 'acme/custom', usage: { input_tokens: 1000, output_tokens: 5 } })
  assert.equal(unknownModel.cost, null, '未知模型不显示预估费用')
}

console.log('usage cost tests passed')




// 供应商预设：经典版只走 Anthropic Messages，所有预设必须能拼出 …/messages
{
  const { PROVIDER_PRESETS, CATEGORY_ORDER, buildEndpoint, findPresetByEndpoint } = await import(
    '../src/services/api/providerPresets.ts'
  )
  const ids = new Set()
  for (const preset of PROVIDER_PRESETS) {
    assert.ok(preset.id && !ids.has(preset.id), `preset id 唯一：${preset.id}`)
    ids.add(preset.id)
    assert.ok(CATEGORY_ORDER.includes(preset.category), `preset 分类合法：${preset.id}`)
    assert.ok(preset.path.startsWith('/'), `preset 路径以 / 开头：${preset.id}`)
    assert.ok(!preset.path.endsWith('/'), `preset 路径不带末尾 /：${preset.id}`)
    assert.ok(!preset.baseUrl.endsWith('/'), `preset 地址不带末尾 /：${preset.id}`)
    const endpoint = buildEndpoint(preset.baseUrl, preset.path)
    assert.ok(endpoint?.endsWith('/messages'), `preset 能拼出 /messages：${preset.id}`)
    if (preset.modelsPath) {
      assert.ok(preset.modelsPath.startsWith('/'), `preset 模型列表路径以 / 开头：${preset.id}`)
    }
  }
  assert.equal(buildEndpoint('', '/anthropic/v1'), 'https://api.deepseek.com/anthropic/v1/messages')
  assert.equal(buildEndpoint('https://api.anthropic.com', '/v1'), 'https://api.anthropic.com/v1/messages')
  assert.equal(buildEndpoint('https://api.moonshot.cn', '/anthropic/v1'), 'https://api.moonshot.cn/anthropic/v1/messages')
  assert.equal(buildEndpoint('https://openrouter.ai/api', '/v1'), 'https://openrouter.ai/api/v1/messages')
  assert.equal(buildEndpoint('https://openrouter.ai/api/', '/v1/'), 'https://openrouter.ai/api/v1/messages')
  assert.equal(buildEndpoint('http://localhost:11434', '/v1'), 'http://localhost:11434/v1/messages')
  assert.equal(buildEndpoint('ftp://example.com', '/v1'), null)
  assert.equal(findPresetByEndpoint('', '/anthropic/v1')?.id, 'deepseek')
  assert.equal(findPresetByEndpoint('https://openrouter.ai/api/', '/v1/')?.id, 'openrouter')
  assert.equal(findPresetByEndpoint('https://example.com', '/v1'), undefined)
  console.log('provider preset tests passed')
}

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

// —— 续写拼接：上一段以围栏结尾时必须换行，不能把闭合围栏粘到正文上 ——
{
  const { buildReplyView } = await import('../src/services/chat/view.ts')
  const continued = {
    id: 'm2',
    role: 'assistant',
    createdAt: 1,
    status: 'done',
    stopReason: 'end_turn',
    blocks: [
      { type: 'text', text: '```内心\n心里一紧。\n```', citations: [] },
      { type: 'text', text: '（上了车，他没说话。）', citations: [] },
    ],
  }
  const view = buildReplyView(continued, false)
  assert.ok((view.answer?.markdown ?? '').includes('```\n（上了车'), '围栏后要补换行')
  assert.ok((view.answer?.text ?? '').includes('\n（上了车'), '复制用文本同样补换行')
  console.log('continued reply fence join tests passed')
}

// —— 格式预设「心理活动框」：用户要的框靠预设注入，而不是改渲染 ——
{
  const { FORMAT_PRESETS, formatPresetInstruction } = await import('../src/services/formatPresets.ts')
  const preset = FORMAT_PRESETS.find((item) => item.id === 'mindblock')
  assert.ok(preset, '预设列表里有「心理活动框」')
  const instruction = formatPresetInstruction('mindblock')
  assert.ok(instruction && instruction.includes('代码块'), '预设要明确要求用代码块')
  assert.ok(instruction && instruction.includes('25'), '预设要带每行 25 字换行')
  assert.ok(instruction && instruction.includes('心理活动'), '预设要说明框里放心理活动')
  assert.ok(instruction && instruction.includes('不要用代码块包住剧情'), '预设要禁止把剧情包进框')
  assert.ok(instruction && instruction.includes('单独占一行'), '预设要要求围栏独占一行（防粘连）')
  assert.ok(instruction && instruction.includes('只允许出现这一对'), '预设要限制整条只出现一对围栏')
  assert.ok(instruction && instruction.includes('不要用单个反引号'), '预设要禁用单反引号分隔')
  assert.equal(formatPresetInstruction(null), null, '没选预设时不给指令')
  console.log('format preset (mind block) tests passed')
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
  assert.ok(joined.includes('check.history_images=warn'), '全部重发模式下历史图片多应提示')
  const lastOnly = { ...metrics, 'extras.history_image_mode': 'latest' }
  assert.ok(!buildChecks(lastOnly).some((line) => line.startsWith('check.history_images=')))
  assert.ok(
    buildChecks({ ...lastOnly, 'attach.request_images_included': '2' }).some((line) =>
      line.includes('check.history_images=warn')
    ),
    '有实际请求统计时按本轮发送数判断'
  )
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

// —— 历史图片预算：只发本轮 / 最近 8 张 / 全部，折叠轮次跳过 ——
{
  const { selectRequestImages, IMAGE_CAPS } = await import('../src/services/chat/imageBudget.ts')
  const image = (id, size = 1000) => ({ id, name: `${id}.png`, size, isImage: true, mimeType: 'image/png', serverId: id, serverScope: 'x' })
  const text = { id: 't1', name: 'a.txt', size: 10, isImage: false, mimeType: 'text/plain', serverId: 't1', serverScope: 'x' }
  const makeRound = (index, files) => [
    { id: `u${index}`, role: 'user', content: `问${index}`, files, createdAt: index },
    { id: `a${index}`, role: 'assistant', content: '答', blocks: [], createdAt: index },
  ]
  const rounds = [
    makeRound(1, [image('old1'), text]),
    makeRound(2, [image('old2')]),
    makeRound(3, [image('old3')]),
  ]
  const question = { id: 'q', role: 'user', content: '这张图', files: [image('now')], createdAt: 9 }

  const latest = selectRequestImages(rounds, question, 'latest')
  assert.deepEqual([...latest].sort(), ['now'], '只发本轮：历史图片全不带')

  const recent = selectRequestImages(rounds, question, 'recent')
  assert.deepEqual([...recent].sort(), ['now', 'old1', 'old2', 'old3'], '最近模式在预算内全带（3 张 < 8）')

  const many = Array.from({ length: 20 }, (_, i) => makeRound(10 + i, [image(`i${i}`)]))
  const capped = selectRequestImages(many, question, 'recent')
  assert.equal(capped.size, 1 + IMAGE_CAPS.recent.count, '最近模式最多 8 张历史图片')

  const allCapped = selectRequestImages(many, question, 'all')
  assert.ok(allCapped.size <= 1 + IMAGE_CAPS.all.count, '全部模式仍受安全上限约束')

  const folded = selectRequestImages(rounds, question, 'recent', new Set(['a2']))
  assert.ok(!folded.has('old2'), '已折叠轮次的图片不再带')
  console.log('image budget tests passed')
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
