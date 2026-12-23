import { expect, test } from '@playwright/test'

/**
 * 围栏渲染回归（2026-11-25，第二次修正）：
 *
 * 角色扮演用户会把 ` ``` ` / ` ```text ` 当**界面功能**用：心理活动、状态面板都靠这个框显示，
 * 还要用框上的「复制」。所以围栏必须原样渲染成代码块 —— 第一次「把纯文本围栏降级成正文」
 * 的修法把用户要的框拆了，已撤回。
 *
 * 这里锁住：整条围栏、无语言围栏、正文 + 结尾心理活动块、显式代码语言，四种都必须是代码块。
 * 回复写够 300 字以上，避免触发「偏短自动续写」把 Mock 内容重复拼进同一条消息。
 */

const CARD = {
  id: 'c1',
  name: '真一郎',
  description: '城郊旧宅的刀客，沉默寡言。',
  personality: '冷淡、嘴硬。',
  style: '短句。',
  rules: '不主动示弱。',
  behavior: '动作多于心理。',
  scenario: '雨夜的旧宅。',
  exampleDialogue: '「坐。」',
  firstMessage: '',
  systemPrompt: '',
  postHistory: '始终用第一人称演出真一郎。',
  avatar: null,
  characterBook: [],
  createdAt: 1,
}

/** 足够长的正文（>500 字），避免触发「回复过短」自动续写 */
const BODY = [
  '「进来。」他没有抬头，把刀往桌上一搁。',
  '雨水顺着他的肩线往下淌，在青砖上洇开一小片深色。',
  '屋里的灯芯爆了一下，光影在他侧脸晃过。',
  '他把身子往旁边挪了挪，空出半个凳子，像是在等你坐下。',
  '风从门缝里钻进来，带着湿冷的土腥味。',
  '他忽然抬手，把桌上那盏快灭的灯拨亮了些。',
  '「外面雨大。」他说得很轻，几乎被雨声盖过去。',
  '然后他就不再说话了，只是看着你。',
  '你在他对面坐下，鞋底的水在地面上留了两个浅浅的印子。',
  '他看了那印子一眼，又移开视线，像是不太习惯有人这样坐在他面前。',
  '过了好一会儿，他才低低地说了一句「坐吧」，声音被雨声泡得有些发闷。',
  '你注意到他握刀的那一只手一直没有松开，指节泛着一点白。',
  '屋外的雨没有要停的意思，檐下的水滴连成了一条线。',
  '他把刀推到桌角，腾出的地方刚好够放两只碗。',
  '灶上的水壶响了一声，他起身去提，动作比刚才慢了些。',
  '你看见他袖口磨出的毛边，还有腕上一道很旧的疤。',
  '「喝点热的。」他把碗放在你面前，热气糊住了他的眉眼。',
  '雨声渐渐小下去，远处的更鼓敲了三下。',
  '他靠着门框站了一会儿，最后还是在你对面坐了下来。',
  '这一晚你们谁都没有再提为什么而来。',
].join('\n')

const sse = (text: string) =>
  [
    'event: message_start',
    'data: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","model":"deepseek-flash","content":[],"usage":{"input_tokens":1200,"output_tokens":1}}}',
    '',
    'event: content_block_start',
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
    '',
    'event: content_block_delta',
    `data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":${JSON.stringify(text)}}}`,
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

const seed = async (page: import('@playwright/test').Page) => {
  await page.addInitScript(
    ({ card }) => {
      localStorage.setItem('yejian:api-key', 'sk-test-key')
      localStorage.setItem('yejian:model', 'deepseek-flash')
      localStorage.setItem('yejian:locale', 'zh-CN')
      localStorage.setItem('yejian:cards', JSON.stringify([card]))
      localStorage.setItem('yejian:personas', JSON.stringify([]))
      localStorage.setItem('yejian:worldbook', JSON.stringify([]))
      localStorage.setItem('yejian:worldbook-enabled', 'false')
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
    { card: CARD }
  )
}

const send = async (page: import('@playwright/test').Page, reply: string) => {
  await seed(page)
  await page.route('**/v1/messages', async (route) => {
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: sse(reply),
    })
  })
  await page.goto('/')
  const textarea = page.locator('textarea').first()
  await expect(textarea).toBeVisible({ timeout: 30_000 })
  await textarea.fill('我推开旧宅的门。')
  await page.getByRole('button', { name: '发送' }).first().click()
}

test('整条 text 围栏：仍然显示成带「复制」的代码框', async ({ page }) => {
  await send(page, '```text\n' + BODY + '\n```')
  await expect(page.locator('.md-code-block')).toHaveCount(1, { timeout: 15_000 })
  await expect(page.getByText('他把身子往旁边挪了挪', { exact: false })).toBeVisible()
})

test('无语言围栏：仍然显示成代码框', async ({ page }) => {
  await send(page, '```\n' + BODY + '\n```')
  await expect(page.locator('.md-code-block')).toHaveCount(1, { timeout: 15_000 })
})

test('正文 + 结尾心理活动块：代码框保留（这是用户要的）', async ({ page }) => {
  await send(page, BODY + '\n\n```text\n我其实有点紧张，\n不敢抬头看他。\n```')
  await expect(page.getByText('他把身子往旁边挪了挪', { exact: false })).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.locator('.md-code-block')).toHaveCount(1)
  await expect(page.getByText('我其实有点紧张', { exact: false })).toBeVisible()
})

test('显式代码语言仍渲染成代码块', async ({ page }) => {
  // 写长一点，避免「回复过短」自动续写追加第二个代码块
  const code = [
    '```python',
    ...Array.from({ length: 90 }, (_, i) => `print(${i})  # 补足长度避免自动续写`),
    '```',
  ].join('\n')
  await send(page, code)
  await expect(page.locator('.md-code-block')).toHaveCount(1, { timeout: 15_000 })
})
