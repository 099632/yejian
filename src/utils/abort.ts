/**
 * 中止检查。`AbortSignal.prototype.throwIfAborted` 需要 Chrome 100+，
 * 老 WebView（如 Android 12 上的 Chrome 91）直接调用会抛 TypeError，
 * 而发送前的附件补传正好包在「上传失败」归类里，表现为「一直上传失败、发不出去」。
 */
export const throwIfAborted = (signal: AbortSignal): void => {
  if (!signal.aborted) {
    return
  }
  throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
}
