import type { StoryScope } from '../../core/modes/types.js'
import { formatKnowledgeHits, searchKnowledge } from '../../core/knowledge/query.js'
import { loadKnowledgeSnapshot } from '../../core/knowledge/store.js'

/** 从知识库取和当前输入相关的一段；失败返回空串，不阻塞生成 */
export const retrieveKnowledge = async (
  scope: StoryScope,
  query: string,
  options: { limit?: number; maxChars?: number } = {}
): Promise<string> => {
  try {
    const snapshot = await loadKnowledgeSnapshot(scope)
    if (snapshot.facts.length + snapshot.events.length + snapshot.anchors.length === 0) {
      return ''
    }
    const hits = searchKnowledge(snapshot, {
      scope,
      text: query,
      activeOnly: true,
      limit: options.limit ?? 8,
    })
    return formatKnowledgeHits(hits, options.maxChars ?? 900)
  } catch {
    return ''
  }
}
