import { expect, test } from '@playwright/test'

/** 教程页的「完整使用说明」导出：能下载到 Markdown，且内容覆盖关键章节 */
test('教程页能导出完整使用说明', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: '打开边栏' }).first().click()
  await page.getByText('设置', { exact: true }).first().click()
  await page.getByRole('tab', { name: '关于' }).first().click()
  await page.getByRole('tab', { name: '教程' }).first().click()
  await expect(page.getByText('完整使用说明（可导出给 AI）')).toBeVisible()

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 20_000 }),
    page.getByRole('button', { name: '导出使用说明' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('夜笺-使用说明.md')
  const stream = await download.createReadStream()
  let text = ''
  for await (const chunk of stream) {
    text += chunk.toString()
  }
  for (const section of ['给 AI 的使用说明', '世界书', '记忆', '开发者模式', '常见问题']) {
    expect(text).toContain(section)
  }
  expect(text.length).toBeGreaterThan(5000)
})
