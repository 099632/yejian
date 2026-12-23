import { create } from 'zustand'
import {
  advanceWorldTime,
  appendWorldLog,
  createWorldState,
  moveToLocation,
  setPresent,
  snapshotCheckpoint,
  worldClockLabel,
} from '../../core/world/state.js'
import { presentAtLocation } from '../../core/world/schedule.js'
import { validateWorldPack } from '../../core/world/pack.js'
import type { StoryScope } from '../../core/modes/types.js'
import type { WorldPack, WorldSave, WorldSaveSettings, WorldState } from '../../core/world/types.js'
import { retrieveKnowledge } from '../knowledge/retrieve.js'
import { extractKnowledgeFromText } from '../knowledge/extract.js'
import { deleteKnowledgeScope } from '../../core/knowledge/store.js'
import { useSettings } from '../settings.js'
import { buildPersonaPrompt, loadPersonas } from '../personas.js'
import { runStreamText } from '../ai/streamText.js'
import { directTurn } from './director.js'
import { buildWorldPrompt, buildWorldUserMessage } from './prompt.js'
import { applyEffect, formatTriggeredHooks } from '../../core/world/hooks.js'
import {
  deletePack,
  deleteSave,
  listPacks,
  listSaves,
  loadPack,
  loadSave,
  savePack,
  saveSave,
  type StoredWorldPack,
} from './store.js'

type WorldUiState = {
  packs: StoredWorldPack[]
  saves: WorldSave[]
  activeSaveId: string | null
  pack: WorldPack | null
  world: WorldState | null
  /** 这一局存档自己的输出设置（跟着书走）；未设置时回退全局默认 */
  settings: WorldSaveSettings | null
  draft: string
  streaming: boolean
  error: string | null
  /** 最近一轮叙述的 usage，给模式会话挂到消息上 */
  lastUsage?: import('../api/types.js').MessageUsage

  loadList: () => Promise<void>
  importPack: (raw: unknown) => Promise<{ ok: boolean; errors: string[] }>
  startSave: (packId: string) => Promise<string | null>
  openSave: (saveId: string) => Promise<void>
  closeSave: () => void
  setSaveSettings: (saveId: string, patch: WorldSaveSettings) => Promise<void>
  send: (input: string, overrides?: WorldSaveSettings) => Promise<void>
  /** 停掉正在生成的这一拍；已生成的部分会作为叙述保留 */
  stop: () => void
  /** 手动推进时间（一个时段 / 一天），只改状态，不生成叙述 */
  advanceTime: (kind: 'slot' | 'day') => Promise<void>
  /** 手动移动地点，只改状态，不生成叙述 */
  moveTo: (locationId: string) => Promise<void>
  /** 执行世界包里的活动：结算 effects、推进时间、写日志（不调用模型） */
  startActivity: (activityId: string) => Promise<void>
  /** 用模型把最近日志压成世界摘要；手动按钮和自动触发共用 */
  summarizeWorld: () => Promise<void>
  updatePack: (packId: string, patch: Partial<WorldPack>) => Promise<void>
  renamePack: (packId: string, title: string) => Promise<void>
  duplicatePack: (packId: string) => Promise<void>
  removePack: (packId: string) => Promise<void>
  removeSave: (saveId: string) => Promise<void>
  clearError: () => void
}

const scopeOf = (saveId: string): StoryScope => ({ kind: 'world', id: saveId })

/** 当前这一拍的取消器；只允许一个生成任务 */
let turnController: AbortController | null = null

