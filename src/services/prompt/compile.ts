/**
 * Prompt 编译器：把「段」编译成最终 system 字符串。
 *
 * 加这一层是为了让结构可以被断言，而不是靠人记：
 * - 按 order 排序（越靠后越优先）
 * - 按能力标签去重：同一个意图（禁止元信息/篇幅/风格…）只允许出现一次
 * - 可选预算：超过 maxTokens 时按「非必需段、order 靠后先丢」做降级
 * - 产出 report：段清单 + token 估算 + 被丢弃的标签，直接喂给提示词预览与诊断
 *
 * 目前调用方不传预算（policy 默认空），预算留给 P2 按模型上下文动态算。
 */

export type PromptFragment = {
  id: string
  text: string
  /** 越靠后对生成的影响越直接 */
  order: number
  /** 能力标签：同一个标签只保留最先出现（order 最小）的那段 */
  tags?: readonly string[]
  /** true = 预算不足时不丢 */
  required?: boolean
}

export type PromptPolicy = {
  /** 整个 system 的 token 上限；不传 = 不限制 */
  maxTokens?: number
}

export type PromptReport = {
  segments: { id: string; order: number; tags: string[]; tokens: number }[]
  totalTokens: number
  /** 因为能力重复被丢掉的段：{id, tag} */
  dropped: { id: string; tag: string }[]
}

export type CompiledPrompt = { system: string; report: PromptReport }

const CJK_RANGES: [number, number][] = [
  [0x3000, 0x303f],
  [0x3040, 0x30ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xf900, 0xfaff],
  [0xff00, 0xffef],
]

const isWide = (code: number) => CJK_RANGES.some(([start, end]) => code >= start && code <= end)

/** 与 context.estimateTokens 同口径（CJK 0.75 / 其他 0.3）。放这里避免循环依赖。 */
export const estimateFragmentTokens = (text: string): number => {
  let cost = 0
  for (const char of text) {
    cost += isWide(char.codePointAt(0) ?? 0) ? 0.75 : 0.3
  }
  return Math.ceil(cost)
}

/**
 * 编译：过滤空段 → 排序 → 能力去重 → （可选）预算降级 → 拼字符串。
 * 同 order 保持传入顺序（稳定排序）。
 */
export const compilePrompt = (
  fragments: readonly PromptFragment[],
  policy: PromptPolicy = {}
): CompiledPrompt => {
  const kept: PromptFragment[] = []
  const claimed = new Set<string>()
  const dropped: { id: string; tag: string }[] = []

  for (const fragment of [...fragments].sort((a, b) => a.order - b.order)) {
    if (!fragment.text.trim()) {
      continue
    }
    const tags = fragment.tags ?? []
    const conflict = tags.find((tag) => claimed.has(tag))
    if (conflict) {
      dropped.push({ id: fragment.id, tag: conflict })
      continue
    }
    for (const tag of tags) {
      claimed.add(tag)
    }
    kept.push(fragment)
  }

  const sized = kept.map((fragment) => ({
    fragment,
    tokens: estimateFragmentTokens(fragment.text),
  }))
  let totalTokens = sized.reduce((sum, item) => sum + item.tokens, 0)
  const maxTokens = policy.maxTokens ?? 0
  let final = sized
  if (maxTokens > 0 && totalTokens > maxTokens) {
    // 从 order 最大的非必需段开始降级，保住身份/角色/契约与卡的 PHI
    const removable = [...sized]
      .filter((item) => !item.fragment.required)
      .sort((a, b) => b.fragment.order - a.fragment.order)
    for (const item of removable) {
      if (totalTokens <= maxTokens) {
        break
      }
      totalTokens -= item.tokens
      final = final.filter((entry) => entry !== item)
    }
  }

  return {
    system: final.map((item) => item.fragment.text.trim()).join('\n\n'),
    report: {
      segments: final.map((item) => ({
        id: item.fragment.id,
        order: item.fragment.order,
        tags: [...(item.fragment.tags ?? [])],
        tokens: item.tokens,
      })),
      totalTokens,
      dropped,
    },
  }
}
