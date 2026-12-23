import { expect, test } from '@playwright/test'

/**
 * 附件能力回归：第三方/OpenAI 兼容卡（如 Gemini）不再把附件按钮置灰。
 * 图片走内联 base64，文档不支持（点开选择器时由 acceptFiles 拦住并提示）。
 */

test('OpenAI 兼容卡：附件按钮可用（图片内联 + 文档转文字，不再是死按钮）', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'yejian:api-cards',
      JSON.stringify([
        {
          id: 'card-gemini',
          name: 'Gemini',
          origin: 'https://generativelanguage.googleapis.com',
          path: '/v1',
          provider: 'custom',
          protocol: 'openai',
          apiKey: '',
          enabled: true,
          models: ['gemini-2.5-pro'],
          presetId: null,
        },
      ])
    )
    localStorage.setItem('yejian:active-api-card', 'card-gemini')
    localStorage.setItem('yejian:model', 'gemini-2.5-pro')
  })
  await page.goto('/')
  const attach = page.getByRole('button', { name: '上传文件' })
  await expect(attach).toBeVisible({ timeout: 30_000 })
  await expect(attach).toBeEnabled()
})

test('官方 DeepSeek 卡：附件按钮提示上传文件', async ({ page }) => {
  await page.goto('/')
  const attach = page.getByRole('button', { name: '上传文件' })
  await expect(attach).toBeVisible({ timeout: 30_000 })
  await expect(attach).toBeEnabled()
})
