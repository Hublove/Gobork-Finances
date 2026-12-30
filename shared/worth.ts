import { addDays, daysBetween } from './dates.ts'
import { isLoanPayment, loanNow } from './query.ts'
import type { Account } from './accounts.ts'
import type { Plan, Txn, WorthItem } from './types.ts'

/** One thing that counts toward net worth. Cents are negative when it is owed. */
export interface WorthPart { key: string; name: string; kind: 'own' | 'owe'; cents: number }
export interface Worth {
  /** One a day from the first day everything is known, up to today. Empty until there is a balance to count. */
  points: { date: string; value: number }[]
  /** What each thing comes to today. */
  parts: WorthPart[]
  /** Things on the site that have no balance yet, so the line leaves them out. */
  missing: string[]
}

export const itemName = (i: Pick<WorthItem, 'name' | 'kind'>) => i.name.trim() || (i.kind === 'own' ? 'Something you own' : 'Something you owe')
const total = (txns: Txn[]) => txns.reduce((s, t) => s + t.amountCents, 0)
const least = (days: string[]) => days.reduce((a, b) => (a < b ? a : b))

/** What the loan was before the balance was typed in: payments go back on, and the interest between them comes off. */
function loanBefore(payments: Txn[], loan: Plan['loan'], day: string): number {
  let cents = loan.balanceCents!
  let from = loan.asOf!
  const rewind = (to: string) => { cents /= 1 + ((loan.ratePct ?? 0) * daysBetween(to, from)) / 36_500; from = to }
  for (const t of payments.filter((p) => p.date > day && p.date <= loan.asOf!).sort((a, b) => b.date.localeCompare(a.date))) {
    rewind(t.date)
    cents -= t.amountCents
  }
  rewind(day)
  return Math.max(0, Math.round(cents))
}

/**
 * Bank files list purchases, not balances. One balance typed in for each account is enough:
 * every other day follows from the money that went in and out before and after it.
 */
export function netWorth({ accounts, transactions, plan }: { accounts: Account[]; transactions: Txn[]; plan: Plan }, today: string): Worth {
  const { balances, items } = plan.worth
  const missing: string[] = []
  const known: { part: Omit<WorthPart, 'cents'>; on: (day: string, i: number) => number }[] = []
  /** The line can't start before these: the balance was already there, but the files don't go back further. */
  const limits: string[] = []
  const hints: string[] = []
  const later: ((days: string[]) => void)[] = []

  for (const a of accounts) {
    const typed = balances.find((b) => b.key === a.key)
    if (!typed) { missing.push(a.name); continue }
    const txns = transactions.filter((t) => t.accountId === a.id)
    const opening = typed.cents - total(txns.filter((t) => t.date <= typed.asOf))
    const first = least([typed.asOf, ...txns.map((t) => t.date)])
    hints.push(first)
    // An account that opened at zero was new, so it doesn't hold the others back.
    if (opening !== 0) limits.push(first)
    const values: number[] = []
    later.push((days) => {
      const byDay = new Map<string, number>()
      let sum = opening
      for (const t of txns) { if (t.date < days[0]!) sum += t.amountCents; else byDay.set(t.date, (byDay.get(t.date) ?? 0) + t.amountCents) }
      for (const d of days) { sum += byDay.get(d) ?? 0; values.push(sum) }
    })
    known.push({ part: { key: `account:${a.key}`, name: a.name, kind: a.side }, on: (_, i) => values[i]! })
  }

  const { loan } = plan
  if (loan.balanceCents !== null) {
    const payments = transactions.filter(isLoanPayment(loan))
    if (loan.asOf) hints.push(loan.asOf)
    known.push({ part: { key: 'loan', name: 'Student loan', kind: 'owe' }, on: (d) => -(loan.asOf && d < loan.asOf ? loanBefore(payments, loan, d) : loanNow(payments, loan, d)!.cents) })
  } else if (loan.monthlyPaymentCents) missing.push('Student loan')

  for (const item of items) {
    const entries = [...item.entries].sort((a, b) => a.date.localeCompare(b.date))
    if (!entries.length) { missing.push(itemName(item)); continue }
    hints.push(entries[0]!.date)
    const sign = item.kind === 'own' ? 1 : -1
    // Something they already had counts at its first value from the start, so typing it in doesn't look like a windfall.
    known.push({ part: { key: `item:${item.id}`, name: itemName(item), kind: item.kind }, on: (d) => sign * (entries.findLast((e) => e.date <= d)?.cents ?? (item.fresh ? 0 : entries[0]!.cents)) })
  }
  if (!known.length) return { points: [], parts: [], missing }

  const start = limits.length ? limits.reduce((a, b) => (a > b ? a : b)) : least([today, ...hints])
  const days: string[] = []
  for (let d = start < today ? start : today; d <= today; d = addDays(d, 1)) days.push(d)
  for (const f of later) f(days)
  return {
    points: days.map((date, i) => ({ date, value: known.reduce((s, k) => s + k.on(date, i), 0) })),
    parts: known.map((k) => ({ ...k.part, cents: k.on(today, days.length - 1) || 0 })),
    missing,
  }
}

/** Round numbers for the side of a chart, reaching past the lowest and highest value. */
export function scale(values: number[], lines: number): { lo: number; hi: number; step: number; ticks: number[] } {
  let lo = Math.min(...values), hi = Math.max(...values)
  // A flat line sits in the middle instead of filling the chart with nothing.
  const pad = Math.max(10_000, Math.abs(hi) * 0.02) - (hi - lo)
  if (pad > 0) { lo -= pad / 2; hi += pad / 2 }
  const rough = (hi - lo) / Math.max(1, lines)
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough)!
  lo = Math.floor(lo / step) * step
  hi = Math.ceil(hi / step) * step
  return { lo, hi, step, ticks: Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step) }
}
