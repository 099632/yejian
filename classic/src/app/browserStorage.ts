// 同一浏览器可能让多个 file: 页面共用存储。保持两版的设置、凭据和备份分开。
// 不修改浏览器全局对象。通过 Rspack ProvidePlugin 提供给使用 localStorage 的模块。
const prefix = location.protocol === 'file:' ? 'yejian-file-classic/' : ''
const names = () => Object.keys(globalThis.localStorage).filter((name) => name.startsWith(prefix))

export const browserStorage: Storage = {
  get length() {
    return prefix ? names().length : globalThis.localStorage.length
  },
  key(index) {
    return prefix ? names()[index]?.slice(prefix.length) ?? null : globalThis.localStorage.key(index)
  },
  getItem(key) {
    return globalThis.localStorage.getItem(prefix + key)
  },
  setItem(key, value) {
    globalThis.localStorage.setItem(prefix + key, value)
  },
  removeItem(key) {
    globalThis.localStorage.removeItem(prefix + key)
  },
  clear() {
    for (const name of names()) {
      globalThis.localStorage.removeItem(name)
    }
  },
}
