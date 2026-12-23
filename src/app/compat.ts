/**
 * 老 WebView 兼容垫片：构建目标是 Chromium 105，但 APK/WebView 可能更旧。
 * 这里只补运行时会直接抛错的标准方法，不改业务语义。
 *
 * 这里兜底 Blob/File.text / arrayBuffer / Array.flat，以及常用的 trimStart/End；
 * CSS 的 color-mix / 100dvh 已在样式里写回退色/变量，扫描脚本见 scripts/check-compat.mjs。
 */
const define = (target: object, name: string, value: unknown) => {
  if (name in target) {
    return
  }
  Object.defineProperty(target, name, { value, configurable: true, writable: true })
}

const relativeIndex = (length: number, index: number) => {
  const offset = Math.trunc(index) || 0
  return offset < 0 ? length + offset : offset
}

define(Object, 'hasOwn', (object: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(object, key)
)

define(Array.prototype, 'at', function at(this: unknown[], index: number) {
  const position = relativeIndex(this.length, index)
  return position < 0 || position >= this.length ? undefined : this[position]
})

define(String.prototype, 'at', function at(this: string, index: number) {
  const text = String(this)
  const position = relativeIndex(text.length, index)
  return position < 0 || position >= text.length ? undefined : text[position]
})

define(Array.prototype, 'toReversed', function toReversed(this: unknown[]) {
  return this.slice().reverse()
})

// 历史导入用 toSorted（toLocal.ts）；Chromium 110 之前没有。
define(
  Array.prototype,
  'toSorted',
  function toSorted(this: unknown[], compare?: (a: unknown, b: unknown) => number) {
    return this.slice().sort(compare)
  }
)

// 卡片变量替换、检查点 prompt 用 replaceAll（Chromium 85 之前没有）；
// 只在缺失时补，现代内核保持原生实现不变。
define(
  String.prototype,
  'replaceAll',
  function replaceAll(
    this: string,
    pattern: string | RegExp,
    replacement: string | ((...args: unknown[]) => string)
  ) {
    const text = String(this)
    if (pattern instanceof RegExp) {
      if (!pattern.global) {
        throw new TypeError('replaceAll must be called with a global RegExp')
      }
      return text.replace(pattern, replacement as string)
    }
    if (typeof replacement === 'function') {
      const escaped = String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return text.replace(new RegExp(escaped, 'g'), replacement as (...args: unknown[]) => string)
    }
    return text.split(String(pattern)).join(String(replacement))
  }
)

if (typeof Object.fromEntries !== 'function') {
  define(Object, 'fromEntries', (entries: Iterable<readonly [PropertyKey, unknown]>) => {
    const result: Record<PropertyKey, unknown> = {}
    for (const pair of entries as Iterable<[PropertyKey, unknown]>) {
      result[pair[0]] = pair[1]
    }
    return result
  })
}

// 发送前附件补传用 throwIfAborted；Chromium 100 之前没有，直接调用会 TypeError。
define(AbortSignal.prototype, 'throwIfAborted', function throwIfAborted(this: AbortSignal) {
  if (this.aborted) {
    throw (
      (this as { reason?: unknown }).reason ??
      new DOMException('The operation was aborted.', 'AbortError')
    )
  }
})

if (typeof Promise.allSettled !== 'function') {
  define(Promise, 'allSettled', (items: Iterable<unknown>) =>
    Promise.all(
      Array.from(items, (item) =>
        Promise.resolve(item).then(
          (value) => ({ status: 'fulfilled', value }),
          (reason) => ({ status: 'rejected', reason })
        )
      )
    )
  )
}

// Chromium 76 之前没有 Blob.prototype.text / arrayBuffer；导入卡/世界书/设置、读 ZIP 条目会直接抛错。
const readBlob = (blob: Blob, as: 'text' | 'arrayBuffer'): Promise<string | ArrayBuffer> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string | ArrayBuffer)
    reader.onerror = () => reject(reader.error ?? new Error('read failed'))
    if (as === 'text') {
      reader.readAsText(blob)
    } else {
      reader.readAsArrayBuffer(blob)
    }
  })

define(Blob.prototype, 'text', function text(this: Blob) {
  return readBlob(this, 'text') as Promise<string>
})

define(Blob.prototype, 'arrayBuffer', function arrayBuffer(this: Blob) {
  return readBlob(this, 'arrayBuffer') as Promise<ArrayBuffer>
})

// Chromium 69 之前没有 Array.flat / flatMap；少数数据整理用得到。
define(Array.prototype, 'flat', function flat(this: unknown[], depth = 1) {
  const flatten = (items: unknown[], level: number): unknown[] =>
    items.flatMap((item) => (level > 0 && Array.isArray(item) ? flatten(item, level - 1) : item))
  return flatten(this, Math.max(0, Math.trunc(depth) || 0))
})

define(Array.prototype, 'flatMap', function flatMap<
  T,
  U,
>(this: T[], callback: (value: T, index: number, array: T[]) => U | U[]) {
  return this.reduce<U[]>((result, value, index, array) => {
    result.push(...(callback(value, index, array) as U[]))
    return result
  }, [])
})

define(String.prototype, 'trimStart', function trimStart(this: string) {
  return String(this).replace(/^\s+/, '')
})

define(String.prototype, 'trimEnd', function trimEnd(this: string) {
  return String(this).replace(/\s+$/, '')
})

export {}
