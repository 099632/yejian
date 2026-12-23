import { expect, test, type Page } from '@playwright/test'

/**
 * 文游回归：
 * 1) 生成中不能再「静默吞掉第二句」——发送键变停止键，输入框文字保留；
 * 2) 生活优先不自动推进主线（开学夜那拍也不会写 main.1）；
 * 3) 「去上魔咒课」真的走进教室，而不是继续停在大礼堂被主线拖着走。
 */

const sse = (text: string) =>
  [
    'event: message_start',
    'data: {"type":"message_start","message":{"id":"m","type":"message","role":"assistant","model":"deepseek-flash","content":[],"usage":{"input_tokens":1000,"output_tokens":1}}}',
    '',
    'event: content_block_start',
    'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
    '',
    'event: content_block_delta',
    `data: ${JSON.stringify({
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    })}`,
    '',
    'event: content_block_stop',
    'data: {"type":"content_block_stop","index":0}',
    '',
    'event: message_delta',
    'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":60}}',
    '',
    'event: message_stop',
    'data: {"type":"message_stop"}',
    '',
    '',
  ].join('\n')

const seedWorld = async (page: Page) => {
  await page.evaluate(async () => {
    const raw = await fetch('./worlds/starlight-academy.world.json').then((response) => response.json())
    const pack = {
      ...raw,
      id: 'e2e-world',
      title: 'E2E 测试世界',
    }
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
    tx.objectStore('packs').put({
      id: pack.id,
      pack,
      importedAt: Date.now(),
      updatedAt: Date.now(),
    })
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  })
}

const openWorldSave = async (page: Page) => {
  await page.goto('/')
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
  await seedWorld(page)
  await page.locator('textarea').first().fill('进入世界库')
  await page.getByRole('button', { name: '发送' }).first().click()
  const body = page.getByTestId('world-library-body')
  await expect(body).toBeVisible()
  const start = page.getByRole('button', { name: '开始新的一局' }).first()
  await expect(start).toBeVisible({ timeout: 30_000 })
  await start.click()
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
}

const readSession = async (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('yejian')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return new Promise<
      Array<{ mode: string; messages: Array<{ role: string; status?: string; chars: number }> }>
    >((resolve) => {
      const tx = db.transaction('sessions', 'readonly')
      const request = tx.objectStore('sessions').getAll()
      request.onsuccess = () =>
        resolve(
          (
            request.result as Array<{
              mode: string
              messages: Array<{
                role: string
                status?: string
                content?: string
                blocks?: unknown[]
              }>
            }>
          ).map((session) => ({
            mode: session.mode,
            messages: session.messages.map((message) => ({
              role: message.role,
              status: message.status,
              chars:
                message.role === 'assistant'
                  ? (message.blocks ?? [])
                      .map((block) => String((block as { text?: string }).text ?? ''))
                      .join('').length
                  : (message.content ?? '').length,
            })),
          }))
        )
      request.onerror = () => resolve([])
    })
  })

const readWorldSave = async (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('yejian-world')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    type Save = {
      state: {
        locationId: string
        flags: Record<string, unknown>
        log: Array<{ kind: string; text: string }>
      }
    }
    return new Promise<Save[]>((resolve) => {
      const tx = db.transaction('saves', 'readonly')
      const request = tx.objectStore('saves').getAll()
      request.onsuccess = () => resolve(request.result as Save[])
      request.onerror = () => resolve([])
    })
  })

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

test('生成中输入第二句：文字保留，发送键变停止；停止后仍能继续发', async ({ page }) => {
  let calls = 0
  await page.route('**/v1/messages', async (route) => {
    calls += 1
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: sse('伊芙琳示范了回声咒，窗边的玻璃珠开始轻轻震动。'),
    })
  })
  await openWorldSave(page)
  const textarea = page.locator('textarea').first()
  await textarea.fill('我去上魔咒课。')
  await page.getByRole('button', { name: '发送' }).first().click()

  // 生成中：发送键必须变成停止键，避免第二次提交
  await expect(page.getByRole('button', { name: '停止' }).first()).toBeVisible({ timeout: 10_000 })
  await textarea.fill('那我坐下喝苹果汁。')
  await expect(textarea).toHaveValue('那我坐下喝苹果汁。')

  // 等这一拍结束：草稿还在，可以正常发第二句
  await expect(page.getByRole('button', { name: '停止' }).first()).toBeHidden({ timeout: 15_000 })
  await expect(textarea).toHaveValue('那我坐下喝苹果汁。')
  await page.getByRole('button', { name: '发送' }).first().click()
  await expect.poll(() => calls, { timeout: 15_000 }).toBe(2)
  await expect(page.getByRole('button', { name: '停止' }).first()).toBeHidden({ timeout: 15_000 })

  const session = (await readSession(page)).find((item) => item.mode === 'world')
  const users = session?.messages.filter((message) => message.role === 'user') ?? []
  expect(users).toHaveLength(2)
  expect(users.map((message) => message.chars)).toEqual([7, 9])
})

test('生活优先：开场两拍不自动推进主线；说上课会走进教室', async ({ page }) => {
  let calls = 0
  await page.route('**/v1/messages', async (route) => {
    calls += 1
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: sse('长桌上的苹果汁还冒着热气，旁边有人笑着跟你打招呼。'),
    })
  })
  await openWorldSave(page)
  const textarea = page.locator('textarea').first()
  // 第 1 拍：早上 → 下午；第 2 拍：下午 → 傍晚，正好是旧版会触发 main-01 的开学夜时段
  await textarea.fill('我在长桌边坐下。')
  await page.getByRole('button', { name: '发送' }).first().click()
  await expect.poll(() => calls, { timeout: 15_000 }).toBe(1)
  await expect(page.getByRole('button', { name: '停止' }).first()).toBeHidden({ timeout: 15_000 })
  await textarea.fill('我吃点东西。')
  await page.getByRole('button', { name: '发送' }).first().click()
  await expect.poll(() => calls, { timeout: 15_000 }).toBe(2)
  await expect(page.getByRole('button', { name: '停止' }).first()).toBeHidden({ timeout: 15_000 })

  const save = (await readWorldSave(page))[0]
  expect(save.state.flags['main.1']).toBeUndefined()
  expect(save.state.flags['hook.main-01-letter']).toBeUndefined()
  // 非主线的日常事件仍可出现，但单拍最多一个
  const eventLines = save.state.log.filter(
    (entry) => entry.kind === 'system' && entry.text.startsWith('【事件】')
  )
  expect(eventLines.length).toBeLessThanOrEqual(1)

  // 课程匹配：说去上魔咒课要真的换到教室
  await textarea.fill('我去上魔咒课。')
  await page.getByRole('button', { name: '发送' }).first().click()
  await expect.poll(() => calls, { timeout: 15_000 }).toBe(3)
  await expect(page.getByRole('button', { name: '停止' }).first()).toBeHidden({ timeout: 15_000 })
  const after = (await readWorldSave(page))[0]
  expect(after.state.locationId).toBe('charms-class')
})
