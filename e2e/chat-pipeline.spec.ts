import { expect, test } from '@playwright/test'

/**
 * 真实发送一条消息，拦下请求体做断言。
 *
 * 这一条覆盖的是 store.ts 里那 200 行「发送路径」：世界书 → 名册 → 作者注深度注入 →
 * 篇幅提示 → system 组装 → 请求体。只跑 buildSystemPromptSegments 的测试覆盖不到这里。
 */

const CARD = {
  id: 'c1',
  name: '真一郎',
  description: '城郊旧宅的刀客，沉默寡言，习惯用行动代替说话。'.repeat(10),
  personality: '冷淡、嘴硬、护短。'.repeat(6),
  style: '短句。'.repeat(4),
  rules: '不主动示弱。',
  behavior: '动作多于心理。',
  scenario: '雨夜的旧宅。',
  exampleDialogue: '「坐。」'.repeat(6),
  firstMessage: '',
  systemPrompt: '',
  postHistory: '始终用第一人称演出真一郎，不要替对方说话，不要跳出场景。'.repeat(3),
  avatar: null,
  characterBook: [],
  createdAt: 1,
}

const WORLDBOOK = [
  {
    id: 'w1',
    name: '旧宅',
    keys: ['旧宅'],
    secondaryKeys: [],
    content: '城郊的木宅，三进院，西厢有刀架。',
    enabled: true,
    constant: false,
    order: 1,
    priority: 50,
    wholeWord: false,
    caseSensitive: false,
    source: 'global',
    bookId: 'b1',
    bookName: '设定集',
    createdAt: 1,
  },
  {
    id: 'w3',
    name: '铜镜',
    keys: ['铜镜'],
    secondaryKeys: [],
    content: '梳妆台上一面旧铜镜，背面刻着名字。',
    enabled: true,
    constant: false,
    order: 3,
    priority: 30,
    wholeWord: false,
    caseSensitive: false,
    source: 'global',
    bookId: 'b1',
    bookName: '设定集',
    createdAt: 1,
  },
  {
    id: 'w2',
    name: '黑猫',
    keys: ['黑猫'],
    secondaryKeys: [],
    content: '一只黑猫住在阁楼，从不下来。',
    enabled: true,
    constant: false,
    order: 2,
    priority: 40,
    wholeWord: false,
    caseSensitive: false,
    source: 'global',
    bookId: 'b1',
    bookName: '设定集',
    createdAt: 1,
  },
]

const SSE = [
  'event: message_start',
  'data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"deepseek-flash","content":[],"usage":{"input_tokens":1200,"output_tokens":1}}}',
  '',
  'event: content_block_start',
  'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
  '',
  'event: content_block_delta',
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"「进来。」他没有抬头，把刀往桌上一搁。"}}',
  '',
  'event: content_block_stop',
  'data: {"type":"content_block_stop","index":0}',
  '',
  'event: message_delta',
  'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":18}}',
  '',
  'event: message_stop',
  'data: {"type":"message_stop"}',
  '',
  '',
].join('\n')

test('发送一条消息：真实请求体符合新 prompt 契约', async ({ page }) => {
  await page.addInitScript(
    ({ card, worldbook }) => {
      localStorage.setItem('yejian:api-key', 'sk-test-key')
      localStorage.setItem('yejian:model', 'deepseek-flash')
      localStorage.setItem('yejian:locale', 'zh-CN')
      localStorage.setItem('yejian:cards', JSON.stringify([card]))
      localStorage.setItem('yejian:personas', JSON.stringify([]))
      localStorage.setItem('yejian:worldbook', JSON.stringify(worldbook))
      localStorage.setItem('yejian:worldbook-enabled', 'true')
      localStorage.setItem(
        'yejian:roleplay',
        JSON.stringify({
          mode: 'roleplay',
          activeCardId: 'c1',
          activePersonaId: '',
          personaName: '我',
          personaText: '',
          memoryNote: '',
          narration: 'balanced',
          innerThoughts: 'normal',
        })
      )
    },
    { card: CARD, worldbook: WORLDBOOK }
  )

  let chatRequests = 0
  await page.route('**/v1/messages', async (route) => {
    chatRequests += 1
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: SSE,
    })
  })

  await page.goto('/')
  const textarea = page.locator('textarea').first()
  // 三个 worker 并行跑时首屏会更慢，这里放宽到 30s，避免竞争导致假失败
  await expect(textarea).toBeVisible({ timeout: 30_000 })
  await textarea.fill('我推开旧宅的门，黑猫从阁楼上跳下来。')
  const sendButton = page.getByRole('button', { name: '发送' }).first()
  await expect(sendButton).toBeEnabled({ timeout: 15_000 })
  // 用 waitForRequest 而不是轮询变量：并行跑时轮询会和点击抢跑，造成假失败
  const [request] = await Promise.all([
    page.waitForRequest('**/v1/messages', { timeout: 30_000 }),
    sendButton.click({ timeout: 15_000 }),
  ])
  const body = request.postDataJSON() as Record<string, unknown>
  const system = String(body.system ?? '')
  const messages = (body.messages ?? []) as { role: string; content: unknown }[]

  // ① 结构：契约唯一、旧规则段不再出现、卡 PHI 在最后
  expect(system.match(/【输出契约】/g) ?? []).toHaveLength(1)
  expect(system).not.toMatch(/【表达风格】|【角色一致性】|【绝对禁止出戏】|【连续性优先级】/)
  expect(system.lastIndexOf('【补充要求】')).toBeGreaterThan(system.lastIndexOf('【输出契约】'))
  // 篇幅约束必须是 system 的最后一段（1.1.0 把它塞进契约中间，直接导致回复变短）
  expect(system).toContain('【篇幅】')
  expect(system.lastIndexOf('【篇幅】')).toBeGreaterThan(system.lastIndexOf('【补充要求】'))
  expect(system).toContain('等用户回应')
  expect(system).not.toMatch(/至少写够 300 个汉字|不要超过 \d+ 字/)
  expect(system).toContain('【世界书】')
  expect(system).toMatch(/【世界名册】[\s\S]*铜镜/)

  // ② 没显式设置篇幅时，不往 user 消息尾部塞硬性区间（那是「显式目标」才有的）
  expect(String(messages.at(-1)?.content)).not.toContain('本场要求：回复约')

  // ③ 没有显式绑定世界书的新会话也要能注入（旧代码这里是 []，世界书整本被过滤）
  expect(system).toContain('城郊的木宅')

  // ④ 最新提醒收敛：不带地区与 Web
  const lastUser = String(messages.at(-1)?.content ?? '')
  expect(lastUser).not.toContain('Web')
  expect(lastUser).not.toContain('上海')

  // ⑤ 请求体是 Anthropic 形状，且给了输出预算
  expect(body.model).toBe('deepseek-flash')
  // 没显式设置篇幅时不传 max_tokens：交给服务端默认上限，不再人为封顶（1.1.0 曾默认封在 ~1112）
  expect(body.max_tokens).toBeUndefined()

  // 默认篇幅下短回复结束后，等待整轮生成完成，再核对没有额外的前缀续写。
  await expect(page.getByRole('button', { name: '重新生成', exact: true }).first()).toBeVisible()
  expect(chatRequests).toBe(1)
})
