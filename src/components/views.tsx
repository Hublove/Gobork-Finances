import { useMemo, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { addDays, daysBetween, fmtDate, weekday } from '../../shared/dates.ts'
import { budgets, group, measure, loanNow, monthsToPayOff, overTime, payWeek, previousRange, resolveRange, select, type Slice } from '../../shared/query.ts'
import { activeRenewals } from '../../shared/renewals.ts'
import type { Widget } from '../../shared/types.ts'
import { colorVar, money, plural, round } from '../format.ts'
import { useApp } from '../state.tsx'
import { cn, Dot, useSize } from './ui.tsx'

/** Everything a component needs, worked out from its own query. */
export function useQuery(w: Widget) {
  const { data, today } = useApp()
  return useMemo(() => {
    const range = resolveRange(w.query, today, data.plan.payday, data.transactions)
    const txns = select(data.transactions, w.query, range)
    return { range, txns, today, payday: data.plan.payday }
  }, [w.query, data, today])
}
const show = (w: Widget, v: number) => (w.query.measure === 'count' ? v.toLocaleString('en-CA') : round(v))
export const RANGE_NAMES = {
  'this-week': 'This pay week', 'last-week': 'Last pay week', '4-weeks': 'Last 4 pay weeks', '12-weeks': 'Last 12 pay weeks', 'this-month': 'This month',
  'last-month': 'Last month', 'this-year': 'This year', all: 'All time', custom: 'Custom dates',
} as const
const Nothing = ({ children = 'Nothing here for these filters.' }: { children?: ReactNode }) => <p className="m-auto max-w-[26ch] text-center text-sm text-ink-2">{children}</p>

export function SafeToSpend() {
  const { data, today } = useApp()
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const p = payWeek(data.transactions, data.plan, today)
  const nextPay = fmtDate(addDays(p.end, 1), { weekday: 'long' })
  if (p.left === null) {
    return (
      <div ref={ref} className="flex h-full flex-col justify-between">
        <p className="text-[15px] font-medium" style={{ color: 'var(--hero-ink-2)' }}>Left to spend</p>
        <a href="#plan" className={cn('font-semibold underline decoration-2 underline-offset-4', width > 300 ? 'text-2xl' : 'text-base')}>Add your pay to see this</a>
      </div>
    )
  }
  const over = p.left < 0
  const tone = p.state === 'over' ? 'var(--coral)' : p.state === 'fast' ? 'var(--honey)' : 'var(--mint)'
  const share = p.allowance! > 0 ? Math.min(1, Math.max(0, p.left / p.allowance!)) : 0
  const compact = width < 240 || height < 130
  const days = height > 300 && width > 280
  const peak = Math.max(...p.days.map((d) => d.spent), 1)
  const big = Math.min(width / 4.2, height * (days ? 0.27 : 0.42), 116)
  const say = over ? `Over for this week. Pay lands ${nextPay}.`
    : p.state === 'fast' ? `Going a bit fast. ${round(p.perDay!)} a day gets you to ${nextPay}.`
    : `About ${round(p.perDay!)} a day until ${nextPay}.`
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col justify-between gap-2">
      <div>
        <p className={cn('font-medium', compact ? 'text-[13px]' : 'text-[15px]')} style={{ color: 'var(--hero-ink-2)' }}>{over ? 'Over this week' : 'Left to spend'}</p>
        <p className="font-semibold leading-none tracking-[-0.04em]" style={{ fontSize: Math.max(28, big), color: tone }}>{round(Math.abs(p.left))}</p>
        {!compact && <p className="mt-2.5 text-[17px] font-medium leading-snug">{say}</p>}
      </div>
      {days && (
        <div className="flex min-h-0 flex-1 items-end gap-2 pt-2" role="img" aria-label={`Spent each day: ${p.days.filter((d) => d.date <= today).map((d) => `${fmtDate(d.date, { weekday: 'short' })} ${round(d.spent)}`).join(', ')}`}>
          {p.days.map((d) => (
            <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${fmtDate(d.date, { weekday: 'long' })}: ${money(d.spent)}`}>
              <span className="text-[13px] font-medium" style={{ color: d.date === today ? 'var(--hero-ink)' : 'var(--hero-ink-2)' }}>{d.date <= today ? round(d.spent) : ''}</span>
              <span className="w-full max-w-14 rounded-t-md transition-[height]" style={d.date > today
                ? { height: 3, background: 'var(--hero-track)' }
                : { height: `${Math.max(3, (Math.max(0, d.spent) / peak) * 62)}%`, minHeight: 3, background: d.date === today ? tone : 'color-mix(in oklab, var(--mint) 45%, var(--hero))' }} />
              <span className={cn('text-[13px]', d.date === today && 'font-bold')} style={{ color: d.date === today ? 'var(--hero-ink)' : 'var(--hero-ink-2)' }}>{d.date === today ? 'Today' : fmtDate(d.date, { weekday: 'short' })}</span>
            </div>
          ))}
        </div>
      )}
      <div>
        <div className="h-3 overflow-hidden rounded-full" style={{ background: 'var(--hero-track)' }}><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${share * 100}%`, background: tone }} /></div>
        {!compact && <p className="mt-2 text-sm" style={{ color: 'var(--hero-ink-2)' }}>{round(p.spent)} spent of {round(p.allowance!)}{p.setAside > 0 && width > 380 ? `, after ${round(p.setAside)} set aside for bills and savings` : ''}</p>}
      </div>
    </div>
  )
}

export function NumberView({ w }: { w: Widget }) {
  const { data } = useApp()
  const { range, txns, today } = useQuery(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const value = measure(txns, w.query)
  const before = previousRange(w.query, range, today)
  const hasBefore = before && data.transactions.some((t) => t.date < before.from)
  const diff = hasBefore ? value - measure(select(data.transactions, w.query, before), w.query) : null
  const good = diff !== null && (w.query.measure === 'income' || w.query.measure === 'net' ? diff > 0 : diff < 0)
  const text = show(w, value)
  return (
    <div ref={ref} className="flex h-full flex-col justify-end">
      <p className="font-semibold leading-none tracking-[-0.035em]" style={{ fontSize: Math.max(24, Math.min((width / text.length) * 1.7, height * 0.55, 96)) }}>{text}</p>
      {diff !== null && height > 58 && (
        <p className={cn('mt-1.5 truncate text-[13px] font-medium', diff === 0 ? 'text-ink-2' : good ? 'text-good' : 'text-bad')} title="Compared with the same point in the period before">
          {diff === 0 ? 'Same as last time' : `${show(w, Math.abs(diff))} ${diff > 0 ? 'more' : 'less'}${width > 150 ? ' than last time' : ''}`}
        </p>
      )}
    </div>
  )
}

function useSlices(w: Widget) {
  const { data } = useApp()
  const { txns } = useQuery(w)
  const slices = group(txns, w.query, data)
  const color = (s: Slice) => (w.query.groupBy === 'category' ? colorVar(data.categories.find((c) => c.id === s.key)?.color) : 'var(--accent)')
  return { slices, color }
}
export function BarsView({ w }: { w: Widget }) {
  const { slices, color } = useSlices(w)
  const [ref, { height, width }] = useSize<HTMLDivElement>()
  const fit = Math.max(1, Math.floor(height / 40))
  const top = slices.slice(0, fit)
  const row = Math.min(64, height / Math.max(1, top.length))
  const peak = Math.max(...slices.map((s) => Math.abs(s.value)), 1)
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col gap-0 overflow-hidden">
      {!slices.length && (w.query.groupBy === 'tag' ? <Nothing>No tagged purchases for these filters.</Nothing> : <Nothing />)}
      {top.map((s) => (
        <div key={s.key} style={{ height: row }} className="flex shrink-0 flex-col justify-center gap-1" title={`${s.label}: ${w.query.measure === 'count' ? s.value : money(s.value)}`}>
          <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate">{s.label}</span><span className={cn('font-semibold', width < 120 && 'hidden')}>{show(w, s.value)}</span></div>
          <div className="h-2"><div className="h-full min-w-1 rounded-r-[4px] transition-[width] duration-500" style={{ width: `${(Math.abs(s.value) / peak) * 100}%`, background: color(s) }} /></div>
        </div>
      ))}
    </div>
  )
}
export function ShareView({ w }: { w: Widget }) {
  const { slices: all, color } = useSlices(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const { data } = useApp()
  const positive = all.filter((s) => s.value > 0)
  const rest = positive.slice(5).reduce((n, s) => n + s.value, 0)
  const slices = [...positive.slice(0, 5), ...(rest ? [{ key: '…', label: 'Everything else', value: rest }] : [])]
  const total = slices.reduce((n, s) => n + s.value, 0)
  // Without category colours, neighbours still need telling apart.
  const paint = (s: Slice, i: number) => (s.key === '…' ? 'var(--c0)' : w.query.groupBy === 'category' && data.categories.some((c) => c.id === s.key) ? color(s) : colorVar(i + 1))
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
      {!total ? <Nothing /> : <>
        <div className="flex h-7 shrink-0 gap-0.5">
          {slices.map((s, i) => <span key={s.key} className="h-full rounded-[4px]" title={`${s.label}: ${show(w, s.value)}, ${Math.round((s.value / total) * 100)}%`} style={{ flex: `${s.value} 0 3px`, background: paint(s, i) }} />)}
        </div>
        <ul className={cn('grid min-h-0 content-start gap-x-5 overflow-hidden text-sm', width > 380 && 'grid-cols-2')}>
          {slices.slice(0, Math.max(1, Math.floor((height - 40) / 26) * (width > 380 ? 2 : 1))).map((s, i) => (
            <li key={s.key} className="flex h-[26px] items-center gap-2"><span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: paint(s, i) }} /><span className="truncate">{s.label}</span><span className="ml-auto font-semibold">{Math.round((s.value / total) * 100)}%</span></li>
          ))}
        </ul>
      </>}
    </div>
  )
}

export function TimeView({ w }: { w: Widget }) {
  const { range, txns, today, payday } = useQuery(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const all = overTime(txns, w.query, range, payday).filter((b) => b.start <= today)
  // Skip the empty run before the first import.
  const first = all.findIndex((b) => b.value !== 0)
  const rows = first > 0 && w.query.range !== 'custom' ? all.slice(first) : all
  const label = (d: string) => (w.query.bucket === 'month' ? fmtDate(d, { month: 'short' }) : fmtDate(d))
  const long = (d: string) => (w.query.bucket === 'month' ? fmtDate(d, { month: 'long', year: 'numeric' }) : w.query.bucket === 'week' ? `${fmtDate(d)} to ${fmtDate(addDays(d, 6))}` : fmtDate(d, { weekday: 'long', month: 'short', day: 'numeric' }))
  const tiny = width < 200 || height < 110
  return (
    <div ref={ref} className="flex h-full min-h-0" role="img" aria-label={rows.map((r) => `${long(r.start)}: ${show(w, r.value)}`).join('; ')}>
      {first < 0 ? <Nothing /> : width > 0 && (
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 6, right: 0, bottom: 0, left: 0 }} accessibilityLayer>
            {!tiny && <CartesianGrid vertical={false} stroke="var(--line)" />}
            <XAxis dataKey="start" hide={tiny} tickFormatter={label} tick={{ fill: 'var(--ink-2)', fontSize: 12 }} tickLine={false} axisLine={{ stroke: 'var(--line)' }} minTickGap={14} height={22} />
            <YAxis hide={tiny || width < 280} width={48} tickCount={4} tickFormatter={(v: number) => show(w, v)} tick={{ fill: 'var(--ink-2)', fontSize: 12 }} tickLine={false} axisLine={false} />
            <Tooltip cursor={{ fill: 'var(--soft)', opacity: 0.6 }} content={({ active, payload }) => {
              const row = payload?.[0]?.payload as (typeof rows)[number] | undefined
              return active && row ? <div className="rounded-xl border border-line bg-surface px-3 py-2 text-sm"><p className="text-base font-semibold">{show(w, row.value)}</p><p className="text-ink-2">{long(row.start)}</p></div> : null
            }} />
            <Bar dataKey="value" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {rows.map((r, i) => <Cell key={r.start} fill={i === rows.length - 1 && range.to >= today ? 'var(--accent)' : 'color-mix(in oklab, var(--accent) 45%, var(--surface))'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}

export function CalendarView({ w }: { w: Widget }) {
  const { range, txns, today, payday } = useQuery(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const byDay = new Map(overTime(txns, { ...w.query, bucket: 'day' }, range, payday).map((d) => [d.start, d.value]))
  const lead = (weekday(range.from) - payday + 7) % 7
  const total = lead + daysBetween(range.from, range.to) + 1
  const weeks = Math.ceil(total / 7)
  const fit = Math.max(1, Math.floor((height - 20) / 22))
  const from = addDays(range.from, -lead + Math.max(0, weeks - fit) * 7)
  const cells = Array.from({ length: Math.min(weeks, fit) * 7 }, (_, i) => addDays(from, i))
  const peak = Math.max(...byDay.values(), 1)
  const step = (v: number) => (v <= 0 ? 0 : Math.ceil(Math.sqrt(v / peak) * 4))
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col gap-1">
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-ink-2">{Array.from({ length: 7 }, (_, i) => <span key={i}>{fmtDate(addDays(from, i), { weekday: width > 260 ? 'short' : 'narrow' })}</span>)}</div>
      <div className="grid min-h-0 flex-1 grid-cols-7 gap-1" style={{ gridTemplateRows: `repeat(${cells.length / 7}, minmax(0, 1fr))` }}>
        {cells.map((d) => {
          const out = d < range.from || d > range.to
          const v = byDay.get(d) ?? 0
          const s = d > today ? 0 : step(v)
          return (
            <span key={d} title={out ? undefined : `${fmtDate(d, { weekday: 'long', month: 'short', day: 'numeric' })}: ${show(w, v)}`}
              className={cn('grid place-items-center overflow-hidden rounded-md text-xs', out && 'invisible', d === today && 'font-bold ring-2 ring-inset ring-accent', d > today && 'opacity-50')}
              style={{ background: s ? `color-mix(in oklab, var(--accent) ${[0, 18, 38, 62, 90][s]}%, var(--surface))` : 'var(--sunken)', color: s === 4 ? 'var(--on-accent)' : s ? 'var(--ink)' : 'var(--ink-2)' }}>
              {width > 330 && height > 240 && s > 0 ? show(w, v) : Number(d.slice(8))}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export function ListView({ w }: { w: Widget }) {
  const { category } = useApp()
  const { txns } = useQuery(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const rows = (w.query.sort === 'biggest' ? [...txns].sort((a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents)) : txns).slice(0, Math.max(1, Math.floor(height / 44)))
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      {!rows.length && <Nothing />}
      {rows.map((t) => (
        <div key={t.id} className="flex h-11 shrink-0 items-center gap-2.5 text-sm">
          {width > 160 && <Dot color={category(t.category)?.color} />}
          <span className="min-w-0"><span className="block truncate font-medium leading-tight">{t.merchant}</span>{width > 160 && <span className="block truncate text-[13px] leading-tight text-ink-2">{fmtDate(t.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>}</span>
          <span className={cn('ml-auto font-semibold', t.amountCents > 0 && 'text-good')}>{t.amountCents > 0 ? '+' : ''}{width > 200 ? money(Math.abs(t.amountCents)) : round(Math.abs(t.amountCents))}</span>
        </div>
      ))}
    </div>
  )
}

export function BudgetsView({ w }: { w: Widget }) {
  const { data, today } = useApp()
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const all = budgets(data.transactions, data.categories, data.plan.payday, today).filter((b) => !w.query.categories.length || w.query.categories.includes(b.category.id)).sort((a, b) => b.spent / b.budget - a.spent / a.budget)
  const top = all.slice(0, Math.max(1, Math.floor(height / 52)))
  const row = Math.min(76, height / Math.max(1, top.length))
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      {!all.length && <Nothing><a className="font-semibold text-accent underline underline-offset-4" href="#sorting">Set a budget</a> to see it here.</Nothing>}
      {top.map((b) => (
        <div key={b.category.id} style={{ height: row }} className="flex shrink-0 flex-col justify-center gap-1.5" title={`${money(b.spent)} of ${money(b.budget)} this ${b.category.budgetPeriod === 'week' ? 'pay week' : 'month'}`}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate font-medium">{b.category.name}</span>
            <span className={cn('whitespace-nowrap', b.state === 'over' ? 'font-semibold text-bad' : 'text-ink-2')}>{b.state === 'over' ? `${round(-b.left)} over` : `${round(b.left)} left`}{width > 250 && ` ${b.category.budgetPeriod === 'week' ? 'this week' : 'this month'}`}</span>
          </div>
          <div className="h-2.5 overflow-hidden rounded-full bg-soft"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, (b.spent / b.budget) * 100))}%`, background: b.state === 'over' ? 'var(--critical)' : b.state === 'close' ? 'var(--warning)' : 'var(--accent)' }} /></div>
        </div>
      ))}
    </div>
  )
}

export const when = (date: string, today: string) => {
  const n = daysBetween(today, date)
  return n < 0 ? 'due now' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 14 ? `in ${n} days` : fmtDate(date)
}
export function RenewalsView({ w }: { w: Widget }) {
  const { renewals, data, today } = useApp()
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const accounts = new Map(data.transactions.map((t) => [t.id, t.accountId]))
  const live = activeRenewals(renewals).filter((r) => !w.query.accounts.length || w.query.accounts.includes(accounts.get(r.txnIds.at(-1)!)!))
  const total = live.reduce((s, r) => s + r.monthlyCents, 0)
  const rows = Math.floor((height - 40) / 40)
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      {!live.length ? <Nothing>No repeating charges spotted yet.</Nothing> : <>
        <p className="mt-auto flex h-10 shrink-0 items-baseline gap-1.5"><span className="text-[28px] font-semibold leading-none tracking-tight">{round(total)}</span><span className="text-sm text-ink-2">a month</span></p>
        {width > 170 && rows > 0 && <div className="min-h-0 flex-1">{live.slice(0, rows).map((r) => (
          <div key={r.key} className="flex h-10 items-center gap-2 text-sm">
            <span className="truncate font-medium">{r.name}</span>
            {r.wasCents !== null ? <Flag>Price up</Flag> : r.isNew ? <Flag>New</Flag> : null}
            <span className="ml-auto whitespace-nowrap text-ink-2">{when(r.nextDate, today)}</span>
            {width > 260 && <span className="w-16 text-right font-semibold">{money(r.amountCents)}</span>}
          </div>
        ))}</div>}
      </>}
    </div>
  )
}
export const Flag = ({ children }: { children: ReactNode }) => <span className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold text-[#3d2a00]" style={{ background: 'var(--honey)' }}>{children}</span>

export function LoanView() {
  const { data, today } = useApp()
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const { loan } = data.plan
  const now = loanNow(data.transactions, loan, today)
  const months = monthsToPayOff({ ...loan, balanceCents: now?.cents ?? null })
  if (!now) return <div ref={ref} className="flex h-full"><Nothing><a className="font-semibold text-accent underline underline-offset-4" href="#plan">Add your loan</a></Nothing></div>
  const done = months !== null && Number.isFinite(months) ? fmtDate(`${Number(today.slice(0, 4)) + Math.floor((Number(today.slice(5, 7)) - 1 + months) / 12)}-${String(((Number(today.slice(5, 7)) - 1 + months) % 12) + 1).padStart(2, '0')}-01`, { month: 'short', year: 'numeric' }) : null
  return (
    <div ref={ref} className="flex h-full flex-col justify-end">
      <p className="font-semibold leading-none tracking-tight" style={{ fontSize: Math.max(22, Math.min(width / 5, height * 0.5, 56)) }}>{round(now.cents)}</p>
      {height > 48 && <p className="mt-1.5 truncate text-[13px] text-ink-2">{now.cents === 0 ? 'Paid off' : months === Infinity ? "Payment doesn't cover the interest" : done ? `Paid off around ${done}` : 'Add rate and payment for a finish date'}</p>}
    </div>
  )
}

export function ViewBody({ w }: { w: Widget }) {
  switch (w.view) {
    case 'left': return <SafeToSpend />
    case 'number': return <NumberView w={w} />
    case 'bars': return <BarsView w={w} />
    case 'share': return <ShareView w={w} />
    case 'time': return <TimeView w={w} />
    case 'calendar': return <CalendarView w={w} />
    case 'list': return <ListView w={w} />
    case 'budgets': return <BudgetsView w={w} />
    case 'renewals': return <RenewalsView w={w} />
    case 'loan': return <LoanView />
  }
}
export { plural }
