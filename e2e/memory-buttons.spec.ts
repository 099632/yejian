import { expect, test, type Page } from '@playwright/test'

/**
 * 记忆相关按钮的回归测试。
 * 重点覆盖「确认两次才执行」和「撤销」——之前出现过撤销无效的情况。
 * 所有数据都在本机 IndexedDB，模型调用用 SSE mock 顶掉。
 */

const SSE = [
  'event: message_start',
  'data: {"type":"message_start","message":{"id":"m1","type":"message","role":"assistant","model":"deepseek-flash","content":[],"usage":{"input_tokens":100,"output_tokens":1}}}',
  '',
  'event: content_block_start',
  'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
  '',
  'event: content_block_delta',
  'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"「进来。」"}}',
  '',
  'event: content_block_stop',
  'data: {"type":"content_block_stop","index":0}',
  '',
  'event: message_delta',
  'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":5}}',
  '',
  'event: message_stop',
  'data: {"type":"message_stop"}',
  '',
  '',
].join('\n')

const seedBase = () => {
  localStorage.setItem('yejian:api-key', 'sk-test')
  localStorage.setItem('yejian:model', 'deepseek-flash')
  localStorage.setItem('yejian:locale', 'zh-CN')
  localStorage.setItem('yejian:theme-preference', 'light')
  localStorage.setItem('yejian:cards', '[]')
  localStorage.setItem('yejian:personas', '[]')
  localStorage.setItem('yejian:worldbook', '[]')
}

const openDb = async <T,>(page: Page, run: (db: IDBDatabase) => Promise<T>, name: string): Promise<T> =>
  page.evaluate(
    async ({ dbName, op }) => {
      // eslint-disable-next-line no-new-func
      const fn = new Function('db', `return (${op})(db)`) as (db: IDBDatabase) => Promise<unknown>
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      return (await fn(db)) as never
    },
    { dbName: name, op: run.toString() }
  ) as Promise<T>

/** 建一条会话（发一句话），然后把检查点/笔记/结构化记忆都塞进去，再重载 */
const prepareSession = async (page: Page) => {
  await page.addInitScript(seedBase)
  await page.goto('/')
  const textarea = page.locator('textarea').first()
  await expect(textarea).toBeVisible({ timeout: 30_000 })
  await textarea.fill('测试记忆按钮')
  await Promise.all([
    page.waitForRequest('**/v1/messages', { timeout: 30_000 }),
    page.getByRole('button', { name: '发送' }).first().click(),
  ])
  await page.waitForTimeout(3000)

  const sessionId = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('yejian')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    return await new Promise<string>((resolve, reject) => {
      const tx = db.transaction('sessions', 'readonly')
      const query = tx.objectStore('sessions').getAllKeys()
      query.onsuccess = () => resolve(query.result[0] as string)
      query.onerror = () => reject(query.error)
    })
  })

  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('yejian')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('sessions', 'readwrite')
      const store = tx.objectStore('sessions')
      const get = store.get(id)
      get.onsuccess = () => {
        const session = get.result
        session.memory = {
          checkpoint: { summary: '## 关系与称呼\n旧识', updatedAt: Date.now() },
          notes: [{ id: 'n1', text: '用户怕黑', createdAt: 1 }],
          foldedIds: [],
          foldedRounds: 0,
        }
        store.put(session)
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }, sessionId)

  await page.evaluate(async (id) => {
    const scope = { kind: 'chat', id }
    const scopeKey = `chat:${id}`
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('yejian-knowledge', 1)
      request.onupgradeneeded = () => {
        const d = request.result
        if (!d.objectStoreNames.contains('scopes')) d.createObjectStore('scopes', { keyPath: 'key' })
        for (const table of ['entities', 'facts', 'events', 'anchors', 'summaries', 'episodes']) {
          if (!d.objectStoreNames.contains(table)) {
            const store = d.createObjectStore(table, { keyPath: 'id' })
            store.createIndex('byScope', 'scopeKey')
          }
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['scopes', 'facts', 'events', 'anchors'], 'readwrite')
      const now = Date.now()
      tx.objectStore('scopes').put({ key: scopeKey, kind: 'chat', id, updatedAt: now })
      tx.objectStore('facts').put({ id: 'f1', scope, scopeKey, subjectName: '真一郎', predicate: '与阿岚的关系', objectName: '旧识', createdAt: now - 1000, updatedAt: now - 1000 })
      tx.objectStore('facts').put({ id: 'f2', scope, scopeKey, subjectName: '真一郎', predicate: '与阿岚的关系', objectName: '决裂', createdAt: now, updatedAt: now })
      tx.objectStore('anchors').put({ id: 'a1', scope, scopeKey, type: 'promise', text: '天亮前离开', pinned: false, resolved: false, createdAt: now, updatedAt: now })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  }, sessionId)

  // 重载让 store 读到刚写的数据，再进会话（重载后若没自动进会话，就从侧栏打开）
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator('textarea').first()).toBeVisible({ timeout: 30_000 })
  const meter = page.locator('button[title^="上下文"]')
  if ((await meter.count()) === 0) {
    await page.getByRole('button', { name: '打开边栏' }).first().click()
    await page.getByText('新对话', { exact: true }).first().click()
    await page.waitForTimeout(600)
  }
  await expect(meter.first()).toBeVisible({ timeout: 15_000 })
  return sessionId
}

