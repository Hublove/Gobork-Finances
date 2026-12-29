import { describe, expect, it } from 'vitest'
import { DEFAULT_QUERY, budgets, group, measure, monthsToPayOff, overTime, payWeek, previousRange, resolveRange, select } from '../shared/query.ts'
import { matches } from '../shared/rules.ts'
import { EMPTY_PLAN, STARTER_CATEGORIES, type CategoryId, type Txn } from '../shared/types.ts'

let id = 0
const t = (date: string, amountCents: number, category: CategoryId, merchant = 'Shop', accountId = 1): Txn => ({ id: ++id, accountId, importId: 1, date, description: merchant, merchant, amountCents, category, categorySource: 'guess', categoryRuleId: null, tags: [], locked: false })
const today = '2026-12-29' // a Tuesday; the Thursday pay week began on the 24th
const q = DEFAULT_QUERY

describe('component queries', () => {
  const txns = [t('2026-12-24', -1000, 'groceries'), t('2026-12-25', 300, 'groceries'), t('2026-12-26', -5000, 'transfer'), t('2026-12-26', 9000, 'income'), t('2026-12-23', -700, 'fun', 'Arcade', 2)]
  const run = (o: Partial<typeof q>) => { const x = { ...q, ...o }; return select(txns, x, resolveRange(x, today, 4, txns)) }
  it('starts the week on payday', () => expect(resolveRange(q, today, 4)).toEqual({ from: '2026-12-24', to: '2026-12-30' }))
  it('takes refunds off, and leaves out transfers and income', () => expect(measure(run({}), q)).toBe(700))
  it('filters by account, category, text and size', () => {
    expect(run({ range: 'all', accounts: [2] })).toHaveLength(1)
    expect(run({ range: 'all', categories: ['fun'] })).toHaveLength(1)
    expect(run({ range: 'all', search: 'arc' })).toHaveLength(1)
    expect(run({ range: 'all', minCents: 800 })).toHaveLength(1)
    expect(measure(run({ measure: 'income' }), { measure: 'income' })).toBe(9000)
    expect(measure(run({ measure: 'net' }), { measure: 'net' })).toBe(8300)
  })
  it('groups and fills empty weeks', () => {
    const x = { ...q, range: '4-weeks' as const }
    const range = resolveRange(x, today, 4)
    expect(group(select(txns, x, range), x, { accounts: [], categories: [], tags: [] }).map((s) => [s.key, s.value])).toEqual([['groceries', 700], ['fun', 700]])
    expect(overTime(select(txns, x, range), x, range, 4).map((b) => b.value)).toEqual([0, 0, 700, 700])
  })
  it('compares like with like', () => {
    expect(previousRange(q, resolveRange(q, today, 4), today)).toEqual({ from: '2026-12-17', to: '2026-12-22' })
    const m = { ...q, range: 'last-month' as const }
    expect(previousRange(m, resolveRange(m, '2026-03-10', 4), '2026-03-10')).toEqual({ from: '2026-01-01', to: '2026-01-28' })
  })
})

describe('budgets, tags and rules', () => {
  const tagged = (x: Txn, ...ids: number[]): Txn => ({ ...x, tags: ids.map((id) => ({ id, source: 'hand', ruleId: null })) })
  it('measures a budget over its own week or month', () => {
    const cats = STARTER_CATEGORIES.map((c) => (c.id === 'fun' ? { ...c, budgetCents: 1000 } : c.id === 'groceries' ? { ...c, budgetCents: 5000, budgetPeriod: 'month' as const } : c))
    const b = budgets([t('2026-12-25', -1200, 'fun'), t('2026-12-20', -9000, 'fun'), t('2026-12-02', -4000, 'groceries')], cats, 4, today)
    expect(b.map((x) => [x.category.id, x.spent, x.left, x.state])).toEqual([['groceries', 4000, 1000, 'close'], ['fun', 1200, -200, 'over']])
  })
  it('filters and groups by tag, counting a double tag under both', () => {
    const txns = [tagged(t('2026-12-25', -1000, 'fun'), 1, 2), tagged(t('2026-12-25', -500, 'fun'), 2), t('2026-12-25', -70, 'fun')]
    const x = { ...q, groupBy: 'tag' as const }
    expect(measure(select(txns, { ...q, tags: [1] }, resolveRange(q, today, 4)), q)).toBe(1000)
    expect(group(txns, x, { accounts: [], categories: [], tags: [{ id: 1, name: 'Gift' }, { id: 2, name: 'Trip' }] }).map((s) => [s.label, s.value])).toEqual([['Trip', 1500], ['Gift', 1000]])
  })
  it('matches rules on every condition, and never on none', () => {
    const none = { text: ' , ', accountId: null, direction: 'any' as const, minCents: null, maxCents: null, category: null, tags: [1] }
    const x = t('2026-12-25', -1000, 'fun', 'Arcade')
    expect(matches(none, x)).toBe(false)
    expect(matches({ ...none, text: 'zoo, arc' }, x)).toBe(true)
    expect(matches({ ...none, text: 'arc', direction: 'in' }, x)).toBe(false)
    expect(matches({ ...none, text: 'arc', maxCents: 999 }, x)).toBe(false)
  })
})

describe('pay week', () => {
  const plan = { ...EMPTY_PLAN, weeklyPayCents: 90000, bills: [{ id: 'r', name: 'Rent', amountCents: 52000, cadence: 'monthly' as const, match: 'landlord' }] }
  it('sets bills aside once and does not charge them twice', () => {
    const w = payWeek([t('2026-12-25', -52000, 'home', 'Landlord'), t('2026-12-26', -8000, 'fun')], plan, today)
    expect(w).toMatchObject({ allowance: 78000, spent: 8000, left: 70000, daysLeft: 2, perDay: 35000, state: 'ok' })
  })
  it('says when spending is over, or pay is unknown', () => {
    expect(payWeek([t('2026-12-25', -80000, 'fun')], plan, today)).toMatchObject({ state: 'over', perDay: 0 })
    expect(payWeek([], EMPTY_PLAN, today)).toMatchObject({ state: 'unknown', left: null })
  })
  it('estimates the loan', () => {
    expect(monthsToPayOff({ balanceCents: 100000, ratePct: 0, monthlyPaymentCents: 10000 })).toBe(10)
    expect(monthsToPayOff({ balanceCents: 1000000, ratePct: 12, monthlyPaymentCents: 5000 })).toBe(Infinity)
    expect(monthsToPayOff({ balanceCents: null, ratePct: 5, monthlyPaymentCents: 5000 })).toBeNull()
  })
})
