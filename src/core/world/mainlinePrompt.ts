import type { WorldPack } from './types.js'

export const buildMainlinePrompt = (
  pack: WorldPack,
  count: number
): { system: string; user: string } => {
  const cast = pack.cast
    .filter((member) => member.enabled !== false)
    .slice(0, 20)
    .map((member) => `${member.id}=${member.name}`)
    .join('、')
  const locations = pack.locations
    .slice(0, 30)
    .map((location) => `${location.id}=${location.name}`)
    .join('、')
  const lore = (pack.lore ?? [])
    .slice(0, 12)
    .map((entry) => `- ${entry.title}：${entry.content.slice(0, 200)}`)
    .join('\n')
  const system = `你是文游的主线编剧。根据世界包设定，写一条 ${count} 个节点的学年主线，节点之间用 flag 串联。只输出 JSON 数组，不要解释、不要 markdown 代码块。

每个节点结构：
{
  "id": "main-ai-01",
  "title": "主线 · 节点标题",
  "trigger": { "week": 1, "slot": "evening", "location": "地点 id" },
  "participants": ["角色 id"],
  "once": true,
  "effects": [{ "op": "flag", "key": "main.ai.1" }],
  "narrative": { "brief": "一句话剧情", "staticText": "触发时的一段现场文字", "llmBrief": "让叙述模型怎么写的提示" }
}

规则：
- 第 1 个节点 week=1、location 用现有地点；后续节点 trigger.flag 指向上一个节点的 effects flag（main.ai.N），可以加 week/slot 限制。
- effects 必须至少包含 flag main.ai.N（N 从 1 开始连续）。
- 只使用下面列出的地点 id 和角色 id；不要发明不存在的 id。
- 每个节点只推进一个事件，不要在一个节点里写完整年。
- 不要照搬原著句子，用你自己的话概括；结局要留一个可继续的钩子。
- 地点：${locations}
- 可用角色：${cast}
- 世界：${pack.title} / ${pack.genre ?? ''} / ${pack.tone ?? ''}
- 背景：${(pack.background ?? '').slice(0, 2000)}
- 设定：
${lore}`
  const user = `请生成 ${count} 个节点的主线 JSON 数组。`
  return { system, user }
}
