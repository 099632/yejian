import { expect, test } from '@playwright/test'

/**
 * 开发者式模式开关：默认只有「对戏」，漫游 / 执笔要点版本号 5 下才解锁。
 * 单独一个文件，不共享 smoke 里的 unlock 初始化。
 */

test('默认只有对戏：欢迎页/侧栏/设置都不出现漫游与执笔', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })

  // 欢迎页没有模式切换入口
  await expect(page.getByText('漫游（文游）')).toHaveCount(0)
  await expect(page.getByText('执笔（写文）')).toHaveCount(0)

  // 侧栏筛选里没有漫游/执笔
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await expect(page.getByRole('button', { name: '开启新对话' })).toBeVisible()
  await expect(page.getByText('漫游', { exact: true })).toHaveCount(0)
  await page.getByText('设置', { exact: true }).first().click()

  // 设置分类里没有漫游/执笔
  await expect(page.getByRole('tab', { name: '通用' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '漫游' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: '执笔' })).toHaveCount(0)
  // 锁着的时候，关于页底部也不该出现那个开关
  await expect(page.getByRole('switch', { name: '漫游 / 执笔模式' })).toHaveCount(0)
})

test('连点版本号 5 下解锁，再在关于底部用开关关闭', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await page.getByText('设置', { exact: true }).first().click()
  await page.getByRole('tab', { name: '关于' }).first().click()

  const version = page.getByText(/^夜笺 \d+\.\d+\.\d+/).first()
  await expect(version).toBeVisible()
  for (let index = 0; index < 5; index += 1) {
    await version.click()
  }
  await expect(page.getByText('已开启「漫游 / 执笔」；关闭开关在本页底部')).toBeVisible()

  // 解锁后设置里出现漫游 / 执笔
  await expect(page.getByRole('tab', { name: '漫游' })).toBeVisible()
  await expect(page.getByRole('tab', { name: '执笔' })).toBeVisible()

  // 关闭入口不再是隐藏手势，而是关于底部可见的开关
  const toggle = page.getByRole('switch', { name: '漫游 / 执笔模式' })
  await expect(toggle).toBeVisible()
  await toggle.click()
  await expect(page.getByText('已关闭漫游与执笔；新对话回到只有对戏')).toBeVisible()
  await expect(page.getByRole('tab', { name: '漫游' })).toHaveCount(0)
  await expect(toggle).toHaveCount(0)
})

test('漫游：欢迎页直接发消息跳世界库，不静默进内置世界', async ({ page }) => {
  // 解锁开发者模式 + 默认模式设为漫游（解锁交互已由上一个用例覆盖）
  await page.addInitScript(() => {
    localStorage.setItem('yejian:dev-modes', 'true')
    localStorage.setItem('yejian:default-mode', 'world')
  })
  await page.goto('/')
  const textarea = page.locator('textarea').first()
  await expect(textarea).toBeVisible({ timeout: 30_000 })

  // 欢迎页直接输入发送：应提示并跳世界库，避免自动创建内置世界存档
  await textarea.fill('我想去一个自己的世界')
  await page.getByRole('button', { name: '发送' }).click()
  await expect(page.getByText(/漫游需要先选一个世界包/)).toBeVisible()
  await expect(page.getByRole('button', { name: '新建' })).toBeVisible()
  // 没有生成任何会话/回复
  await expect(page.locator('[data-message-scroll]')).toHaveCount(0)
})
