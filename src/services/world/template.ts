/** 世界包模板：给作者填写的骨架，导出的 JSON 可直接导入 */
export const worldPackTemplate = () => ({
  schemaVersion: 1,
  id: 'my-world',
  title: '我的世界',
  genre: '',
  tone: '',
  description: '',
  rules: {
    timeUnit: 'slot',
    modules: { affinity: false, schedule: true, economy: false },
    taboos: [],
    opening: '你来到这个世界的第一天。',
  },
  playerRoles: ['protagonist', 'observer'],
  defaultRole: 'protagonist',
  cast: [
    {
      id: 'npc-1',
      name: '角色名',
      role: 'resident',
      persona: { public: '公开人设', speech: '说话方式' },
      home: 'loc-1',
      schedule: [{ at: 'morning', locationId: 'loc-1' }],
      relations: {},
      knowledge: [],
    },
  ],
  locations: [{ id: 'loc-1', name: '地点名', description: '地点描述' }],
  activities: [],
  hooks: [
    {
      id: 'hook-1',
      title: '钩子示例',
      trigger: { slot: 'night', location: 'loc-1', chance: 0.3 },
      effects: [{ op: 'flag', key: 'flag.example' }],
      narrative: { brief: '这里发生了一件事', llmBrief: '写一段悬念钩子' },
    },
  ],
  meta: { tags: [], license: '', source: '' },
})

export const downloadWorldTemplate = () => {
  const blob = new Blob([JSON.stringify(worldPackTemplate(), null, 2)], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'yejian-world-template.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