export const useWorldStore = create<WorldUiState>((set, get) => ({
  packs: [],
  saves: [],
  activeSaveId: null,
  pack: null,
  world: null,
  settings: null,
  draft: '',
  streaming: false,
  error: null,
  lastUsage: undefined,

  loadList: async () => {
    try {
      const [packs, saves] = await Promise.all([listPacks(), listSaves()])
      set({ packs, saves })
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error) })
    }
  },

  importPack: async (raw) => {
    const validation = validateWorldPack(raw)
    if (!validation.ok || !validation.pack) {
      return { ok: false, errors: validation.errors }
    }
    try {
      await savePack(validation.pack)
      await get().loadList()
      return { ok: true, errors: [] }
    } catch (error) {
      return { ok: false, errors: [error instanceof Error ? error.message : String(error)] }
    }
  },

  startSave: async (packId) => {
    const pack = await loadPack(packId)
    if (!pack) {
      set({ error: '世界包不存在' })
      return null
    }
    const saveId = `world-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    const scope = scopeOf(saveId)
    const created = createWorldState(scope, pack, { locationId: pack.locations[0]?.id ?? '' })
    const world = setPresent(created, presentAtLocation(pack, created, created.locationId))
    const now = Date.now()
    const save: WorldSave = {
      id: saveId,
      packId,
      title: pack.title,
      scope,
      state: world,
      createdAt: now,
      updatedAt: now,
    }
    await saveSave(save)
    set({
      activeSaveId: saveId,
      pack,
      world,
      settings: save.settings ?? null,
      draft: '',
      error: null,
    })
    await get().loadList()
    return saveId
  },

  openSave: async (saveId) => {
    const save = await loadSave(saveId)
    if (!save) {
      set({ error: '存档不存在' })
      return
    }
    const pack = await loadPack(save.packId)
    if (!pack) {
      set({ error: '世界包已删除，无法继续这局' })
      return
    }
    set({
      activeSaveId: saveId,
      pack,
      world: save.state,
      settings: save.settings ?? null,
      draft: '',
      error: null,
    })
  },

  closeSave: () =>
    set({
      activeSaveId: null,
      pack: null,
      world: null,
      settings: null,
      draft: '',
      error: null,
    }),

  /** 改这一局的输出设置：写回存档，下次打开同一局/同一本书还在 */
  setSaveSettings: async (saveId, patch) => {
    const save = await loadSave(saveId)
    if (!save) {
      return
    }
    const next: WorldSave = {
      ...save,
      settings: { ...(save.settings ?? {}), ...patch },
      updatedAt: Date.now(),
    }
    await saveSave(next)
    if (get().activeSaveId === saveId) {
      set({ settings: next.settings ?? null })
    }
    await get().loadList()
  },

  send: async (input, overrides) => {
    const { pack, world, streaming } = get()
    if (!pack || !world || streaming || !input.trim()) {
      return
    }
    const savedSettings: WorldSaveSettings = {
      ...(get().settings ?? {}),
      ...(overrides ?? {}),
    }
    const worldSettings = useSettings.getState().world
    const focus = savedSettings.storyFocus ?? worldSettings.storyFocus
    const controller = new AbortController()
    turnController = controller
    set({ streaming: true, draft: '', error: null })
    try {
      const directed = directTurn(world, pack, input.trim(), {
        advance: savedSettings.autoAdvance !== false,
        focus,
      })
      const knowledge = await retrieveKnowledge(scopeOf(world.scope.id), input, {
        limit: 8,
        maxChars: 900,
      })
      const persona = (() => {
        const activeId = useSettings.getState().roleplay.activePersonaId
        return activeId ? loadPersonas().find((item) => item.id === activeId) : undefined
      })()
      const system = buildWorldPrompt({
        pack,
        state: directed.state,
        knowledge,
        input: input.trim(),
        style: savedSettings.outputStyle ?? worldSettings.outputStyle,
        length: savedSettings.length ?? worldSettings.length,
        focus,
        playerName: persona?.name && persona.name !== '我' ? persona.name : undefined,
        playerPersona: persona ? buildPersonaPrompt(persona) : undefined,
      })
      const hookText =
        directed.hooks.length > 0 ? `【本拍触发】\n${formatTriggeredHooks(directed.hooks)}` : ''
      let text = ''
      let aborted = false
      try {
        const result = await runStreamText({
          system,
          user: [buildWorldUserMessage(input), hookText].filter(Boolean).join('\n\n'),
          signal: controller.signal,
          onDelta: (delta) => set((state) => ({ draft: state.draft + delta })),
          maxTokens: 4096,
        })
        text = result.text
        set({ lastUsage: result.usage })
      } catch (error) {
        if (!controller.signal.aborted) {
          throw error
        }
        // 玩家点了停止：已经流出来的半截叙述照样落库，不白写
        aborted = true
      }
      const narration = (text || get().draft).trim()
      if (!narration) {
        set({ streaming: false, draft: '', error: null })
        return
      }
      let nextWorld = {
        ...directed.state,
        ...(directed.hooks.some((hook) => (hook.quickActions?.length ?? 0) > 0)
          ? { quickActions: directed.hooks.flatMap((hook) => hook.quickActions ?? []).slice(0, 5) }
          : {}),
      }
      for (const hook of directed.hooks) {
        nextWorld = appendWorldLog(nextWorld, { kind: 'system', text: `【事件】${hook.title}` })
      }
      nextWorld = appendWorldLog(nextWorld, {
        kind: 'npc',
        text: narration,
      })
      if (aborted) {
        nextWorld = appendWorldLog(nextWorld, { kind: 'system', text: '（这一拍被玩家停下）' })
      }
      nextWorld = {
        ...nextWorld,
        checkpoints: [...(nextWorld.checkpoints ?? []), snapshotCheckpoint(nextWorld)].slice(-40),
      }
      const existing = await loadSave(world.scope.id)
      const save: WorldSave = {
        id: world.scope.id,
        packId: pack.id,
        title: pack.title,
        scope: world.scope,
        state: nextWorld,
        settings: savedSettings,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      }
      await saveSave(save)
      set({ world: nextWorld, draft: '', streaming: false, error: null })
      await get().loadList()
      const lastDigestAt = Number(nextWorld.flags['digest.logLength'] ?? 0)
      if (nextWorld.log.length - (Number.isFinite(lastDigestAt) ? lastDigestAt : 0) >= 40) {
        void get().summarizeWorld()
      }
    } catch (error) {
      set({
        streaming: false,
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      if (turnController === controller) {
        turnController = null
      }
      set((state) => (state.streaming ? { streaming: false } : state))
    }
  },

  stop: () => {
    turnController?.abort()
  },

  advanceTime: async (kind) => {
    const { pack, world, settings } = get()
    if (!pack || !world) {
      return
    }
    const advanced =
      kind === 'day' ? { ...world, day: world.day + 1 } : advanceWorldTime(world, pack)
    const next = setPresent(advanced, presentAtLocation(pack, advanced, advanced.locationId))
    const appended = appendWorldLog(next, {
      kind: 'system',
      text: `【时间】${worldClockLabel(next, (id) => pack.locations.find((l) => l.id === id)?.name)}`,
    })
    const logged = {
      ...appended,
      checkpoints: [...(appended.checkpoints ?? []), snapshotCheckpoint(appended)].slice(-40),
    }
    const existing = await loadSave(logged.scope.id)
    await saveSave({
      id: logged.scope.id,
      packId: pack.id,
      title: pack.title,
      scope: logged.scope,
      state: logged,
      settings: settings ?? undefined,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    })
    set({ world: logged })
    await get().loadList()
  },

  moveTo: async (locationId) => {
    const { pack, world, settings } = get()
    if (!pack || !world || !locationId || locationId === world.locationId) {
      return
    }
    const moved = setPresent(
      moveToLocation(world, locationId),
      presentAtLocation(pack, world, locationId)
    )
    const place = pack.locations.find((location) => location.id === locationId)?.name ?? locationId
    const appended = appendWorldLog(moved, { kind: 'system', text: `【移动】来到${place}` })
    const logged = {
      ...appended,
      checkpoints: [...(appended.checkpoints ?? []), snapshotCheckpoint(appended)].slice(-40),
    }
    const existing = await loadSave(logged.scope.id)
    await saveSave({
      id: logged.scope.id,
      packId: pack.id,
      title: pack.title,
      scope: logged.scope,
      state: logged,
      settings: settings ?? undefined,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    })
    set({ world: logged })
    await get().loadList()
  },

  startActivity: async (activityId) => {
    const { pack, world, settings } = get()
    if (!pack || !world) {
      return
    }
    const activity = (pack.activities ?? []).find((item) => item.id === activityId)
    if (!activity) {
      return
    }
    let next = world
    for (const effect of activity.effects ?? []) {
      next = applyEffect(next, effect)
    }
    next = advanceWorldTime(next, pack)
    next = setPresent(next, presentAtLocation(pack, next, next.locationId))
    next = appendWorldLog(next, { kind: 'system', text: `【活动】${activity.title}` })
    if (activity.narrative?.staticText?.trim()) {
      next = appendWorldLog(next, { kind: 'npc', text: activity.narrative.staticText.trim() })
    }
    next = {
      ...next,
      checkpoints: [...(next.checkpoints ?? []), snapshotCheckpoint(next)].slice(-40),
    }
    const existing = await loadSave(next.scope.id)
    await saveSave({
      id: next.scope.id,
      packId: pack.id,
      title: pack.title,
      scope: next.scope,
      state: next,
      settings: settings ?? undefined,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    })
    set({ world: next })
    await get().loadList()
  },

  summarizeWorld: async () => {
    const { pack, world, settings } = get()
    if (!pack || !world || world.log.length === 0) {
      return
    }
    const recent = world.log
      .slice(-40)
      .map((entry) => `- [${entry.kind}] ${entry.text}`)
      .join('\n')
    const existing = world.digest?.trim()
    try {
      const { text } = await runStreamText({
        system:
          '你是文游的记忆整理器。把最近发生的事压成一段可继续使用的世界摘要：保留人物关系变化、关键事件、未解决线索；不要编造、不要评价、不要写建议。中文，200–400 字，只输出摘要正文。',
        user: `${existing ? `已有摘要：\n${existing}\n\n` : ''}最近日志：\n${recent}`,
        maxTokens: 900,
      })
      const digest = text.trim()
      if (!digest) {
        return
      }
      const next: WorldState = {
        ...world,
        digest,
        flags: { ...world.flags, 'digest.logLength': world.log.length },
      }
      const save = await loadSave(world.scope.id)
      await saveSave({
        id: next.scope.id,
        packId: pack.id,
        title: pack.title,
        scope: next.scope,
        state: next,
        settings: settings ?? undefined,
        createdAt: save?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      })
      set({ world: next })
      await get().loadList()
      void extractKnowledgeFromText({
        scope: next.scope,
        text: recent,
        sourceRef: `world:${next.scope.id}:turn:${next.turn}`,
      })
    } catch {
      // 摘要失败不影响这一拍；下次再试
    }
  },

  updatePack: async (packId, patch) => {
    const pack = await loadPack(packId)
    if (!pack) {
      return
    }
    await savePack({ ...pack, ...patch })
    await get().loadList()
  },

  renamePack: async (packId, title) => {
    const name = title.trim()
    if (!name) {
      return
    }
    const pack = await loadPack(packId)
    if (!pack) {
      return
    }
    await savePack({ ...pack, title: name })
    await get().loadList()
  },

  duplicatePack: async (packId) => {
    const pack = await loadPack(packId)
    if (!pack) {
      return
    }
    const copy: WorldPack = {
      ...pack,
      id: `${pack.id}-copy-${Math.random().toString(36).slice(2, 6)}`,
      title: `${pack.title}（副本）`,
    }
    await savePack(copy)
    await get().loadList()
  },

  removePack: async (packId) => {
    const relatedSaves = get().saves.filter((save) => save.packId === packId)
    await deletePack(packId)
    await Promise.all(
      relatedSaves.map((save) => deleteKnowledgeScope({ kind: 'world', id: save.id }))
    )
    await get().loadList()
  },

  removeSave: async (saveId) => {
    await deleteSave(saveId)
    await deleteKnowledgeScope({ kind: 'world', id: saveId })
    if (get().activeSaveId === saveId) {
      set({ activeSaveId: null, pack: null, world: null, draft: '' })
    }
    await get().loadList()
  },

  clearError: () => set({ error: null }),
}))
