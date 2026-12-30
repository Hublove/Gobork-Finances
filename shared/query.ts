import { addDays, addMonths, daysBetween, localDate, monthStart, weekStart } from './dates.ts'
import type { AccountData } from './accounts.ts'
import { isSpendCategory, type Bill, type Cadence, type Category, type Plan, type Query, type Snapshot, type Txn } from './types.ts'

export const DEFAULT_QUERY: Query = {
  measure: 'spent', range: 'this-week', from: null, to: null, accounts: [], categories: [], tags: [],
  search: '', minCents: null, groupBy: 'category', bucket: 'week', sort: 'newest',
}

export const isSpend = (t: Txn) => isSpendCategory(t.category)

export function resolveRange(q: Query, today: string, payday: number, txns: Txn[] = []): { from: string; to: string } {
  const week = weekStart(today, payday)
  switch (q.range) {
    case 'this-week': return { from: week, to: addDays(week, 6) }
    case 'last-week': return { from: addDays(week, -7), to: addDays(week, -1) }
    case '4-weeks': return { from: addDays(week, -21), to: addDays(week, 6) }
    case '12-weeks': return { from: addDays(week, -77), to: addDays(week, 6) }
    case 'this-month': return { from: monthStart(today), to: addDays(addMonths(today, 1), -1) }
    case 'last-month': return { from: addMonths(today, -1), to: addDays(monthStart(today), -1) }
    case 'this-year': return { from: `${today.slice(0, 4)}-01-01`, to: `${today.slice(0, 4)}-12-31` }
    case 'custom': return { from: q.from ?? '0000-01-01', to: q.to ?? today }
    case 'all': {
      let from = today, to = today
      for (const t of txns) { if (t.date < from) from = t.date; if (t.date > to) to = t.date }
      return { from, to }
    }
  }
}

/** Every transaction a component's filters let through. */
export function select(txns: Txn[], q: Query, range: { from: string; to: string }): Txn[] {
  const words = q.search.trim().toLowerCase()
  return txns.filter((t) => {
    if (t.date < range.from || t.date > range.to) return false
    if (q.accounts.length && !q.accounts.includes(t.accountId)) return false
    if (q.tags.length && !t.tags.some((x) => q.tags.includes(x.id))) return false
    if (q.categories.length) { if (!q.categories.includes(t.category)) return false }
    else if (t.category === 'transfer') return false
    if (q.measure === 'spent' || q.measure === 'count') { if (!isSpend(t)) return false }
    else if (q.measure === 'income' && t.category !== 'income') return false
    if (q.minCents !== null && Math.abs(t.amountCents) < q.minCents) return false
    return !words || t.merchant.toLowerCase().includes(words) || t.description.toLowerCase().includes(words)
  })
}

export function measure(txns: Txn[], q: Pick<Query, 'measure'>): number {
  if (q.measure === 'count') return txns.filter((t) => t.amountCents < 0).length
  const sum = txns.reduce((s, t) => s + t.amountCents, 0)
  return q.measure === 'spent' ? -sum || 0 : sum
}

export interface Slice { key: string; label: string; value: number }

const keysOf = (t: Txn, by: Query['groupBy']) => (by === 'category' ? [t.category] : by === 'merchant' ? [t.merchant] : by === 'account' ? [String(t.accountId)] : t.tags.map((x) => String(x.id)))
/** The transactions behind some of the groups. */
export const inGroups = (txns: Txn[], q: Query, keys: string[]) => txns.filter((t) => keysOf(t, q.groupBy).some((k) => keys.includes(k)))

/** Grouped by tag, a purchase with two tags counts under both, so those groups can add up to more than the total. */
export function group(txns: Txn[], q: Query, names: Pick<Snapshot, 'accounts' | 'categories' | 'tags'>): Slice[] {
  const buckets = new Map<string, Txn[]>()
  for (const t of txns) {
    for (const key of keysOf(t, q.groupBy)) {
      const list = buckets.get(key)
      if (list) list.push(t)
      else buckets.set(key, [t])
    }
  }
  const named = q.groupBy === 'category' ? names.categories : q.groupBy === 'account' ? names.accounts : q.groupBy === 'tag' ? names.tags : []
  return [...buckets]
    .map(([key, entries]) => ({
      key,
      label: named.find((n) => String(n.id) === key)?.name ?? key,
      value: measure(entries, q),
    }))
    .filter((s) => s.value !== 0)
    .sort((a, b) => b.value - a.value)
}

