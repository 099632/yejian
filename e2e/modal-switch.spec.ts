import { expect, test } from '@playwright/test'

/** 回归：对话选项 → 更多设置，不能被旧弹层延迟的 history.back() 关掉 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('yejian:api-key', 'sk-test')
    localStorage.setItem('yejian:model', 'deepseek-flash')
    localStorage.setItem('yejian:locale', 'zh-CN')
    localStorage.setItem('yejian:cards', '[]')
    localStorage.setItem('yejian:personas', '[]')
    localStorage.setItem('yejian:worldbook', '[]')
  })
})

test('对话选项的「更多设置」能打开设置弹窗', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: '对话选项' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: '对话选项' }).click()
  await expect(page.getByRole('button', { name: '更多设置' })).toBeVisible()
  await page.getByRole('button', { name: '更多设置' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').getByText('设置', { exact: true })).toBeVisible()
  await expect(page.getByText('模型与对话', { exact: true })).toBeVisible()
})

test('关闭对话选项后再次打开仍然正常', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('button', { name: '对话选项' })).toBeVisible({ timeout: 30_000 })
  await page.getByRole('button', { name: '对话选项' }).click()
  await page.getByRole('button', { name: '完成' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: '对话选项' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('button', { name: '更多设置' })).toBeVisible()
})
