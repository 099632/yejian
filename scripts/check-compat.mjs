#!/usr/bin/env node
/**
 * 发布前扫描 dist：找出 Chromium 105 内核上可能直接报错的新 API 或现代 CSS。
 * 只告警、不阻断；配合 src/app/compat.ts 的垫片看缺口。
 */
import { readFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

const ROOT = join(import.meta.dirname, '..')
const DIST = join(ROOT, 'dist')

const PATTERNS = [
  [/randomUUID/, 'crypto.randomUUID（已有 id 兜底，确认调用点）'],
  [/structuredClone/, 'structuredClone（Chromium 98+）'],
  [/Object\.groupBy/, 'Object.groupBy（Chromium 117+）'],
  [/\.findLast\(/, 'Array.findLast（Chromium 97+）'],
  [/\.toSorted\(/, 'Array.toSorted（Chromium 110+，compat.ts 已垫）'],
  [/color-mix\(/, 'CSS color-mix（Chromium 111+）'],
  [/\d+(\.\d+)?dvh/, 'CSS dvh（Chromium 108+）'],
  [/File\.prototype\.text|\.text\(\)/, 'Blob/File.text（Chromium 76+，compat.ts 已垫）'],
]

const walk = async (dir, out = []) => {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(path, out)
    } else if (/\.(js|css)$/.test(entry.name)) {
      out.push(path)
    }
  }
  return out
}

const files = await walk(DIST).catch(() => [])
if (files.length === 0) {
  console.error('dist 不存在或为空，先构建')
  process.exit(1)
}
const hits = []
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  for (const [pattern, label] of PATTERNS) {
    if (pattern.test(text)) {
      hits.push(`${file.replace(ROOT, '')}: ${label}`)
    }
  }
}
if (hits.length === 0) {
  console.log('compat scan: 未发现缺口')
} else {
  console.log(`compat scan: ${hits.length} 处，仅告警：`)
  for (const hit of hits.slice(0, 40)) {
    console.log(`  ${hit}`)
  }
  if (hits.length > 40) {
    console.log(`  ...还有 ${hits.length - 40} 处`)
  }
}
