import { addDays, daysBetween } from './dates.ts'
import { isPlanned } from './query.ts'
import { EMPTY_PLAN, isSpendCategory, type Plan, type Renewal, type RenewalCadence, type RenewalMark, type Txn } from './types.ts'

const CADENCES: { id: RenewalCadence; min: number; max: number; days: number; charges: number; perMonth: number }[] = [
  { id: 'weekly', min: 6, max: 8, days: 7, charges: 4, perMonth: 52 / 12 },
  { id: 'monthly', min: 26, max: 35, days: 30, charges: 3, perMonth: 1 },
  { id: 'yearly', min: 350, max: 380, days: 365, charges: 2, perMonth: 1 / 12 },
]
/** Names that are nearly always subscriptions, so two charges a month apart are enough. */
const KNOWN = /netflix|spotify|disney|crave|prime|youtube|apple\.com|icloud|google|patreon|audible|adobe|microsoft|dropbox|openai|chatgpt|claude|anthropic|playstation|xbox|nintendo|gym|goodlife|fitness|membership|subscription/i

function nextAfter(date: string, cadence: RenewalCadence): string {
  if (cadence === 'weekly') return addDays(date, 7)
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const target = cadence === 'monthly' ? new Date(Date.UTC(y, m, 1)) : new Date(Date.UTC(y + 1, m - 1, 1))
  // The 31st renews on the 30th, or the 28th, in shorter months.
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(d, last))
  return target.toISOString().slice(0, 10)
}

function cadenceOf(txns: Txn[]): RenewalCadence | null {
  const gaps = txns.slice(1).map((t, i) => daysBetween(txns[i]!.date, t.date))
  const amounts = txns.map((t) => -t.amountCents).sort((a, b) => a - b)
  const mid = amounts[Math.floor(amounts.length / 2)]!
  if (amounts.some((a) => a < mid * 0.6 || a > mid * 1.6)) return null
  for (const c of CADENCES) {
    const enough = txns.length >= (c.id === 'monthly' && KNOWN.test(txns[0]!.merchant) ? 2 : c.charges)
    if (enough && gaps.every((g) => g >= c.min && g <= c.max)) return c.id
  }
  return null
}

export const renewalKey = (t: Txn) => t.merchant.toLowerCase()

/** Finds charges that repeat on a schedule, and folds in what the person said about them. */
export function findRenewals(txns: Txn[], marks: RenewalMark[], today: string, plan: Plan = EMPTY_PLAN): Renewal[] {
  const planned = isPlanned(plan)
  const byMerchant = new Map<string, Txn[]>()
  for (const t of txns) {
    if (t.amountCents >= 0 || !isSpendCategory(t.category)) continue
    const key = renewalKey(t)
    byMerchant.set(key, [...(byMerchant.get(key) ?? []), t])
  }
  const mark = new Map(marks.map((m) => [m.key, m]))
  const out: Renewal[] = []
  const add = (key: string, list: Txn[], cadence: RenewalCadence) => {
    const m = mark.get(key)
    if (m?.status === 'ignored') return
    const last = list.at(-1)!
    const amount = -last.amountCents
    // Only a price that was steady before can "go up". A hydro bill just varies.
    const before = list.slice(0, -1).slice(-3).map((t) => -t.amountCents)
    const steady = before.length > 0 && before.every((a) => a === before[0])
    const next = nextAfter(last.date, cadence)
    const spec = CADENCES.find((c) => c.id === cadence)!
    const late = daysBetween(next, today)
    const years = new Map<string, number>()
    for (const t of list) years.set(t.date.slice(0, 4), (years.get(t.date.slice(0, 4)) ?? 0) - t.amountCents)
    out.push({
      key, name: last.merchant, cadence, amountCents: amount, monthlyCents: Math.round(amount * spec.perMonth),
      lastDate: last.date, nextDate: next, status: m?.status ?? 'found',
      wasCents: steady && amount > before[0]! * 1.01 ? before[0]! : null,
      isNew: list.length <= 3 && cadence !== 'yearly' && daysBetween(list[0]!.date, today) <= 95 && txns.some((t) => t.accountId === last.accountId && t.date < addDays(list[0]!.date, -spec.days)),
      ended: late > Math.max(7, spec.days * 0.4),
      chargedAfterCancel: m?.status === 'cancelled' && last.date > m.at,
      bill: planned(last),
      yearlyCents: Math.round(amount * spec.perMonth * 12),
      totalCents: list.reduce((s, t) => s - t.amountCents, 0),
      since: list[0]!.date,
      byYear: [...years].map(([year, cents]) => ({ year, cents })).sort((a, b) => b.year.localeCompare(a.year)),
      txnIds: list.map((t) => t.id),
    })
  }
  for (const [key, all] of byMerchant) {
    const list = all.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
    const cadence = mark.get(key)?.cadence ?? cadenceOf(list)
    if (cadence) { add(key, list, cadence); continue }
    // One shop can bill several subscriptions, so look at each price on its own.
    const byPrice = new Map<number, Txn[]>()
    for (const t of list) byPrice.set(t.amountCents, [...(byPrice.get(t.amountCents) ?? []), t])
    for (const [price, same] of byPrice) {
      const c = cadenceOf(same)
      if (c) add(`${key}|${-price}`, same, c)
    }
  }
  return out.sort((a, b) => a.nextDate.localeCompare(b.nextDate) || a.name.localeCompare(b.name))
}

export const activeRenewals = (rs: Renewal[]) => rs.filter((r) => !r.ended && r.status !== 'cancelled')

export const subscriptions = (rs: Renewal[]) => activeRenewals(rs).filter((r) => !r.bill)

export const ALERT_DAYS = 3
export interface Alert { id: string; key: string; kind: 'back' | 'price' | 'soon' | 'new'; renewal: Renewal }
/** Things about renewing expenses worth interrupting for, most urgent first. */
export function renewalAlerts(rs: Renewal[], dismissed: string[], today: string): Alert[] {
  const hidden = new Set(dismissed)
  const recent = (r: Renewal) => daysBetween(r.lastDate, today) <= 35
  const all = rs.flatMap((r): Alert[] => {
    const make = (kind: Alert['kind'], stamp: string): Alert => ({ id: `${kind}:${r.key}:${stamp}`, key: r.key, kind, renewal: r })
    if (r.status === 'cancelled') return r.chargedAfterCancel ? [make('back', r.lastDate)] : []
    if (r.ended) return []
    const days = daysBetween(today, r.nextDate)
    return [
      ...(r.wasCents !== null && recent(r) ? [make('price', r.lastDate)] : []),
      // Rent comes round every month. Only its price is news.
      ...(!r.bill && days >= 0 && days <= ALERT_DAYS ? [make('soon', r.nextDate)] : []),
      ...(!r.bill && r.isNew && r.status === 'found' ? [make('new', r.since)] : []),
    ]
  })
  const order = ['back', 'price', 'soon', 'new']
  return all.filter((a) => !hidden.has(a.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.renewal.nextDate.localeCompare(b.renewal.nextDate))
}
