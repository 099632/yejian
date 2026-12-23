import assert from 'node:assert/strict'
import { zipSync } from 'fflate'
import { readArchive, readEntry } from '../src/services/chat/history/zipReader.ts'

const enc = new TextEncoder()

const fakeFile = (bytes) => {
  const stats = { reads: 0, bytes: 0 }
  return {
    stats,
    size: bytes.length,
    slice(start, end) {
      stats.reads += 1
      stats.bytes += end - start
      const part = bytes.slice(start, end)
      return { arrayBuffer: async () => part.buffer }
    },
  }
}

const findBytes = (haystack, needle) => {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) {
      if (haystack[i + j] !== needle[j]) {
        continue outer
      }
    }
    return i
  }
  return -1
}

// 2MB 图片 × 2 个会话 + 各 200KB 会话 JSON，图片 STORE、JSON DEFLATE
const imageA = new Uint8Array(2 * 1024 * 1024)
const imageB = new Uint8Array(2 * 1024 * 1024)
for (let i = 0; i < imageA.length; i++) {
  imageA[i] = i % 251
}
for (let i = 0; i < imageB.length; i++) {
  imageB[i] = (i * 7 + 13) % 253
}
const longText = '对话内容'.repeat(50_000)
const session = (id) => ({
  id,
  title: id,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
  messages: [],
})

const entries = {
  'manifest.json': [enc.encode('{"export_format_version":3}'), { level: 0 }],
  'chat_sessions/a.json': [
    enc.encode(JSON.stringify({ ...session('a'), text: longText })),
    { level: 6 },
  ],
  'chat_sessions/b.json': [
    enc.encode(JSON.stringify({ ...session('b'), text: longText })),
    { level: 6 },
  ],
  'chat_session_index.json': [
    enc.encode(JSON.stringify({ sessions: [{ id: 'a' }, { id: 'b' }] })),
    { level: 6 },
  ],
  'chat_sessions/a_files/fa_img.png': [imageA, { level: 0 }],
  'chat_sessions/b_files/fb_img.png': [imageB, { level: 0 }],
}
const zip = zipSync(entries, { level: 6 })
const total = Object.values(entries).reduce((sum, [data]) => sum + data.length, 0)
const wanted = (path) => !path.includes('b')

// 1. 未勾选的会话和它的图片完全不读
{
  const file = fakeFile(zip)
  const seen = []
  let plan = null
  for await (const entry of readArchive(file, {
    consume: wanted,
    onPlan: (next) => (plan = next),
  })) {
    seen.push(entry.path)
    await readEntry(entry)
  }
  assert.deepEqual(seen, [
    'manifest.json',
    'chat_sessions/a.json',
    'chat_session_index.json',
    'chat_sessions/a_files/fa_img.png',
  ])
  assert.equal(plan.entries, 4)
  assert.ok(file.stats.bytes < total * 0.75, `read ${file.stats.bytes} of ${total}`)
}

// 2. 关闭图片时，图片字节一次都不读
{
  const file = fakeFile(zip)
  const seen = []
  for await (const entry of readArchive(file, {
    consume: (path) => !path.includes('_files/') && wanted(path),
  })) {
    seen.push(entry.path)
    await readEntry(entry)
  }
  assert.deepEqual(seen, ['manifest.json', 'chat_sessions/a.json', 'chat_session_index.json'])
  assert.ok(
    file.stats.bytes < imageA.length,
    `read ${file.stats.bytes}, one image ${imageA.length}`
  )
}

// 3. 同一个 File 的中央目录只解析一次
{
  const file = fakeFile(zip)
  await readArchive(file, { consume: () => false }).next()
  const afterFirst = file.stats.reads
  // EOCD tail + 整段中央目录 = 2 次；不能再按条目碎片读。
  assert.equal(afterFirst, 2, `目录解析读了 ${afterFirst} 次，应该只有 tail + 整段目录`)
  await readArchive(file, { consume: () => false }).next()
  assert.equal(file.stats.reads, afterFirst, '第二次应命中目录缓存')
}

// 4. 被跳过的图片损坏不报错（取舍）；被读取的图片损坏必须报错
{
  const start = findBytes(zip, imageA.subarray(0, 64))
  assert.ok(start > 0, '应能在 ZIP 里定位图片原文')
  const corrupt = (offset) => {
    const copy = zip.slice()
    copy[offset] ^= 0xff
    return copy
  }
  // 跳过：不读、不校验
  {
    const file = fakeFile(corrupt(start))
    for await (const entry of readArchive(file, {
      consume: (path) => !path.includes('_files/'),
    })) {
      await readEntry(entry)
    }
  }
  // 读取：CRC 失败
  {
    const file = fakeFile(corrupt(start))
    let failed = false
    try {
      for await (const entry of readArchive(file, { consume: wanted })) {
        await readEntry(entry)
      }
    } catch (error) {
      failed = error?.name === 'ArchiveError'
    }
    assert.ok(failed, '被读取的条目损坏时应抛 ArchiveError')
  }
}

// 5. 容错模式：损坏条目只跳过并回调，后续条目仍能继续读（导入抢救场景）
{
  const start = findBytes(zip, imageA.subarray(0, 64))
  assert.ok(start > 0, '应能在 ZIP 里定位图片原文')
  const broken = zip.slice()
  broken[start] ^= 0xff
  const file = fakeFile(broken)
  const errors = []
  const seen = []
  for await (const entry of readArchive(file, {
    tolerant: true,
    onEntryError: (path) => errors.push(path),
  })) {
    try {
      await readEntry(entry)
      seen.push(entry.path)
    } catch (error) {
      seen.push('failed:' + entry.path)
      assert.equal(error?.name, 'ArchiveError')
    }
  }
  assert.deepEqual(errors, [], '结构错误会走 onEntryError；CRC 错误由调用方 catch')
  assert.ok(
    seen.includes('failed:chat_sessions/a_files/fa_img.png'),
    '损坏的图片条目应失败并交给调用方'
  )
  assert.ok(seen.includes('chat_sessions/b_files/fb_img.png'), '损坏条目之后的条目仍应继续读取')
  assert.ok(seen.includes('chat_sessions/a.json'), '会话 JSON 不受影响')
}

console.log('zipReader checks passed')
