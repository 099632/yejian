/**
 * 老 WebView 兼容垫片：构建目标是 Chromium 105，但 APK/WebView 可能更旧。
 * 这里只补运行时会直接抛错的标准方法，不改业务语义。
 *
 * TODO(兼容): 还有一批 Chrome 76+ 的 API 没兜底（Blob/File.text、arrayBuffer、Array.flat），
 * 以及 CSS 的 color-mix / 100dvh 需要回退。缺口与处理顺序见
 * docs/兼容性-加固待办-2026-11-17.md，暂不实施。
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
define(Array.prototype, 'toSorted', function toSorted(this: unknown[], compare?: (a: unknown, b: unknown) => number) {
  return this.slice().sort(compare)
})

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

export {}
