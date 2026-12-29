import type { Rule, Txn } from './types.ts'

type Matchable = Pick<Txn, 'description' | 'merchant' | 'amountCents' | 'accountId'>

export function matches(rule: Omit<Rule, 'id' | 'enabled'>, t: Matchable): boolean {
  const words = rule.text.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean)
  // A rule with no conditions at all would catch everything, which is never what someone means.
  if (!words.length && rule.accountId === null && rule.direction === 'any' && rule.minCents === null && rule.maxCents === null) return false
  if (words.length && !words.some((w) => t.description.toLowerCase().includes(w) || t.merchant.toLowerCase().includes(w))) return false
  if (rule.accountId !== null && rule.accountId !== t.accountId) return false
  if (rule.direction === 'out' && t.amountCents >= 0) return false
  if (rule.direction === 'in' && t.amountCents <= 0) return false
  const size = Math.abs(t.amountCents)
  return (rule.minCents === null || size >= rule.minCents) && (rule.maxCents === null || size <= rule.maxCents)
}

/** The first matching rule with a category sets it. Every matching rule adds its tags. */
export function applyRules(rules: Rule[], t: Matchable): { category: { id: string; ruleId: number } | null; tags: { id: number; ruleId: number }[] } {
  let category: { id: string; ruleId: number } | null = null
  const tags = new Map<number, number>()
  for (const r of rules) {
    if (!r.enabled || !matches(r, t)) continue
    if (r.category && !category) category = { id: r.category, ruleId: r.id }
    for (const id of r.tags) if (!tags.has(id)) tags.set(id, r.id)
  }
  return { category, tags: [...tags].map(([id, ruleId]) => ({ id, ruleId })) }
}
