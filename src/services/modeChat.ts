import type { AssistantMessage, Message, Session, UserMessage } from './chat/types.js'
import { appendModeMessages, bindModeSession, getSession, patchModeMessage } from './chat/store.js'
import { runStreamText } from './ai/streamText.js'
import { useWriteStore } from './write/writeStore.js'
import { useWorldStore } from './world/worldStore.js'
import { useSettings } from './settings.js'
import { translate } from '../i18n/index.js'
import { showToast } from '../components/base/toastState.js'
import { useWelcomeView } from '../components/session/welcomeViewState.js'
import { buildPolishPrompt } from './write/prompt.js'

const id = () => (crypto.randomUUID ? crypto.randomUUID() : `mode-${Date.now().toString(36)}`)

const userMessage = (text: string): UserMessage => ({
  id: id(),
  role: 'user',
  content: text,
  files: [],
  createdAt: Date.now(),
})

const assistantMessage = (text: string, model: string): AssistantMessage => ({
  id: id(),
  role: 'assistant',
  createdAt: Date.now(),
  model,
  prefix: true,
  status: 'streaming',
  blocks: [{ type: 'text', text }],
})

const titleFrom = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 30) || '新对话'

const setTitleIfEmpty = (sessionId: string, text: string) => {
  const session = getSession(sessionId)
  if (session && !session.title) {
    bindModeSession(sessionId, { title: titleFrom(text) })
  }
}

/** 这句像"要正文"还是像"聊两句/要提示"；只有前者才开新章节 */
const looksLikeWriting = (text: string) =>
  /(写|生成|续写|扩写|重写|润色|正文|开头|场景|剧情|第[一二三四五六七八九十0-9]+章|\d+\s*字|大纲)/.test(
    text
  )

const looksLikeHelp = (text: string) =>
  /(怎么办|提示|建议|帮我|想不出|卡住|接下来|该做什么|怎么继续|有什么)/.test(text)

const errorText = (error: unknown) =>
  `生成失败：${error instanceof Error ? error.message : String(error)}`

/** 取消息的可读正文 */
const messageText = (message: Message): string => {
  if (message.role === 'user') {
    return message.content.trim()
  }
  return message.blocks
    .filter((block) => block.type === 'text' && !block.isTemplate)
    .map((block) => (block.type === 'text' ? block.text : ''))
    .join('\n')
    .trim()
}

/** 最近对话（最多 8 条 / 4000 字）：模式生成是独立请求，不带上就会「不知道上一句在讲什么」 */
const recentConversation = (sessionId: string): string => {
  const messages = getSession(sessionId)?.messages ?? []
  const rows: string[] = []
  for (const message of messages.slice(-8)) {
    const text = messageText(message)
    if (!text) {
      continue
    }
    rows.push(`${message.role === 'user' ? '作者' : '助手'}：${text.slice(0, 1500)}`)
  }
  const joined = rows.join('\n\n')
  return joined.length > 4000 ? joined.slice(-4000) : joined
}

/** 模式会话的 token 预算：给思考留余量，避免正文被思考挤成空 */
const thinkingReserve = () => {
  const settings = useSettings.getState()
  if (!settings.thinking) {
    return 0
  }
  return settings.thinkingEffort === 'max' ? 8192 : settings.thinkingEffort === 'high' ? 4096 : 2048
}

const modeBudget = (chars: number): number =>
  Math.min(32_000, Math.max(2000, Math.ceil(Math.max(0, chars) * 1.6) + 512 + thinkingReserve()))

/** 「润色/改写/扩写…」而且带了实际文字：走文字加工，不新建章节 */
const looksLikePolish = (text: string, conversation: string) =>
  /(润色|改写|重写|美化|扩写|缩写|翻译|修改|调整文风|文风参考|改得|改一下|口语一点|继续润色|接着润色)/.test(
    text
  ) && (text.trim().length >= 40 || conversation.trim().length >= 200)

const WRITE_ASSIST_SYSTEM = `你是作者的写作搭档。用简短、自然的中文和作者聊：给建议、问清需求、拆情节、列大纲。
除非作者明确说"写/生成/续写"，否则不要直接写正文。回答控制在 3–6 句。
不要扮演作者本人，也不要套用作者的人设卡或角色卡。`

const WORLD_ASSIST_SYSTEM = `你是文游的副驾驶。玩家卡住时给 2–3 个可行的行动建议或当前局面提示，语气自然，不要替玩家做决定，也不要写长段叙述。不要扮演玩家，也不要套用人设卡。`

