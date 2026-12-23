import { expect, test } from '@playwright/test'

/** 回归：世界库 / 世界详情的滚动容器要受父容器高度约束，不能把整页撑高后裁掉 */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('yejian:api-key', 'sk-test')
    localStorage.setItem('yejian:model', 'deepseek-flash')
    localStorage.setItem('yejian:locale', 'zh-CN')
    localStorage.setItem('yejian:cards', '[]')
    localStorage.setItem('yejian:personas', '[]')
    localStorage.setItem('yejian:worldbook', '[]')
    localStorage.setItem('yejian:dev-modes', 'true')
    localStorage.setItem('yejian:default-mode', 'world')
  })
})

const seedPacks = async (page: import('@playwright/test').Page) => {
  await page.evaluate(async () => {
    const pack = await fetch('./worlds/starlight-academy.world.json').then((response) => response.json())
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('yejian-world', 1)
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains('packs')) {
          database.createObjectStore('packs', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('saves')) {
          const saves = database.createObjectStore('saves', { keyPath: 'id' })
          saves.createIndex('byPack', 'packId')
          saves.createIndex('byUpdated', 'updatedAt')
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction('packs', 'readwrite')
    for (let index = 0; index < 18; index += 1) {
      const clone = { ...pack, id: `scroll-test-${index}`, title: `滚动测试世界 ${index}` }
      tx.objectStore('packs').put({
        id: clone.id,
        pack: clone,
        importedAt: Date.now(),
        updatedAt: Date.now(),
      })
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  })
}

test('世界库列表可以滚动到底部', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
  await seedPacks(page)
  await page.locator('textarea').first().fill('进入世界库')
  await page.getByRole('button', { name: '发送' }).first().click()
  const body = page.getByTestId('world-library-body')
  await expect(body).toBeVisible()
  await expect
    .poll(() => body.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBeGreaterThan(20)
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  await expect(page.getByText('滚动测试世界 0', { exact: true })).toBeVisible()
})

test('世界包详情可以滚动到底部', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
  await seedPacks(page)
  await page.locator('textarea').first().fill('进入世界库')
  await page.getByRole('button', { name: '发送' }).first().click()
  await expect(page.getByTestId('world-library-body')).toBeVisible()
  await page.getByRole('button', { name: '详情' }).first().click()
  const body = page.getByTestId('world-detail-body')
  await expect(body).toBeVisible()
  await expect
    .poll(() => body.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBeGreaterThan(20)
  await body.evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  const scrolled = await body.evaluate((element) => element.scrollTop > 0)
  expect(scrolled).toBe(true)
})
