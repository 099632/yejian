import { expect, test } from '@playwright/test'

// 这些用例覆盖漫游 / 执笔功能，需要开发者模式已解锁（默认是关的，只有对戏）
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('yejian:dev-modes', 'true'))
})

test('应用能启动并进入欢迎页', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle('夜笺')
  // 欢迎页的输入框（ChatInput）
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 20_000 })
})

test('模式胶囊能切换且不崩溃', async ({ page }) => {
  await page.goto('/')
  const chip = page.getByRole('button', { name: /对戏|漫游|执笔/ }).first()
  await chip.click()
  await page.getByText('漫游（文游）').first().click()
  await page.waitForTimeout(300)
  // 页面没有出现白屏/错误边界
  await expect(page.locator('body')).not.toContainText('页面出现异常')
})

test('漫游：点右上角的书进入进程视图', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
  await page.getByRole('button', { name: '进程' }).first().click({ timeout: 20_000 })
  await expect(page.getByText('这一局还没开始')).toBeVisible()
  await expect(page.getByRole('button', { name: '回到对话' }).first()).toBeVisible()
})

test('执笔：点右上角的书进入阅读目录', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('执笔（写文）').first().click()
  await page.getByRole('button', { name: '成品库', exact: true }).first().click()
  await page.getByPlaceholder('作品名').fill('测试作品')
  await page.getByRole('button', { name: '创建', exact: true }).first().click()
  await page.getByRole('button', { name: '阅读' }).first().click({ timeout: 20_000 })
  await expect(page.getByText('目录', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('还没有章节')).toBeVisible()
})

test('笺外：漫游设置选项就地展开', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
  await page.locator('[data-jianwai]').first().click()
  await page.getByRole('button', { name: /漫游输出风格/ }).click()
  await expect(page.getByText('只写叙事，不夹状态行')).toBeVisible()
  await expect(page.getByText('这些设置存在这一局存档里')).toBeVisible()
})

test('弹窗能用系统返回键关闭，不会退出应用', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
  await page.locator('[data-jianwai]').first().click()
  await page.waitForTimeout(400)
  await expect(page.getByText('这些设置存在这一局存档里')).toBeVisible()
  await page.goBack()
  await page.waitForTimeout(600)
  await expect(page.getByText('这些设置存在这一局存档里')).toHaveCount(0)
  // 返回后仍在会话里，而不是退到欢迎页/桌面
  await expect(page.getByRole('button', { name: '进程' })).toBeVisible()
})

test('侧边栏模式筛选在关闭抽屉后保持', async ({ page }) => {
  await page.goto('/')
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await page.getByRole('button', { name: '漫游', exact: true }).first().click()
  const stored = await page.evaluate(() => localStorage.getItem('yejian:session-filter'))
  expect(stored).toBe('world')
  // 关掉抽屉再开（点遮罩）
  await page
    .locator('[class*="drawerMask"]')
    .first()
    .click({ position: { x: 300, y: 400 } })
  await page.waitForTimeout(300)
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await expect
    .poll(async () => page.evaluate(() => localStorage.getItem('yejian:session-filter')))
    .toBe('world')
})

test('漫游：时间面板可以把自动推进改成手动', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
  await page.getByRole('button', { name: '时间' }).first().click()
  await expect(page.getByText('每拍自动推进时间')).toBeVisible()
  await page.getByRole('switch').first().click()
  await expect(page.getByText('由你手动推进')).toBeVisible()
  await page.getByRole('button', { name: '推进一个时段' }).first().click()
  await page.getByRole('button', { name: '完成' }).click()
  await expect(page.getByText('手动推进', { exact: true })).toBeVisible()
})

test('漫游：IF 线树能打开并显示主线', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
  await page.getByRole('button', { name: '进程' }).first().click()
  await page.getByRole('button', { name: 'IF 线', exact: true }).first().click()
  await expect(page.getByText(/主线/).first()).toBeVisible()
  await expect(page.getByText('还没有分叉')).toBeVisible()
})

test('从文档导入世界包（离线拆解）', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '从文档导入' }).click()
  const doc = [
    '# 雾港学院',
    '## 地点',
    '钟楼：学院最高的建筑。',
    '图书馆：藏书三万册。',
    '## 人物',
    '林晚：一年级新生，怕黑。',
    '沈砚：三年级级长，守规矩。',
    '## 规则',
    '宵禁后不得离开宿舍。',
  ].join('\n\n')
  await page.locator('input[type=file][accept*="docx"]').setInputFiles({
    name: '雾港学院.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from(doc, 'utf-8'),
  })
  await page.getByRole('button', { name: '离线拆解' }).click()
  await expect(page.getByText('识别结果')).toBeVisible()
  await page.getByRole('button', { name: '导入世界库' }).click()
  await expect(page.getByText('雾港学院').first()).toBeVisible()
})