/** The last day of a bucket that starts on this day. */
export const bucketEnd = (start: string, bucket: Query['bucket']) => (bucket === 'day' ? start : bucket === 'week' ? addDays(start, 6) : addDays(addMonths(start, 1), -1))

/** One entry per day, pay week or month, including the empty ones. */
export function overTime(txns: Txn[], q: Query, range: { from: string; to: string }, payday: number): { start: string; value: number }[] {
  const startOf = (d: string) => (q.bucket === 'day' ? d : q.bucket === 'week' ? weekStart(d, payday) : monthStart(d))
  const next = (d: string) => (q.bucket === 'day' ? addDays(d, 1) : q.bucket === 'week' ? addDays(d, 7) : addMonths(d, 1))
  // An open-ended custom range starts at the first transaction, not year zero.
  const first = txns.reduce((m, t) => (t.date < m ? t.date : m), range.to)
  const from = range.from < first && range.from < '1990' ? first : range.from
  const map = new Map<string, Txn[]>()
  for (let d = startOf(from); d <= range.to; d = next(d)) map.set(d, [])
  for (const t of txns) map.get(startOf(t.date))?.push(t)
  return [...map].map(([start, list]) => ({ start, value: measure(list, q) }))
}

/** The same length of time just before, up to the same point, so half a week isn't compared with a whole one. */
export function previousRange(q: Query, range: { from: string; to: string }, today: string): { from: string; to: string } | null {
  if (q.range === 'all' || (q.range === 'custom' && !q.from)) return null
  const end = today < range.to ? today : range.to
  const elapsed = daysBetween(range.from, end)
  if (elapsed < 0) return null
  const from =
    q.range === 'this-month' || q.range === 'last-month' ? addMonths(range.from, -1)
    : q.range === 'this-year' ? addMonths(range.from, -12)
    : addDays(range.from, -(daysBetween(range.from, range.to) + 1))
  const to = addDays(from, elapsed)
  return { from, to: to < range.from ? to : addDays(range.from, -1) }
}

// ---- Budgets -----------------------------------------------------------------

export interface BudgetStatus { category: Category; /** The purchases it counted. */ txns: Txn[]; spent: number; budget: number; left: number; daysLeft: number; state: 'over' | 'close' | 'ok' }

export function budgets(txns: Txn[], categories: Category[], payday: number, today: string): BudgetStatus[] {
  return categories.filter((c) => c.budgetCents !== null && c.budgetCents > 0 && isSpendCategory(c.id)).map((category) => {
    const range = resolveRange({ ...DEFAULT_QUERY, range: category.budgetPeriod === 'week' ? 'this-week' : 'this-month' }, today, payday)
    const budget = category.budgetCents!
    const inside = txns.filter((t) => t.category === category.id && t.date >= range.from && t.date <= range.to)
    const spent = -inside.reduce((s, t) => s + t.amountCents, 0) || 0
    return { category, txns: inside, spent, budget, left: budget - spent, daysLeft: daysBetween(today, range.to) + 1, state: spent > budget ? 'over' : spent >= budget * 0.8 ? 'close' : 'ok' }
  })
}

// ---- The pay week ----------------------------------------------------------

const PER_YEAR: Record<Cadence, number> = { weekly: 52, biweekly: 26, monthly: 12, yearly: 1 }
export const weeklyCost = (b: Pick<Bill, 'amountCents' | 'cadence'>) => Math.round((b.amountCents * PER_YEAR[b.cadence]) / 52)

const contains = (t: Txn, text: string) => t.description.toLowerCase().includes(text) || t.merchant.toLowerCase().includes(text)
/** Whether a transaction is one of the fixed bills on the Plan page. */
export function isBill(plan: Plan) {
  const texts = plan.bills.map((b) => b.match.trim().toLowerCase()).filter(Boolean)
  return (t: Txn) => texts.some((m) => contains(t, m))
}
/** Bills and loan payments: costs already known about, not choices made in a shop. */
export function isPlanned(plan: Plan) {
  const bill = isBill(plan)
  const loan = plan.loan.match.trim().toLowerCase()
  return (t: Txn) => t.category === 'loan' || bill(t) || (loan !== '' && contains(t, loan))
}

export interface PayWeek {
  start: string
  end: string
  daysLeft: number
  /** Pay minus bills, loan and savings: what is free to spend each week. Null until pay is filled in. */
  allowance: number | null
  setAside: number
  spent: number
  left: number | null
  perDay: number | null
  /** The purchases that count, and the ones already covered by money set aside. */
  txns: Txn[]
  covered: Txn[]
  days: { date: string; spent: number }[]
  state: 'over' | 'fast' | 'ok' | 'unknown'
}

