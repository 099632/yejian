/**
 * 校验 APK 壳注入的下载桥（MainActivity.DOWNLOAD_BRIDGE_SCRIPT）：
 * 从 Java 源码里取出脚本，在假 DOM / 假 YeJianAndroid 上跑，确认
 * 1) <a download> 的 blob 链接被拦下、不再触发原 click；
 * 2) 分块写入的字节与源文件完全一致（含非 3 字节对齐的尾块）；
 * 3) 完成后调用 endDownload。
 *
 * 运行：node scripts/test-apk-bridge.mjs（或 ./scripts/run.sh test:bridge）
 */
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const java = readFileSync(resolve(root, 'android-apk/java/com/yejian/app/MainActivity.java'), 'utf8')
const match = java.match(/DOWNLOAD_BRIDGE_SCRIPT = """\n([\s\S]*?)""";/)
if (!match) {
  console.error('FAIL: 找不到 DOWNLOAD_BRIDGE_SCRIPT')
  process.exit(1)
}
const script = match[1]
  .split('\n')
  .map((line) => line.replace(/^ {8}/, ''))
  .join('\n')

let failures = 0
const check = (label, ok, detail = '') => {
  if (ok) {
    console.log(`ok   ${label}`)
  } else {
    failures += 1
    console.error(`FAIL ${label} ${detail}`)
  }
}

const runCase = async (size) => {
  const payload = Buffer.alloc(size)
  for (let i = 0; i < size; i += 1) payload[i] = (i * 37 + 11) & 0xff
  const expectedSha = createHash('sha256').update(payload).digest('hex')

  const chunks = []
  let name = ''
  let finished = false
  let aborted = false
  let originalClick = false

  class Anchor {
    constructor() {
      this.href = ''
      this._attrs = {}
    }
    getAttribute(key) {
      return this._attrs[key] ?? null
    }
    setAttribute(key, value) {
      this._attrs[key] = String(value)
    }
    click() {
      originalClick = true
    }
  }

  globalThis.HTMLAnchorElement = Anchor
  globalThis.document = {
    addEventListener() {},
    createElement: () => new Anchor(),
  }
  globalThis.window = globalThis
  globalThis.YeJianAndroid = {
    beginDownload(value) {
      name = value
      return 7
    },
    writeChunk(_token, base64) {
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
      chunks.push(bytes)
      return true
    },
    abortDownload() {
      aborted = true
    },
    endDownload() {
      finished = true
    },
  }
  const blob = new Blob([payload])
  globalThis.fetch = async () => ({ blob: async () => blob })

  // 每个用例重新注入；真实环境里脚本只装一次。
  delete globalThis.__yejianSaveInstalled
  delete globalThis.__yejianSaveBlob
  new Function(script)()

  const anchor = new Anchor()
  anchor.href = 'blob:https://example.com/test'
  anchor.setAttribute('download', '夜笺-完整备份.zip')
  anchor.click()

  const deadline = Date.now() + 15_000
  while (!finished && Date.now() < deadline) {
    await new Promise((done) => setTimeout(done, 20))
  }

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  const sha = createHash('sha256').update(merged).digest('hex')

  check(`size=${size} 完成`, finished && !aborted)
  check(`size=${size} 字节一致`, total === size, `got ${total}`)
  check(`size=${size} 哈希一致`, sha === expectedSha)
  check(`size=${size} 拦截原 click`, originalClick === false)
  check(`size=${size} 文件名透传`, name === '夜笺-完整备份.zip', name)
}

await runCase(0)
await runCase(1)
await runCase(3 * 1024 * 1024)
await runCase(3 * 1024 * 1024 + 1)
await runCase(7 * 1024 * 1024 + 17)

if (failures > 0) {
  console.error(`\n${failures} 项失败`)
  process.exit(1)
}
console.log('\n全部通过')