test('模型面板里可以改历史图片策略', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '对话选项' }).first().click()
  await expect(page.getByText('历史图片', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '最近 8 张' }).click()
  const stored = await page.evaluate(() => localStorage.getItem('yejian:history-image-mode'))
  expect(stored).toBe('recent')
})

test('漫游进程页有拍/人物/地点/剧情四个页签', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
  await page.getByRole('button', { name: '进程' }).first().click()
  await page.getByRole('tab', { name: '人物' }).click()
  await expect(page.getByText('人物页按当前时段日程结算位置')).toBeVisible()
  await page.getByRole('tab', { name: '地点' }).click()
  await expect(page.getByText('点地点可以直接移动')).toBeVisible()
  await page.getByRole('tab', { name: '剧情' }).click()
  await expect(page.getByText(/主线进度/)).toBeVisible()
})

test('世界包编辑器能改名并保存', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '详情', exact: true }).first().click()
  await page.getByRole('button', { name: '编辑', exact: true }).first().click()
  await expect(page.getByText('基本信息')).toBeVisible()
  await page.getByLabel('世界名').fill('编辑测试世界')
  await page.getByRole('button', { name: '保存', exact: true }).click()
  await expect(page.getByText('编辑测试世界')).toBeVisible()
})

test('SillyTavern 角色卡能导入成世界包', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  await page.getByRole('button', { name: '酒馆导入', exact: true }).click()
  await page
    .getByRole('dialog')
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'card.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          spec: 'chara_card_v2',
          spec_version: '2.0',
          data: {
            name: '测试卡',
            description: '一个测试角色。',
            personality: '冷静',
            scenario: '旧图书馆。',
            first_mes: '你来了。',
            mes_example: '「坐。」',
          },
        })
      ),
    })
  await expect(page.getByText('测试卡 · 故事')).toBeVisible()
  await page.getByRole('button', { name: '导入世界库', exact: true }).click()
  await expect(page.getByText('测试卡 · 故事')).toBeVisible()
})

test('设置里的内容库能打开文游/长文总览', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await page.getByText('设置', { exact: true }).first().click()
  await page.getByRole('tab', { name: '内容库' }).first().click()
  await expect(page.getByRole('tab', { name: '文游' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '长文' })).toBeVisible()
})

test('美化页有页面宽度、实时预览和设置辨识度', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await page.getByText('设置', { exact: true }).first().click()
  await page.getByText('美化', { exact: true }).first().click()
  await expect(page.getByText('页面宽度')).toBeVisible()
  await expect(page.getByText('实时预览')).toBeVisible()
  await expect(page.getByText('设置项示例')).toBeVisible()
})

test('第二学年能继承上一学年存档', async ({ page }) => {
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  const firstYear = page.locator('[class*="card"]').filter({ hasText: '星辉魔法学院' }).first()
  await expect(firstYear).toBeVisible({ timeout: 20_000 })
  // 通过真实导入入口加入续篇，避免依赖未随项目发布的世界包。
  const response = await page.request.get('/worlds/starlight-academy.world.json')
  const pack = await response.json()
  const sequel = {
    ...pack,
    id: 'starlight-next',
    title: '星辉第二学年',
    meta: { ...pack.meta, continuationOf: pack.id },
  }
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
    name: 'sequel.world.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sequel)),
  })
  await expect(page.getByText('星辉第二学年', { exact: true })).toBeVisible()
  await firstYear.getByRole('button', { name: '开始新的一局' }).click({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: '进程' }).first()).toBeVisible()
  // 回世界库，找到第二学年的继承入口
  await page.goto('/')
  await page
    .getByRole('button', { name: /对戏|漫游|执笔/ })
    .first()
    .click()
  await page.getByText('漫游（文游）').first().click()
  await page.getByRole('button', { name: '世界库', exact: true }).first().click()
  const inherit = page.getByRole('button', { name: '继续上一学年' }).first()
  await expect(inherit).toBeVisible({ timeout: 20_000 })
  await inherit.click()
  await page.getByRole('button', { name: '进程' }).first().click({ timeout: 20_000 })
  await page.getByRole('tab', { name: '剧情' }).click()
  await expect(page.getByText('从「星辉魔法学院」继承')).toBeVisible({ timeout: 20_000 })
})


test('没有角色卡时默认进入记忆续演，并可切纯聊天', async ({ page }) => {
  await page.goto('/')
  // 没建过卡：角色卡入口显示「记忆续演」，菜单里有「纯聊天 / 记忆续演」两个选项
  const chip = page.getByRole('button', { name: /记忆续演|纯聊天/ }).first()
  await expect(chip).toBeVisible({ timeout: 30_000 })
  await chip.click()
  await expect(page.getByText('纯聊天', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('记忆续演', { exact: true }).first()).toBeVisible()
})