/** 文字加工：把作者的要求和原文一起交给模型；空正文时关思考重试一次 */
const runPolishTurn = async (
  sessionId: string,
  placeholderId: string,
  text: string,
  conversation: string
) => {
  const attempt = async (thinking: boolean) => {
    let out = ''
    let last = 0
    const result = await runStreamText({
      system: buildPolishPrompt(),
      user: conversation
        ? `【前文对话】\n${conversation}\n\n【本次要求】\n${text}`
        : text,
      thinking,
      maxTokens: modeBudget(text.length * 2),
      onDelta: (delta) => {
        out += delta
        const now = Date.now()
        if (now - last > 250) {
          last = now
          patchModeMessage(sessionId, placeholderId, { blocks: [{ type: 'text', text: out }] })
        }
      },
    })
    return (result.text || out).trim()
  }
  let output = ''
  let failure: unknown = null
  try {
    output = await attempt(useSettings.getState().thinking)
  } catch (error) {
    failure = error
  }
  // 只有「请求成功但正文为空」才关思考重试；鉴权/网络错误直接报原错
  if (!output && !failure) {
    try {
      output = await attempt(false)
    } catch (error) {
      failure = error
    }
  }
  if (output) {
    patchModeMessage(sessionId, placeholderId, {
      status: 'done',
      stopReason: 'end_turn',
      blocks: [{ type: 'text', text: output }],
    })
    return true
  }
  patchModeMessage(sessionId, placeholderId, {
    status: 'error',
    error: { kind: 'protocol', message: errorText(failure ?? new Error('模型没有返回正文，请重试或关闭思考')) },
  })
  return false
}

/** 执笔模式：前台是普通对话；判断是聊天/求助还是"要正文"，正文才进成品库 */
const runWriteTurn = async (sessionId: string, text: string) => {
  // 必须在 append 之前取，否则会把「正在想…」占位也当上下文
  const conversation = recentConversation(sessionId)
  const placeholder = assistantMessage('正在想…', useSettings.getState().model)
  appendModeMessages(sessionId, [userMessage(text), placeholder])
  setTitleIfEmpty(sessionId, text)
  try {
    if (looksLikePolish(text, conversation)) {
      await runPolishTurn(sessionId, placeholder.id, text, conversation)
      return
    }
    if (!looksLikeWriting(text)) {
      let out = ''
      let last = 0
      const result = await runStreamText({
        system: WRITE_ASSIST_SYSTEM,
        user: conversation
          ? `【前文对话】\n${conversation}\n\n【作者本次】\n${text}`
          : text,
        maxTokens: 1200 + thinkingReserve(),
        onDelta: (delta) => {
          out += delta
          const now = Date.now()
          if (now - last > 250) {
            last = now
            patchModeMessage(sessionId, placeholder.id, {
              blocks: [{ type: 'text', text: out }],
            })
          }
        },
      })
      patchModeMessage(sessionId, placeholder.id, {
        status: 'done',
        stopReason: 'end_turn',
        usage: result.usage,
        blocks: [{ type: 'text', text: result.text || out || '（没有回复内容）' }],
      })
      return
    }
    let projectId = getSession(sessionId)?.writeProjectId
    if (projectId) {
      await useWriteStore.getState().openProject(projectId)
    } else {
      projectId = await useWriteStore.getState().createProject(titleFrom(text))
      bindModeSession(sessionId, { writeProjectId: projectId })
    }
    await useWriteStore
      .getState()
      .addChapter(
        useWriteStore.getState().activeProject?.defaultTargetChars ??
          useSettings.getState().write.defaultTargetChars
      )
    let last = 0
    const unsubscribe = useWriteStore.subscribe((state) => {
      const now = Date.now()
      if (!state.draft || now - last < 250) {
        return
      }
      last = now
      patchModeMessage(sessionId, placeholder.id, {
        blocks: [{ type: 'text', text: state.draft }],
      })
    })
    try {
      await useWriteStore.getState().generate('replace', { instruction: text, conversation })
      const content =
        useWriteStore.getState().chapter?.content ?? useWriteStore.getState().draft ?? ''
      const writeError = useWriteStore.getState().error
      if (!content.trim()) {
        patchModeMessage(sessionId, placeholder.id, {
          status: 'error',
          error: {
            kind: 'protocol',
            message: writeError || '模型没有返回正文（可能是思考占满了输出预算），请重试或关闭思考',
          },
        })
        return
      }
      patchModeMessage(sessionId, placeholder.id, {
        status: 'done',
        stopReason: 'end_turn',
        usage: useWriteStore.getState().lastUsage,
        blocks: [{ type: 'text', text: content }],
      })
    } finally {
      unsubscribe()
      void useWriteStore.getState().loadProjects()
    }
  } catch (error) {
    patchModeMessage(sessionId, placeholder.id, {
      status: 'error',
      error: { kind: 'protocol', message: errorText(error) },
    })
  }
}

