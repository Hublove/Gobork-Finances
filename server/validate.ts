import { isDate } from '../shared/dates.ts'
import { BUCKETS, GROUPS, MEASURES, RANGES, VIEWS, type Bill, type Box, type Category, type Decision, type Plan, type Query, type RenewalMark, type Rule, type Widget, type WorthItem } from '../shared/types.ts'

export class Invalid extends Error {}
type Obj = Record<string, unknown>
const obj = (v: unknown, what: string): Obj => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Invalid(`${what} is missing`)
  return v as Obj
}
const num = (v: unknown, what: string, lo = 0, hi = 1e12) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new Invalid(`${what} is not a valid number`)
  return v
}
const maybe = (v: unknown, what: string, hi?: number) => (v === null || v === undefined ? null : num(v, what, 0, hi))
const str = (v: unknown, what: string, max = 200) => {
  if (typeof v !== 'string' || v.length > max) throw new Invalid(`${what} is not valid text`)
  return v
}
const one = <T extends string>(v: unknown, list: readonly T[], what: string): T => {
  if (!list.includes(v as T)) throw new Invalid(`${what} is not one of the choices`)
  return v as T
}
const list = (v: unknown, what: string, max: number) => {
  if (!Array.isArray(v) || v.length > max) throw new Invalid(`${what} is not a valid list`)
  return v as unknown[]
}

export function readPlan(v: unknown): Plan {
  const p = obj(v, 'Plan')
  const loan = obj(p.loan, 'Loan')
  const worth = obj(p.worth ?? { balances: [], items: [] }, 'Net worth')
  const day = (v: unknown, what: string) => { if (!isDate(v)) throw new Invalid(`${what} is not valid`); return v }
  if (loan.asOf != null && !isDate(loan.asOf)) throw new Invalid('The loan balance date is not valid')
  return {
    weeklyPayCents: maybe(p.weeklyPayCents, 'Pay'),
    payday: Math.round(num(p.payday, 'Payday', 0, 6)),
    weeklySavingsCents: num(p.weeklySavingsCents, 'Savings'),
    bills: list(p.bills, 'Bills', 100).map((b): Bill => {
      const o = obj(b, 'Bill')
      return { id: str(o.id, 'Bill id'), name: str(o.name, 'Bill name'), amountCents: num(o.amountCents, 'Bill amount'), cadence: one(o.cadence, ['weekly', 'biweekly', 'monthly', 'yearly'], 'How often'), match: str(o.match, 'Match text') }
    }),
    loan: { balanceCents: maybe(loan.balanceCents, 'Loan balance'), ratePct: maybe(loan.ratePct, 'Interest rate', 100), monthlyPaymentCents: maybe(loan.monthlyPaymentCents, 'Loan payment'), asOf: (loan.asOf as string | null | undefined) ?? null, match: str(loan.match ?? '', 'Loan statement text', 100).trim() },
    worth: {
      balances: list(worth.balances, 'Balances', 100).map((b) => { const o = obj(b, 'Balance'); return { key: str(o.key, 'Account'), cents: num(o.cents, 'Balance', -1e12), asOf: day(o.asOf, 'The balance date') } }),
      items: list(worth.items, 'What you own and owe', 200).map((i): WorthItem => {
        const o = obj(i, 'Item')
        return {
          id: str(o.id, 'Item id', 60), name: str(o.name, 'Item name', 100), kind: one(o.kind, ['own', 'owe'], 'Own or owe'), fresh: o.fresh === true,
          entries: list(o.entries, 'Values', 2000).map((e) => { const x = obj(e, 'Value'); return { date: day(x.date, 'The value date'), cents: num(x.cents, 'Value') } }),
        }
      }),
    },
  }
}

