import { createWorldState, appendWorldLog, setPresent } from '../../core/world/state.js'
import { presentAtLocation } from '../../core/world/schedule.js'
import type { StoryScope } from '../../core/modes/types.js'
import type { WorldSave, WorldState } from '../../core/world/types.js'
import { loadPack, loadSave, saveSave } from './store.js'

const uid = () => `world-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

/** 从上一学年存档继承：保留好感/关系/非剧情 flag，重置主线与时间 */
export const continueWorldSave = async (
  packId: string,
  previousSaveId: string
): Promise<string | null> => {
  const [pack, previous] = await Promise.all([loadPack(packId), loadSave(previousSaveId)])
  if (!pack || !previous) {
    return null
  }
  const saveId = uid()
  const scope: StoryScope = { kind: 'world', id: saveId }
  const created = createWorldState(scope, pack, {
    locationId: pack.locations[0]?.id ?? '',
    role: previous.state.role,
  })
  const flags = Object.fromEntries(
    Object.entries(previous.state.flags).filter(
      ([key]) => !key.startsWith('main.') && !key.startsWith('hook.')
    )
  )
  let state: WorldState = {
    ...created,
    affinity: { ...previous.state.affinity },
    relations: { ...previous.state.relations },
    flags,
    digest: previous.state.digest ? `上一学年回顾：${previous.state.digest}` : '',
    history: previous.state.history.slice(-20),
  }
  state = setPresent(state, presentAtLocation(pack, state, state.locationId))
  state = appendWorldLog(state, {
    kind: 'system',
    text: `【学年】从「${previous.title}」继承：关系与好感保留，主线重新开始。`,
  })
  const now = Date.now()
  const save: WorldSave = {
    id: saveId,
    packId,
    title: pack.title,
    scope,
    state,
    createdAt: now,
    updatedAt: now,
  }
  await saveSave(save)
  return saveId
}
