import type { KnowledgeSnapshot } from '../../core/knowledge/types.js'
import { parseKnowledgeExport } from '../../core/knowledge/normalize.js'
import {
  listKnowledgeScopes,
  loadKnowledgeSnapshot,
  saveKnowledgeSnapshot,
} from '../../core/knowledge/store.js'

/**
 * 整包记忆库导出/导入（全部 scope 一个文件）。
 * 会话 ZIP 备份暂时不塞知识库：按 scope 整包导出最稳，也不会受“导入生成新会话 id”影响。
 */

export type KnowledgeBundle = {
  app: 'yejian'
  kind: 'knowledge-bundle'
  version: 1
  exportedAt: string
  snapshots: KnowledgeSnapshot[]
}

export const collectKnowledgeBundle = async (): Promise<KnowledgeBundle> => {
  const scopes = await listKnowledgeScopes()
  const snapshots: KnowledgeSnapshot[] = []
  for (const scope of scopes) {
    snapshots.push(await loadKnowledgeSnapshot({ kind: scope.kind, id: scope.id }))
  }
  return {
    app: 'yejian',
    kind: 'knowledge-bundle',
    version: 1,
    exportedAt: new Date().toISOString(),
    snapshots,
  }
}

export const exportKnowledgeBundle = async (): Promise<void> => {
  const bundle = await collectKnowledgeBundle()
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `yejian-knowledge-${new Date().toISOString().slice(0, 10)}.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 校验并整包写回；坏条目跳过，返回成功导入的 scope 数 */
export const importKnowledgeBundleData = async (raw: unknown): Promise<number> => {
  if (!raw || typeof raw !== 'object') {
    throw new Error('bundle format')
  }
  const data = raw as Record<string, unknown>
  if (data.kind !== 'knowledge-bundle' || data.version !== 1 || !Array.isArray(data.snapshots)) {
    throw new Error('bundle format')
  }
  let imported = 0
  for (const item of data.snapshots) {
    const parsed = parseKnowledgeExport({ kind: 'knowledge', version: 1, snapshot: item })
    if (!parsed) {
      continue
    }
    await saveKnowledgeSnapshot(parsed)
    imported += 1
  }
  return imported
}

export const importKnowledgeBundle = async (file: File): Promise<number> =>
  importKnowledgeBundleData(JSON.parse(await file.text()))
