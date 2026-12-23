import { restoreCheckpoint } from '../../core/world/state.js'
import type { WorldSave } from '../../core/world/types.js'
import { loadSave, saveSave } from './store.js'

export type ForkResult = { id: string; title: string }

/**
 * 从某一拍的快照开一条 IF 线：复制存档状态到新存档，长新枝，不动原线。
 * 用 logLength 定位快照：同一拍里手动推进时间也会留下快照，turn 可能重复。
 */
export const forkSaveFromTurn = async (
  saveId: string,
  logLength: number
): Promise<ForkResult | null> => {
  const save = await loadSave(saveId)
  if (!save) {
    return null
  }
  const checkpoint = (save.state.checkpoints ?? []).find((item) => item.logLength === logLength)
  if (!checkpoint) {
    return null
  }
  const id = `world-if-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  const scope = { kind: 'world' as const, id }
  const next: WorldSave = {
    ...save,
    id,
    title: `IF · ${save.title}`,
    scope,
    state: { ...restoreCheckpoint(save.state, checkpoint), scope },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
  await saveSave(next)
  return { id, title: next.title }
}
