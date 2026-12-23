import type { StoryScope } from '../../core/modes/types.js'
import type { Session } from '../chat/types.js'

/** 会话对应的记忆库 scope：漫游绑存档、执笔绑作品，其余按会话 */
export const knowledgeScopeForSession = (session: Session): StoryScope => {
  if (session.mode === 'world' && session.worldSaveId) {
    return { kind: 'world', id: session.worldSaveId }
  }
  if (session.mode === 'write' && session.writeProjectId) {
    return { kind: 'project', id: session.writeProjectId }
  }
  return { kind: 'chat', id: session.id }
}