export function payWeek(txns: Txn[], plan: Plan, today: string): PayWeek {
  const start = weekStart(today, plan.payday)
  const end = addDays(start, 6)
  const loanSetAside = plan.loan.monthlyPaymentCents ? weeklyCost({ amountCents: plan.loan.monthlyPaymentCents, cadence: 'monthly' }) : 0
  const setAside = plan.bills.reduce((s, b) => s + weeklyCost(b), 0) + loanSetAside + plan.weeklySavingsCents
  const bill = isBill(plan)
  const alreadySetAside = (t: Txn) => (loanSetAside > 0 && t.category === 'loan') || bill(t)
  const all = txns.filter((t) => t.date >= start && t.date <= end && isSpend(t))
  const covered = all.filter(alreadySetAside)
  const inWeek = all.filter((t) => !alreadySetAside(t))
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(start, i)
    return { date, spent: -inWeek.filter((t) => t.date === date).reduce((s, t) => s + t.amountCents, 0) || 0 }
  })
  const spent = days.reduce((s, d) => s + d.spent, 0)
  const daysLeft = daysBetween(today, end) + 1
  if (plan.weeklyPayCents === null) return { start, end, daysLeft, allowance: null, setAside, spent, left: null, perDay: null, txns: inWeek, covered, days, state: 'unknown' }
  const allowance = plan.weeklyPayCents - setAside
  const left = allowance - spent
  const state = left < 0 ? 'over' : allowance > 0 && left / allowance < daysLeft / 7 - 0.15 ? 'fast' : 'ok'
  return { start, end, daysLeft, allowance, setAside, spent, left, perDay: Math.max(0, Math.floor(left / daysLeft)), txns: inWeek, covered, days, state }
}

/** Months until a loan is paid off. Null when figures are missing, Infinity when the payment doesn't cover interest. */
export function monthsToPayOff({ balanceCents, ratePct, monthlyPaymentCents }: Pick<Plan['loan'], 'balanceCents' | 'ratePct' | 'monthlyPaymentCents'>): number | null {
  if (balanceCents === null || ratePct === null || !monthlyPaymentCents) return null
  if (balanceCents <= 0) return 0
  const r = ratePct / 1200
  if (r === 0) return Math.ceil(balanceCents / monthlyPaymentCents)
  if (monthlyPaymentCents <= balanceCents * r) return Infinity
  return Math.ceil(-Math.log(1 - (r * balanceCents) / monthlyPaymentCents) / Math.log(1 + r))
}

/** Whether a transaction is a payment on the student loan. */
export function isLoanPayment(loan: Plan['loan']) {
  const text = loan.match.trim().toLowerCase()
  return (t: Txn) => (text ? contains(t, text) : t.category === 'loan')
}

/** What is owed today: the balance that was typed in, plus daily interest, minus the payments since. */
export function loanNow(txns: Txn[], loan: Plan['loan'], today: string): { cents: number; paidCents: number; payments: number } | null {
  if (loan.balanceCents === null) return null
  if (!loan.asOf) return { cents: loan.balanceCents, paidCents: 0, payments: 0 }
  const isPayment = isLoanPayment(loan)
  const paid = txns
    .filter((t) => t.date > loan.asOf! && t.date <= today && isPayment(t))
    .sort((a, b) => a.date.localeCompare(b.date))
  let principal = loan.balanceCents
  let interest = 0
  let from = loan.asOf
  const accrue = (to: string) => { interest += (Math.max(0, principal) * (loan.ratePct ?? 0) * Math.max(0, daysBetween(from, to))) / 36_500; from = to }
  for (const t of paid) {
    accrue(t.date)
    // Payments cover interest first. A returned payment is money in, and goes back on.
    const toInterest = Math.min(interest, Math.max(0, -t.amountCents))
    interest -= toInterest
    principal -= -t.amountCents - toInterest
  }
  accrue(today)
  return { cents: Math.max(0, Math.round(principal + interest)), paidCents: -paid.reduce((s, t) => s + t.amountCents, 0) || 0, payments: paid.filter((t) => t.amountCents < 0).length }
}

/** Accounts with no file since the latest payday. New files are asked for once a week. */
export function filesDue(accounts: AccountData[], payday: number, today: string): { since: string; accounts: AccountData[] } {
  const since = weekStart(today, payday)
  return { since, accounts: accounts.filter((a) => !a.lastImportAt || localDate(a.lastImportAt) < since) }
}