/** 漫游模式：求助先给提示；行动交给导演，叙述写回会话 */
const runWorldTurn = async (sessionId: string, text: string) => {
  const placeholder = assistantMessage('…', useSettings.getState().model)
  appendModeMessages(sessionId, [userMessage(text), placeholder])
  setTitleIfEmpty(sessionId, text)
  try {
    if (looksLikeHelp(text) && !looksLikeWriting(text)) {
      let out = ''
      const state = useWorldStore.getState()
      const summary = state.world
        ? `时间：第 ${state.world.day} 日 ${state.world.slot}；地点：${state.world.locationId}；在场：${state.world.present.join('、') || '无'}`
        : ''
      const result = await runStreamText({
        system: WORLD_ASSIST_SYSTEM,
        user: `${summary}\n玩家说：${text}`,
        maxTokens: 800,
        onDelta: (delta) => {
          out += delta
        },
      })
      patchModeMessage(sessionId, placeholder.id, {
        status: 'done',
        stopReason: 'end_turn',
        usage: result.usage,
        blocks: [{ type: 'text', text: result.text || out || '（没有回复内容）' }],
      })
      return
    }
    let saveId = getSession(sessionId)?.worldSaveId
    if (!saveId) {
      // 没有绑定世界包时，提示用户到世界库选择，避免误进其他存档。
      patchModeMessage(sessionId, placeholder.id, {
        status: 'done',
        stopReason: 'end_turn',
        blocks: [
          {
            type: 'text',
            text: '本场还没有绑定世界包：点左上角 ☰ 侧栏里的「漫游」进世界库，选一个世界包「开始」（或新建 / 导入自己的世界），再回来继续。',
          },
        ],
      })
      useWelcomeView.getState().setView('world')
      return
    }
    bindModeSession(sessionId, { worldSaveId: saveId })
    await useWorldStore.getState().openSave(saveId)
    const before = useWorldStore.getState().world?.log.length ?? 0
    await useWorldStore.getState().send(text)
    const worldError = useWorldStore.getState().error
    if (worldError) {
      patchModeMessage(sessionId, placeholder.id, {
        status: 'error',
        error: { kind: 'protocol', message: worldError },
      })
      return
    }
    const log = useWorldStore.getState().world?.log ?? []
    const reply = log
      .slice(before)
      .filter((entry) => entry.kind !== 'player')
      .map((entry) => entry.text)
      .join('\n\n')
    patchModeMessage(sessionId, placeholder.id, {
      status: 'done',
      stopReason: 'end_turn',
      usage: useWorldStore.getState().lastUsage,
      blocks: [{ type: 'text', text: reply || '（这一轮没有叙述内容）' }],
    })
  } catch (error) {
    patchModeMessage(sessionId, placeholder.id, {
      status: 'error',
      error: { kind: 'protocol', message: errorText(error) },
    })
  }
}

const inFlight = new Set<string>()

/**
 * 模式会话发送入口：chat 走原流程，world/write 走各自后端。
 * 返回 false = 这一句根本没开始（正在生成同一会话），调用方必须保留输入框草稿，
 * 不能像以前那样先清空再静默吞掉——那就是用户说的「第二句被秒撤回、发不出去」。
 */
export const runModeTurn = (session: Session, text: string): boolean => {
  if (inFlight.has(session.id)) {
    return false
  }
  // 别的入口（状态栏快捷行动 / 另一条绑定同一存档的会话）已经在生成了：
  // 返回 false 让调用方保留草稿，而不是先塞消息再被 store 的 streaming 守卫吞掉。
  if (
    (session.mode === 'world' && useWorldStore.getState().streaming) ||
    (session.mode === 'write' && useWriteStore.getState().streaming)
  ) {
    showToast(translate('modeTurnBusy'))
    return false
  }
  inFlight.add(session.id)
  void (async () => {
    try {
      if (session.mode === 'write') {
        await runWriteTurn(session.id, text)
        return
      }
      if (session.mode === 'world') {
        await runWorldTurn(session.id, text)
        return
      }
      throw new Error('not a mode session')
    } finally {
      inFlight.delete(session.id)
    }
  })()
  return true
}

/** 当前模式会话是否在生成；UI 用来显示停止按钮 */
export const isModeTurnRunning = (sessionId: string): boolean => inFlight.has(sessionId)

/** 停止模式会话生成：已流出的部分由各自 store 落库/留草稿 */
export const stopModeTurn = (session: Session) => {
  if (session.mode === 'world') {
    useWorldStore.getState().stop()
    return
  }
  if (session.mode === 'write') {
    useWriteStore.getState().stop()
  }
}

export type { Message }
