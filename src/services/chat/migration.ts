/**
 * 跨浏览器迁移：把备份 ZIP 编码成一段可复制的文本。
 *
 * QQ/微信内置浏览器是独立 WebView，存储和系统浏览器隔离；下载文件又常被拦截。
 * 文字复制通常可用，所以「迁移码」= 前缀 + base64(ZIP)，在另一端粘贴导入即可。
 */
import { exportHistory, exportSingleSession } from './backup.js'

const PREFIX = 'YEJIAN-MIGRATE-1:'

const toBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

const fromBase64 = (text: string): Uint8Array => {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

export type MigrationSource = 'current' | 'all'

/** 生成可复制的迁移文本；source=current 时只包含指定会话（更小更快） */
export const buildMigrationText = async (
  source: MigrationSource,
  sessionId?: string | null
): Promise<{ text: string; bytes: number }> => {
  if (source === 'current') {
    if (!sessionId) {
      throw new Error('no-session')
    }
    const { blob } = await exportSingleSession(sessionId)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    return { text: PREFIX + toBase64(bytes), bytes: bytes.length }
  }
  const { blob } = await exportHistory()
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return { text: PREFIX + toBase64(bytes), bytes: bytes.length }
}

export type MigrationDecodeResult =
  | { ok: true; file: File }
  | { ok: false; reason: 'empty' | 'format' | 'corrupt' }

/** 解析粘贴进来的迁移文本；格式不对/内容损坏时返回原因 */
export const decodeMigrationText = (raw: string): MigrationDecodeResult => {
  const text = raw.replace(/\s+/g, '')
  if (!text) {
    return { ok: false, reason: 'empty' }
  }
  const start = text.indexOf(PREFIX)
  if (start < 0) {
    return { ok: false, reason: 'format' }
  }
  const base64 = text.slice(start + PREFIX.length)
  if (!base64 || !/^[A-Za-z0-9+/=]+$/.test(base64)) {
    return { ok: false, reason: 'corrupt' }
  }
  try {
    const bytes = fromBase64(base64)
    return {
      ok: true,
      file: new File([bytes.slice().buffer as ArrayBuffer], 'yejian-migration.zip', {
        type: 'application/zip',
      }),
    }
  } catch {
    return { ok: false, reason: 'corrupt' }
  }
}