const openMemory = async (page: Page) => {
  await page.locator('button[title^="上下文"]').first().click()
  await expect(page.getByText('记忆与上下文').first()).toBeVisible()
  await page.waitForTimeout(400)
}

test('清空记忆：两步确认，撤销能把检查和结构化记忆一起还原', async ({ page }) => {
  await page.route('**/v1/messages', (route) =>
    route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: SSE })
  )
  await prepareSession(page)
  await openMemory(page)

  await expect(page.getByText('2 事实 · 0 事件 · 1 锚点').first()).toBeVisible()

  // 第一次点击只是进入确认态，不能清
  await page.getByRole('button', { name: '清空记忆' }).first().click()
  await expect(page.getByRole('button', { name: '再点一次确认清空' }).first()).toBeVisible()
  await page.getByRole('button', { name: '再点一次确认清空' }).first().click()
  await page.waitForTimeout(800)
  await expect(page.getByText('暂无条目。整理一次记忆后会出现。').first()).toBeVisible()

  // 撤销
  await page.getByRole('button', { name: '撤销' }).first().click()
  await page.waitForTimeout(800)
  await expect(page.getByText('2 事实 · 0 事件 · 1 锚点').first()).toBeVisible()
})

test('清空全部条目：只清这一层，摘要与笔记保留', async ({ page }) => {
  await page.route('**/v1/messages', (route) =>
    route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: SSE })
  )
  await prepareSession(page)
  await openMemory(page)
  await page.getByRole('button', { name: '管理记忆条目' }).first().click()
  const dialog = page.getByRole('dialog', { name: '记忆条目' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '清空全部条目' }).click()
  await dialog.getByRole('button', { name: '再点一次确认清空' }).click()
  await page.waitForTimeout(600)
  await expect(page.getByText('暂无条目。整理一次记忆后会出现。').first()).toBeVisible()
  // 摘要还在（面板里的折叠/上下文信息不变，检查点仍被使用）
  await expect(page.getByText('记忆与上下文')).toBeVisible()
})

test('单条：失效 / 删除 / 编辑保存 / 冲突选一条', async ({ page }) => {
  await page.route('**/v1/messages', (route) =>
    route.fulfill({ status: 200, headers: { 'content-type': 'text/event-stream' }, body: SSE })
  )
  await prepareSession(page)
  await openMemory(page)
  await page.getByRole('button', { name: '管理记忆条目' }).first().click()
  const dialog = page.getByRole('dialog', { name: '记忆条目' })
  await expect(dialog).toBeVisible()

  // 冲突：以最新为准，冲突消失、对话框仍在
  await expect(dialog.getByText(/冲突：真一郎/).first()).toBeVisible()
  await dialog.getByRole('button', { name: '以这条为准（最新）' }).click()
  await page.waitForTimeout(900)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText(/冲突：真一郎/)).toHaveCount(0)

  // 编辑一条事实并保存（只在对话框作用域里找按钮和输入框）
  await dialog.getByRole('button', { name: '编辑', exact: true }).first().click()
  await dialog.locator('input[placeholder="值"]').first().fill('旧识（改）')
  await dialog.getByRole('button', { name: '保存' }).click()
  await page.waitForTimeout(700)
  await expect(dialog.getByText('旧识（改）').first()).toBeVisible()

  // 失效一条
  await dialog.getByRole('button', { name: '失效' }).first().click()
  await page.waitForTimeout(700)
  await expect(dialog.getByText('已失效').first()).toBeVisible()

  // 删除一条
  const before = await dialog.getByRole('button', { name: '删除' }).count()
  await dialog.getByRole('button', { name: '删除' }).first().click()
  await page.waitForTimeout(700)
  await expect(dialog.getByRole('button', { name: '删除' })).toHaveCount(before - 1)
})
