import { expect, test, type Page } from '@playwright/test'

// 这些用例覆盖漫游 / 执笔，需要开发者模式已解锁（默认只有对戏）
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('yejian:dev-modes', 'true'))
})

/**
 * 手机宽度回归：360（小屏）和 390（常见）两档。
 * 只验证关键页面能进来、没有横向溢出、没有白屏，不重复功能细节。
 */
const VIEWPORTS = [
  { width: 360, height: 707 },
  { width: 390, height: 844 },
]

const expectNoHorizontalOverflow = async (page: Page, label: string) => {
  const result = await page.evaluate(() => ({
    inner: window.innerWidth,
    scroll: document.documentElement.scrollWidth,
    bodyScroll: document.body.scrollWidth,
  }))
  expect(result.scroll, `${label}: document 不应横向溢出`).toBeLessThanOrEqual(result.inner)
  expect(result.bodyScroll, `${label}: body 不应横向溢出`).toBeLessThanOrEqual(result.inner)
}

const openWelcome = async (page: Page) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 20_000 })
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}px 手机回归`, () => {
    test.use({ viewport, hasTouch: true })

    test('欢迎页 / 漫游 / 写作台 / 设置内容库无横向溢出', async ({ page }) => {
      await openWelcome(page)
      await expectNoHorizontalOverflow(page, '欢迎页')

      // 漫游：开局 + 进度页
      await page
        .getByRole('button', { name: /对戏|漫游|执笔/ })
        .first()
        .click()
      await page.getByText('漫游（文游）').first().click()
      await page.getByRole('button', { name: '世界库', exact: true }).first().click()
      await page.getByRole('button', { name: '开始' }).first().click({ timeout: 20_000 })
      await expectNoHorizontalOverflow(page, '漫游对话')
      await page.getByRole('button', { name: '进程' }).first().click({ timeout: 20_000 })
      await expect(page.getByRole('tab', { name: '人物' })).toBeVisible()
      await expectNoHorizontalOverflow(page, '漫游进程')

      // 写作台：回欢迎页后新建作品 → 写作台
      await page.goto('/')
      await expect(page.locator('textarea').first()).toBeVisible({ timeout: 20_000 })
      await page
        .getByRole('button', { name: /对戏|漫游|执笔/ })
        .first()
        .click()
      await page.getByText('执笔（写文）').first().click()
      await page.getByRole('button', { name: '成品库', exact: true }).first().click()
      await page.getByPlaceholder('作品名').first().fill(`手机回归 ${viewport.width}`)
      await page.getByRole('button', { name: '创建', exact: true }).first().click()
      await page.waitForTimeout(600)
      await page.getByRole('button', { name: '写作台' }).first().click()
      await page.waitForTimeout(600)
      await expectNoHorizontalOverflow(page, '写作台')
    })

    test('设置内容库在小屏可滚动、不横向溢出', async ({ page }) => {
      await openWelcome(page)
      await page.getByRole('button', { name: '打开边栏' }).first().click()
      await page.getByText('设置', { exact: true }).first().click()
      await page.getByRole('tab', { name: '内容库' }).first().click()
      await expect(page.getByRole('tab', { name: '文游' })).toBeVisible()
      await expectNoHorizontalOverflow(page, '设置内容库')
    })
  })
}
