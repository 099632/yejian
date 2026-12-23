import { emptyWriteChapter, emptyWriteProject } from '../core/write/types.js'
import { getVisibleMessages } from './chat/branches.js'
import { createChatSessionFromSeed, getSession, startBoundSession } from './chat/store.js'
import { countWriteChars } from '../core/write/pipeline.js'
import { listChapters, loadProject, saveChapter, saveProject } from './write/store.js'
import { loadPack, loadSave, saveSave } from './world/store.js'
import { useWorldStore } from './world/worldStore.js'
import { defaultLocationOf, worldLogFromChat } from '../core/world/convert.js'

export type ConvertResult = { ok: true; sessionId: string } | { ok: false; reason: string }

/** 对戏 → 执笔：整段可见对话复制进一本新作品；助手正文合成第 1 章，对话保留在项目里 */
export const convertChatToWrite = async (sessionId: string): Promise<ConvertResult> => {
  const session = getSession(sessionId)
  if (!session) {
    return { ok: false, reason: 'session-missing' }
  }
  const messages = getVisibleMessages(session)
  if (messages.length === 0) {
    return { ok: false, reason: 'empty' }
  }
  const project = emptyWriteProject(
    { kind: 'project', id: '' },
    `${session.title || '未命名'} · 执笔`
  )
  project.scope.id = project.id
  const firstUser = messages.find((message) => message.role === 'user')
  const assistantText = messages
    .filter((message) => message.role === 'assistant')
    .map((message) =>
      message.blocks
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n')
    )
    .filter((text) => text.trim())
    .join('\n\n')
  project.premise = firstUser?.role === 'user' ? firstUser.content.slice(0, 2000) : ''
  project.notes = `由对戏会话「${session.title || '未命名'}」转换。`
  project.chat = messages.map((message) => ({
    id: `convert-${message.id}`,
    role: message.role,
    text:
      message.role === 'user'
        ? message.content
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n'),
    createdAt: message.createdAt,
  }))
  project.defaultTargetChars = Math.max(2000, Math.min(5000, countWriteChars(assistantText)))
  await saveProject(project)
  if (assistantText.trim()) {
    const chapter = emptyWriteChapter(project.id, 0, project.defaultTargetChars)
    chapter.title = '第 1 章 · 由对戏转换'
    chapter.content = assistantText
    chapter.status = 'done'
    await saveChapter(chapter)
  }
  const newSessionId = startBoundSession('write', {
    writeProjectId: project.id,
    title: project.title,
  })
  return { ok: true, sessionId: newSessionId }
}

/** 执笔 → 对戏：章节正文变成助手消息，可在对戏里继续 */
export const convertWriteToChat = async (projectId: string): Promise<ConvertResult> => {
  const project = await loadProject(projectId)
  if (!project) {
    return { ok: false, reason: 'project-missing' }
  }
  const chapters = await listChapters(projectId)
  const seeds = chapters
    .map((chapter) => chapter.content.trim())
    .filter(Boolean)
    .flatMap((content, index) => [
      { role: 'user' as const, content: `第 ${index + 1} 章` },
      { role: 'assistant' as const, content },
    ])
  if (seeds.length === 0) {
    return { ok: false, reason: 'empty' }
  }
  // 首条必须 user，避免 chat 视图以 assistant 开头
  if (seeds[0]?.role !== 'user') {
    seeds.unshift({ role: 'user', content: `从《${project.title}》转换，接着写下去。` })
  }
  const sessionId = createChatSessionFromSeed({ title: project.title || '未命名', messages: seeds })
  return { ok: true, sessionId }
}

/** 漫游 → 对戏：把存档日志里的玩家行动/NPC 叙述变成一轮轮对话 */
export const convertWorldToChat = async (saveId: string): Promise<ConvertResult> => {
  const save = await loadSave(saveId)
  if (!save) {
    return { ok: false, reason: 'save-missing' }
  }
  const pack = await loadPack(save.packId)
  const seeds: Array<{ role: 'user' | 'assistant'; content: string }> = []
  for (const entry of save.state.log) {
    if (!entry.text.trim()) {
      continue
    }
    if (entry.kind === 'player') {
      seeds.push({ role: 'user', content: entry.text })
    } else if (entry.kind === 'npc') {
      seeds.push({ role: 'assistant', content: entry.text })
    }
  }
  if (seeds.length === 0) {
    return { ok: false, reason: 'empty' }
  }
  if (seeds[0]?.role !== 'user') {
    seeds.unshift({ role: 'user', content: '（从漫游存档转换，接着这个场景继续。）' })
  }
  const title = save.title || pack?.title || '漫游转换'
  const sessionId = createChatSessionFromSeed({ title, messages: seeds })
  return { ok: true, sessionId }
}

/** 对戏 → 漫游：选一个世界包，把可见对话写成一局新存档的日志 */
export const convertChatToWorld = async (
  sessionId: string,
  packId: string
): Promise<ConvertResult> => {
  const session = getSession(sessionId)
  if (!session) {
    return { ok: false, reason: 'session-missing' }
  }
  const messages = getVisibleMessages(session)
  if (messages.length === 0) {
    return { ok: false, reason: 'empty' }
  }
  const pack = await loadPack(packId)
  if (!pack) {
    return { ok: false, reason: 'pack-missing' }
  }
  const saveId = await useWorldStore.getState().startSave(packId)
  if (!saveId) {
    return { ok: false, reason: 'save-failed' }
  }
  const save = await loadSave(saveId)
  if (!save) {
    return { ok: false, reason: 'save-missing' }
  }
  const seeds = messages.map((message) => ({
    role: message.role,
    content:
      message.role === 'user'
        ? message.content
        : message.blocks
            .filter((block) => block.type === 'text')
            .map((block) => block.text)
            .join('\n'),
  }))
  const log = worldLogFromChat(seeds, save.state.locationId || defaultLocationOf(pack))
  const nextState = {
    ...save.state,
    log,
    turn: log.length,
    digest: '',
  }
  await saveSave({ ...save, state: nextState, updatedAt: Date.now() })
  await useWorldStore.getState().openSave(saveId)
  const newSessionId = startBoundSession('world', {
    worldSaveId: saveId,
    title: `${pack.title} · 从对戏`,
  })
  return { ok: true, sessionId: newSessionId }
}
