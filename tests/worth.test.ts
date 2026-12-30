import { describe, expect, it } from 'vitest'
import { toAccount, type Account } from '../shared/accounts.ts'
import { EMPTY_PLAN, type Plan, type Txn } from '../shared/types.ts'
import { netWorth, scale } from '../shared/worth.ts'
import { readPlan } from '../server/validate.ts'

const today = '2026-12-10'
const account = (id: number, kind: Account['kind'] = 'debit') => toAccount({ id, key: `k${id}`, name: `Account ${id}`, bank: 'cibc', kind, flip: false, lastImportAt: null, latestTxn: null })
let id = 0
const t = (date: string, amountCents: number, accountId = 1, category = 'other'): Txn => ({ id: ++id, accountId, importId: 1, date, description: 'x', merchant: 'x', amountCents, category, categorySource: 'guess', categoryRuleId: null, tags: [], locked: false })
const run = (accounts: Account[], transactions: Txn[], worth: Partial<Plan['worth']>, loan: Partial<Plan['loan']> = {}) =>
  netWorth({ accounts, transactions, plan: { ...EMPTY_PLAN, loan: { ...EMPTY_PLAN.loan, ...loan }, worth: { ...EMPTY_PLAN.worth, ...worth } } }, today)
const on = (w: ReturnType<typeof run>, date: string) => w.points.find((p) => p.date === date)?.value

describe('net worth', () => {
  it('works out every day before and after one typed balance', () => {
    const w = run([account(1)], [t('2026-12-01', -100), t('2026-12-05', 500), t('2026-12-08', -200)], { balances: [{ key: 'k1', cents: 1000, asOf: '2026-12-06' }] })
    expect(w.points[0]).toEqual({ date: '2026-12-01', value: 500 })
    expect([on(w, '2026-12-04'), on(w, '2026-12-05'), on(w, '2026-12-07'), on(w, today)]).toEqual([500, 1000, 1000, 800])
  })
  it('does not move when a card is paid off from another account', () => {
    const w = run([account(1), account(2, 'credit')], [t('2026-12-01', 0), t('2026-12-01', 0, 2), t('2026-12-05', -300), t('2026-12-05', 300, 2)], { balances: [{ key: 'k1', cents: 700, asOf: today }, { key: 'k2', cents: -100, asOf: today }] })
    expect(new Set(w.points.map((p) => p.value))).toEqual(new Set([600]))
    expect(w.parts.map((p) => [p.kind, p.cents])).toEqual([['own', 700], ['owe', -100]])
  })
  it('starts where every file has begun, unless the later account was brand new', () => {
    const txns = [t('2026-11-01', 100), t('2026-12-01', 50, 2)]
    const start = (second: number) => run([account(1), account(2)], txns, { balances: [{ key: 'k1', cents: 900, asOf: today }, { key: 'k2', cents: second, asOf: today }] }).points[0]!.date
    expect(start(80)).toBe('2026-12-01')
    expect(start(50)).toBe('2026-11-01')
  })
  it('names accounts without a balance instead of guessing', () => {
    expect(run([account(1)], [t('2026-12-01', -100)], {})).toEqual({ points: [], parts: [], missing: ['Account 1'] })
  })
  it('puts loan payments back on before the balance was typed in', () => {
    const w = run([account(1)], [t('2026-12-01', 0), t('2026-12-03', -1000, 1, 'loan'), t('2026-12-08', -1000, 1, 'loan')], { balances: [{ key: 'k1', cents: 0, asOf: today }] }, { balanceCents: 50_000, asOf: '2026-12-05', ratePct: 0 })
    // Paying the loan moves money from one side to the other, so the total holds still.
    expect(new Set(w.points.map((p) => p.value))).toEqual(new Set([-49_000]))
  })
  it('counts something already owned from the start, and something new only from its day', () => {
    const item = { id: 'i', name: 'Car', kind: 'own' as const, entries: [{ date: '2026-12-08', cents: 300 }, { date: '2026-12-05', cents: 500 }] }
    const base = { balances: [{ key: 'k1', cents: 0, asOf: '2026-12-01' }] }
    const values = (fresh: boolean) => { const w = run([account(1)], [t('2026-12-01', 10)], { ...base, items: [{ ...item, fresh }] }); return ['2026-12-02', '2026-12-06', today].map((d) => on(w, d)) }
    expect(values(false)).toEqual([500, 500, 300])
    expect(values(true)).toEqual([0, 500, 300])
  })
  it('gives the chart round lines around the values', () => {
    expect(scale([-120_000, 340_000], 4)).toEqual({ lo: -200_000, hi: 400_000, step: 200_000, ticks: [-200_000, 0, 200_000, 400_000] })
    const flat = scale([5000, 5000], 3)
    expect(flat.lo).toBeLessThan(5000)
    expect(flat.hi).toBeGreaterThan(5000)
  })
  it('accepts a plan saved before net worth existed, and refuses a bad date', () => {
    const { worth: _, ...old } = EMPTY_PLAN
    expect(readPlan(old)).toEqual(EMPTY_PLAN)
    expect(() => readPlan({ ...EMPTY_PLAN, worth: { balances: [{ key: 'a', cents: 1, asOf: 'soon' }], items: [] } })).toThrow(/date/)
  })
})