const text = (v: unknown, what: string, max: number) => {
  const s = str(v, what, max).trim()
  if (!s) throw new Invalid(`${what} is empty`)
  return s
}
export const readAlertId = (v: unknown) => text(obj(v, 'Alert').id, 'The alert', 300)
export const readTagName = (v: unknown) => text(obj(v, 'Tag').name, 'The tag name', 40)
export function readCategory(id: string, v: unknown): Category {
  const c = obj(v, 'Category')
  if (!/^[a-z0-9-]{1,60}$/.test(id)) throw new Invalid('Category id is not valid')
  return { id, name: text(c.name, 'The category name', 40), color: c.color === null ? null : Math.round(num(c.color, 'Colour', 1, 8)), budgetCents: maybe(c.budgetCents, 'Budget'), budgetPeriod: one(c.budgetPeriod, ['week', 'month'], 'Budget period') }
}
export function readRule(id: number, v: unknown): Rule {
  const r = obj(v, 'Rule')
  const rule: Rule = {
    id, enabled: r.enabled !== false, text: str(r.text, 'Text').trim(), accountId: maybe(r.accountId, 'Account'), direction: one(r.direction, ['any', 'out', 'in'], 'Direction'),
    minCents: maybe(r.minCents, 'Minimum'), maxCents: maybe(r.maxCents, 'Maximum'), category: r.category === null ? null : str(r.category, 'Category', 60),
    tags: [...new Set(list(r.tags, 'Tags', 50).map((t) => num(t, 'Tag')))],
  }
  if (!rule.text.replace(/[\s,]/g, '') && rule.accountId === null && rule.direction === 'any' && rule.minCents === null && rule.maxCents === null) throw new Invalid('Say what the rule should look for')
  if (!rule.category && !rule.tags.length) throw new Invalid('Pick a category or a tag for the rule to add')
  return rule
}

export function readReview(v: unknown): { ids: number[]; decision: Decision } {
  const r = obj(v, 'Decision')
  return { ids: list(r.ids, 'Purchases', 100_000).map((i) => num(i, 'Purchase')), decision: one(r.decision, ['mine', 'new', 'both'], 'Decision') }
}

export function readSort(v: unknown): { ids: number[]; category: string } {
  const r = obj(v, 'Purchases')
  return { ids: [...new Set(list(r.ids, 'Purchases', 100_000).map((i) => num(i, 'Purchase')))], category: str(r.category, 'Category', 60) }
}

export function readRenewal(v: unknown): RenewalMark | { key: string; status: null } {
  const r = obj(v, 'Renewal')
  const key = text(r.key, 'Renewal', 200)
  if (r.status === null) return { key, status: null }
  if (!isDate(r.at)) throw new Invalid('Date is not valid')
  return { key, status: one(r.status, ['keep', 'cancelled', 'ignored'], 'Status'), cadence: r.cadence == null ? null : one(r.cadence, ['weekly', 'monthly', 'yearly'], 'How often'), at: r.at }
}

function readQuery(v: unknown): Query {
  const q = obj(v, 'Query')
  const date = (d: unknown) => { if (d === null || isDate(d)) return d; throw new Invalid('Date is not valid') }
  return {
    measure: one(q.measure, MEASURES, 'Measure'), range: one(q.range, RANGES, 'Time range'), from: date(q.from), to: date(q.to),
    accounts: list(q.accounts, 'Accounts', 100).map((a) => num(a, 'Account')),
    categories: list(q.categories, 'Categories', 50).map((c) => str(c, 'Category', 60)),
    tags: list(q.tags, 'Tags', 100).map((t) => num(t, 'Tag')),
    search: str(q.search, 'Search'), minCents: maybe(q.minCents, 'Minimum'),
    groupBy: one(q.groupBy, GROUPS, 'Group'), bucket: one(q.bucket, BUCKETS, 'Bucket'), sort: one(q.sort, ['newest', 'biggest'], 'Sort'),
  }
}
export function readWidgets(v: unknown): Widget[] {
  const ids = new Set<string>()
  return list(v, 'Components', 100).map((w) => {
    const o = obj(w, 'Component')
    const box = (b: unknown): Box => { const x = obj(b, 'Position'); return { x: num(x.x, 'x'), y: num(x.y, 'y'), w: num(x.w, 'Width'), h: num(x.h, 'Height') } }
    const id = str(o.id, 'Component id', 60)
    if (ids.has(id)) throw new Invalid('Two components share an id')
    ids.add(id)
    return { id, title: str(o.title, 'Title', 80), view: one(o.view, VIEWS, 'View'), query: readQuery(o.query), wide: box(o.wide), medium: box(o.medium), narrow: box(o.narrow) }
  })
}
