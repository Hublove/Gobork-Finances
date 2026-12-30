import { lazy, Suspense, useMemo, type KeyboardEvent, type ReactNode } from 'react'
import { addDays, daysBetween, fmtDate, weekday } from '../../shared/dates.ts'
import { bucketEnd, budgets, group, inGroups, isPlanned, measure, loanNow, monthsToPayOff, overTime, payWeek, previousRange, resolveRange, select, type Slice } from '../../shared/query.ts'
import { subscriptions } from '../../shared/renewals.ts'
import type { Txn, Widget } from '../../shared/types.ts'
import { colorVar, money, plural, round } from '../format.ts'
import { useApp } from '../state.tsx'
import { cn, Dot, useSize } from './ui.tsx'
import { WorthView } from './Worth.tsx'

const TimeChart = lazy(() => import('./TimeChart.tsx'))

/** What tapping does on the dashboard. Left out in previews and while editing, where charts are only looked at. */
export interface Act {
  /** Opens the whole component. */
  open: () => void
  /** Opens only the purchases behind one bar, week or day. */
  pick: (label: string, txns: Txn[]) => void
}
/** A piece of a chart: a button when it leads somewhere, otherwise plain text with the same words for a screen reader. */
function Piece({ onPick, label, children, ...p }: { onPick?: () => void; label: string; children?: ReactNode; className?: string; style?: React.CSSProperties; tabIndex?: number }) {
  return onPick ? <button type="button" {...p} aria-label={label} title={label} onClick={onPick}>{children}</button> : <div {...p} title={label}><span className="sr-only">{label}</span><span aria-hidden className="contents">{children}</span></div>
}
/** One tab stop for a row or grid of buttons. Arrows move inside it. */
function arrows(e: KeyboardEvent<HTMLElement>, across = Infinity) {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across }[e.key]
  if (!by || !Number.isFinite(by)) return
  const all = [...e.currentTarget.querySelectorAll('button')]
  const next = all[all.indexOf(e.target as HTMLButtonElement) + by]
  if (next) { e.preventDefault(); next.focus() }
}

/** Everything a component needs, worked out from its own query. */
export function useQuery(w: Widget) {
  const { data, today } = useApp()
  return useMemo(() => {
    const range = resolveRange(w.query, today, data.plan.payday, data.transactions)
    const planned = isPlanned(data.plan)
    // Rent and the loan would top every list of big purchases, and they are no surprise.
    const skip = w.view === 'list' && w.query.sort === 'biggest' && !w.query.categories.length
    const txns = select(data.transactions, w.query, range).filter((t) => !skip || !planned(t))
    return { range, txns, today, payday: data.plan.payday }
  }, [w.query, data, today])
}
const show = (w: Widget, v: number) => (w.query.measure === 'count' ? v.toLocaleString('en-CA') : round(v))
export const RANGE_NAMES = {
  'this-week': 'This pay week', 'last-week': 'Last pay week', '4-weeks': 'Last 4 pay weeks', '12-weeks': 'Last 12 pay weeks', 'this-month': 'This month',
  'last-month': 'Last month', 'this-year': 'This year', all: 'All time', custom: 'Custom dates',
} as const
const Nothing = ({ children = 'Nothing here for these filters.' }: { children?: ReactNode }) => <p className="m-auto max-w-[26ch] text-center text-sm text-ink-2">{children}</p>

export function SafeToSpend({ act }: { act?: Act }) {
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
  const tone = p.state === 'over' ? 'var(--hero-bad)' : p.state === 'fast' ? 'var(--hero-warn)' : 'var(--hero-fill)'
  const share = p.allowance! > 0 ? Math.min(1, Math.max(0, p.left / p.allowance!)) : 0
  const compact = width < 240 || height < 130
  // With room to the side, the answer goes on the left and the days behind it on the right.
  const beside = width > 520 && height > 150
  const days = beside || (height > 300 && width > 280)
  const peak = Math.max(...p.days.map((d) => d.spent), 1)
  const big = beside ? Math.min(width / 9, height * 0.3, 68) : Math.min(width / 5, height * (days ? 0.2 : 0.4), 68)
  const lands = p.daysLeft === 1 ? 'tomorrow' : nextPay
  const blown = budgets(data.transactions, data.categories, data.plan.payday, today).filter((b) => b.state === 'over').length
  const say = over ? `Over for this week. Pay lands ${lands}.`
    : p.daysLeft === 1 ? 'Left for today. Pay lands tomorrow.'
    : p.state === 'fast' ? `Going a bit fast. ${round(p.perDay!)} a day gets you to ${nextPay}.`
    : `About ${round(p.perDay!)} a day until ${nextPay}.`
  return (
    <div ref={ref} className={cn('flex h-full min-h-0', beside ? 'gap-8' : 'flex-col gap-3')}>
      <div className={cn('flex flex-col justify-between gap-3', beside ? 'w-[46%] shrink-0' : !days && 'h-full')}>
        <div>
          <h2 className="text-sm font-semibold leading-tight">{act ? <button type="button" onClick={act.open}>{over ? 'Over this week' : 'Left to spend'}</button> : over ? 'Over this week' : 'Left to spend'}</h2>
          <p className="mt-2 font-semibold leading-none tracking-[-0.03em]" style={{ fontSize: Math.max(28, big), color: over ? tone : undefined }}>{round(Math.abs(p.left))}</p>
          {!compact && <p className="mt-2.5 text-[15px] leading-snug" style={{ color: 'var(--hero-ink-2)' }}>{say}{blown > 0 && <span className="block font-medium" style={{ color: 'var(--hero-warn)' }}>{plural(blown, 'budget')} {blown === 1 ? 'is' : 'are'} over.</span>}</p>}
        </div>
        <div>
          <div className="h-1.5 overflow-hidden rounded-full" style={{ background: 'var(--hero-track)' }}><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${share * 100}%`, background: tone }} /></div>
          {!compact && <p className="mt-2 text-sm" style={{ color: 'var(--hero-ink-2)' }}>{round(p.spent)} spent of {round(p.allowance!)}</p>}
        </div>
      </div>
      {days && (
        <div className="flex min-h-0 flex-1 items-end gap-2" role="img" aria-label={`Spent each day: ${p.days.filter((d) => d.date <= today).map((d) => `${fmtDate(d.date, { weekday: 'short' })} ${round(d.spent)}`).join(', ')}`}>
          {p.days.map((d) => (
            <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5" title={`${fmtDate(d.date, { weekday: 'long' })}: ${money(d.spent)}`}>
              <span className="text-[13px]" style={{ color: d.date === today ? 'var(--hero-ink)' : 'var(--hero-ink-2)' }}>{d.date <= today ? round(d.spent) : ''}</span>
              <span className="w-full max-w-9 rounded-t-[3px] transition-[height]" style={d.date > today
                ? { height: 2, background: 'var(--hero-track)' }
                : { height: `${Math.max(2, (Math.max(0, d.spent) / peak) * 70)}%`, minHeight: 2, background: d.date === today ? tone : 'color-mix(in oklab, var(--hero-fill) 42%, var(--hero))' }} />
              <span className={cn('text-[13px]', d.date === today && 'font-semibold')} style={{ color: d.date === today ? 'var(--hero-ink)' : 'var(--hero-ink-2)' }}>{d.date === today ? 'Today' : fmtDate(d.date, { weekday: 'short' })}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const BEFORE = {
  'this-week': 'this point last week', 'last-week': 'the week before', '4-weeks': 'the 4 weeks before', '12-weeks': 'the 12 weeks before', 'this-month': 'this point last month',
  'last-month': 'the month before', 'this-year': 'this point last year', all: 'before', custom: 'the dates before',
} as const
export function NumberView({ w }: { w: Widget }) {
  const { data } = useApp()
  const { range, txns, today } = useQuery(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const value = measure(txns, w.query)
  const before = previousRange(w.query, range, today)
  const hasBefore = before && data.transactions.some((t) => t.date < before.from)
  const diff = hasBefore ? value - measure(select(data.transactions, w.query, before), w.query) : null
  // More purchases isn't good or bad by itself. More money out is.
  const tone = !diff || w.query.measure === 'count' ? 'text-ink-2' : (w.query.measure === 'spent' ? diff < 0 : diff > 0) ? 'text-good' : 'text-bad'
  const text = show(w, value)
  return (
    <div ref={ref} className="flex h-full flex-col justify-end">
      <p className="font-semibold leading-none tracking-[-0.035em]" style={{ fontSize: Math.max(24, Math.min((width / text.length) * 1.6, height * 0.5, 44)) }}>{text}</p>
      {diff !== null && height > 58 && (
        <p className={cn('mt-1.5 line-clamp-2 text-[13px] font-medium leading-tight', tone)}>
          {diff === 0 ? 'Same as ' : `${show(w, Math.abs(diff))} ${diff > 0 ? 'more' : w.query.measure === 'count' ? 'fewer' : 'less'} than `}{BEFORE[w.query.range]}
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
  return { slices, color, txns }
}
export function BarsView({ w, act }: { w: Widget; act?: Act }) {
  const { slices, color, txns } = useSlices(w)
  const [ref, { height, width }] = useSize<HTMLDivElement>()
  const fit = Math.max(1, Math.floor(height / 36))
  const top = slices.slice(0, fit)
  const row = Math.min(52, height / Math.max(1, top.length))
  const peak = Math.max(...slices.map((s) => Math.abs(s.value)), 1)
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col gap-0 overflow-hidden">
      {!slices.length && (w.query.groupBy === 'tag' ? <Nothing>No tagged purchases for these filters.</Nothing> : <Nothing />)}
      {top.map((s) => (
        <Piece key={s.key} style={{ height: row }} className={cn('flex w-full shrink-0 flex-col justify-center gap-1 rounded-lg text-left', act && 'hover:bg-sunken')} label={`${s.label}: ${w.query.measure === 'count' ? s.value : money(s.value)}`} onPick={act && (() => act.pick(s.label, inGroups(txns, w.query, [s.key])))}>
          <div className="flex w-full items-baseline justify-between gap-2 text-sm"><span className="flex min-w-0 items-center gap-2">{w.query.groupBy === 'category' && width > 160 && <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color(s) }} />}<span className="truncate">{s.label}</span></span><span className={cn('font-semibold', width < 120 && 'hidden')}>{show(w, s.value)}</span></div>
          <div className="h-1.5 w-full rounded-full bg-sunken"><div className="h-full min-w-1 rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(Math.abs(s.value) / peak) * 100}%` }} /></div>
        </Piece>
      ))}
    </div>
  )
}
export function ShareView({ w, act }: { w: Widget; act?: Act }) {
  const { slices: all, color, txns } = useSlices(w)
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
        <div className="flex h-5 shrink-0 gap-0.5" aria-hidden>
          {slices.map((s, i) => <span key={s.key} className="h-full rounded-[4px]" title={`${s.label}: ${show(w, s.value)}, ${Math.round((s.value / total) * 100)}%`} style={{ flex: `${s.value} 0 3px`, background: paint(s, i) }} />)}
        </div>
        <ul className={cn('grid min-h-0 content-start gap-x-5 overflow-hidden text-sm', width > 380 && 'grid-cols-2')}>
          {slices.slice(0, Math.max(1, Math.floor((height - 40) / 26) * (width > 380 ? 2 : 1))).map((s, i) => (
            <li key={s.key}><Piece className={cn('flex h-[26px] w-full items-center gap-2 rounded-md text-left', act && 'hover:bg-sunken')} label={`${s.label}: ${show(w, s.value)}, ${Math.round((s.value / total) * 100)}%`} onPick={act && (() => act.pick(s.label, inGroups(txns, w.query, s.key === '…' ? positive.slice(5).map((x) => x.key) : [s.key])))}><span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: paint(s, i) }} /><span className="truncate">{s.label}</span><span className="ml-auto font-semibold">{Math.round((s.value / total) * 100)}%</span></Piece></li>
          ))}
        </ul>
      </>}
    </div>
  )
}

export function TimeView({ w, act }: { w: Widget; act?: Act }) {
  const { range, txns, today, payday } = useQuery(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const all = overTime(txns, w.query, range, payday).filter((b) => b.start <= today)
  // Skip the empty run before the first import.
  const first = all.findIndex((b) => b.value !== 0)
  const rows = first > 0 && w.query.range !== 'custom' ? all.slice(first) : all
  const label = (d: string) => (w.query.bucket === 'month' ? fmtDate(d, { month: 'short' }) : fmtDate(d))
  const long = (d: string) => (w.query.bucket === 'month' ? fmtDate(d, { month: 'long', year: 'numeric' }) : w.query.bucket === 'week' ? `${fmtDate(d)} to ${fmtDate(addDays(d, 6))}` : fmtDate(d, { weekday: 'long', month: 'short', day: 'numeric' }))
  const tiny = width < 200 || height < 110
  const side = !tiny && width >= 280
  if (first < 0) return <div ref={ref} className="flex h-full min-h-0"><Nothing /></div>
  return (
    <div ref={ref} className="relative h-full min-h-0">
      <div aria-hidden className="h-full">{width > 0 && <Suspense fallback={null}><TimeChart rows={rows} tiny={tiny} side={side} label={label} value={(v) => show(w, v)} latest={range.to >= today} /></Suspense>}</div>
      {/* The whole height above each bar can be tapped, so a small week is as easy to hit as a big one. */}
      <div className="absolute right-0 top-0 flex" style={{ left: side ? 48 : 0, bottom: tiny ? 0 : 22 }} onKeyDown={arrows}>
        {rows.map((r, i) => (
          <Piece key={r.start} className="group/bar relative min-w-0 flex-1 rounded-md hover:bg-accent/10" tabIndex={act && (i === rows.length - 1 ? 0 : -1)} label={`${long(r.start)}: ${show(w, r.value)}`}
            onPick={act && (() => act.pick(long(r.start), txns.filter((t) => t.date >= r.start && t.date <= bucketEnd(r.start, w.query.bucket))))}>
            <span className={cn('pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-control border border-line bg-surface px-3 py-2 text-left text-sm group-hover/bar:block group-focus-visible/bar:block', i < rows.length / 2 ? 'left-0' : 'right-0')}><b className="block text-base font-semibold">{show(w, r.value)}</b><span className="text-ink-2">{long(r.start)}</span></span>
          </Piece>
        ))}
      </div>
    </div>
  )
}

export function CalendarView({ w, act }: { w: Widget; act?: Act }) {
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
  const focusable = cells.filter((d) => d <= today && d >= range.from && d <= range.to).at(-1)
  const step = (v: number) => (v <= 0 ? 0 : Math.ceil(Math.sqrt(v / peak) * 4))
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col gap-1">
      <div className="grid grid-cols-7 gap-1 text-center text-xs text-ink-2" aria-hidden>{Array.from({ length: 7 }, (_, i) => <span key={i}>{fmtDate(addDays(from, i), { weekday: width > 260 ? 'short' : 'narrow' })}</span>)}</div>
      <div className="grid min-h-0 flex-1 grid-cols-7 gap-1" style={{ gridTemplateRows: `repeat(${cells.length / 7}, minmax(0, 1fr))` }} onKeyDown={(e) => arrows(e, 7)}>
        {cells.map((d) => {
          const out = d < range.from || d > range.to
          const v = byDay.get(d) ?? 0
          const s = d > today ? 0 : step(v)
          return (
            <Piece key={d} label={`${fmtDate(d, { weekday: 'long', month: 'short', day: 'numeric' })}: ${d > today ? 'not here yet' : show(w, v)}`} tabIndex={act && (d === focusable ? 0 : -1)}
              onPick={act && !out && d <= today ? () => act.pick(fmtDate(d, { weekday: 'long', month: 'long', day: 'numeric' }), txns.filter((t) => t.date === d)) : undefined}
              className={cn('grid place-items-center overflow-hidden rounded-md text-xs', out && 'invisible', d === today && 'font-bold ring-2 ring-inset ring-accent', d > today && 'border border-dashed border-line')}
              style={{ background: s ? `color-mix(in oklab, var(--accent) ${[0, 12, 26, 44, 88][s]}%, var(--surface))` : d > today ? 'transparent' : 'var(--sunken)', color: s === 4 ? 'var(--on-accent)' : s ? 'var(--ink)' : 'var(--ink-2)' }}>
              {width > 330 && height > 240 && s > 0 ? show(w, v) : Number(d.slice(8))}
            </Piece>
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
          <span className="min-w-0"><span className="block truncate font-medium leading-tight">{t.merchant}</span>{width > 160 && <span className="block truncate text-[13px] leading-tight text-ink-2">{fmtDate(t.date, { weekday: 'short', month: 'short', day: 'numeric' })}{width > 240 && `, ${category(t.category)?.name}`}</span>}</span>
          <span className={cn('ml-auto font-semibold', t.amountCents > 0 && 'text-good')}>{t.amountCents > 0 ? '+' : ''}{width > 200 ? money(Math.abs(t.amountCents)) : round(Math.abs(t.amountCents))}</span>
        </div>
      ))}
    </div>
  )
}

export function BudgetsView({ w, act }: { w: Widget; act?: Act }) {
  const { data, today } = useApp()
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const all = budgets(data.transactions, data.categories, data.plan.payday, today).filter((b) => !w.query.categories.length || w.query.categories.includes(b.category.id)).sort((a, b) => b.spent / b.budget - a.spent / a.budget)
  const top = all.slice(0, Math.max(1, Math.floor(height / 46)))
  const row = Math.min(60, height / Math.max(1, top.length))
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      {!all.length && <Nothing><a className="font-semibold text-accent underline underline-offset-4" href="#sorting">Set a budget</a> to see it here.</Nothing>}
      {top.map((b) => (
        <Piece key={b.category.id} style={{ height: row }} className={cn('flex w-full shrink-0 flex-col justify-center gap-1.5 rounded-lg text-left', act && 'hover:bg-sunken')} onPick={act && (() => act.pick(b.category.name, b.txns))}
          label={`${b.category.name}: ${money(b.spent)} of ${money(b.budget)} this ${b.category.budgetPeriod === 'week' ? 'pay week' : 'month'}, ${b.state === 'over' ? `${round(-b.left)} over` : `${round(b.left)} left`}`}>
          <div className="flex w-full items-baseline justify-between gap-2 text-sm">
            <span className="truncate font-medium">{b.category.name}</span>
            <span className={cn('whitespace-nowrap', b.state === 'over' ? 'font-semibold text-bad' : 'text-ink-2')}>{b.state === 'over' ? `${round(-b.left)} over` : `${round(b.left)} left`}{width > 250 && ` ${b.category.budgetPeriod === 'week' ? 'this week' : 'this month'}`}</span>
          </div>
          {b.state === 'over'
            // The mark is the limit, so how far past it you are shows at a glance.
            ? <div className="flex h-1.5 w-full gap-[3px]"><div className="h-full rounded-l-full" style={{ width: `${(b.budget / b.spent) * 100}%`, background: 'color-mix(in oklab, var(--ink-2) 45%, var(--surface))' }} /><div className="h-full min-w-1.5 flex-1 rounded-r-full" style={{ background: 'var(--critical)' }} /></div>
            : <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunken"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, (b.spent / b.budget) * 100)}%`, background: b.state === 'close' ? 'var(--warning)' : 'var(--accent)' }} /></div>}
        </Piece>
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
  const live = subscriptions(renewals).filter((r) => !w.query.accounts.length || w.query.accounts.includes(accounts.get(r.txnIds.at(-1)!)!))
  const total = live.reduce((s, r) => s + r.monthlyCents, 0)
  const rows = Math.floor((height - 40) / 40)
  return (
    <div ref={ref} className="flex h-full min-h-0 flex-col overflow-hidden">
      {!live.length ? <Nothing>No subscriptions spotted yet.</Nothing> : <>
        <p className="flex h-10 shrink-0 items-baseline gap-1.5"><span className="text-2xl font-semibold leading-none tracking-tight">{round(total)}</span><span className="text-sm text-ink-2">a month{width > 200 && ' in subscriptions'}</span></p>
        {width > 170 && rows > 0 && <div className="min-h-0 flex-1">{live.slice(0, rows).map((r) => (
          <div key={r.key} className="flex h-10 items-center gap-2 text-sm">
            <span className="truncate font-medium">{r.name}</span>
            {r.wasCents !== null ? <Flag>Price up</Flag> : r.isNew ? <Flag>New</Flag> : null}
            <span className="ml-auto whitespace-nowrap text-ink-2">{when(r.nextDate, today)}</span>
            {width > 260 && <span className="w-16 shrink-0 text-right font-semibold">{money(r.amountCents)}</span>}
          </div>
        ))}</div>}
      </>}
    </div>
  )
}
export const Flag = ({ children }: { children: ReactNode }) => <span className="shrink-0 whitespace-nowrap rounded-[5px] bg-flag px-1.5 py-0.5 text-xs font-semibold text-flag-ink">{children}</span>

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
      <p className="font-semibold leading-none tracking-tight" style={{ fontSize: Math.max(22, Math.min(width / 5, height * 0.5, 44)) }}>{round(now.cents)}</p>
      {height > 48 && <p className="mt-1.5 truncate text-[13px] text-ink-2">{now.cents === 0 ? 'Paid off' : months === Infinity ? "Payment doesn't cover interest" : done ? `Done ${done}` : width > 200 ? 'Add rate and payment for a finish date' : 'No finish date yet'}</p>}
    </div>
  )
}

export function ViewBody({ w, act }: { w: Widget; act?: Act }) {
  switch (w.view) {
    case 'left': return <SafeToSpend act={act} />
    case 'number': return <NumberView w={w} />
    case 'bars': return <BarsView w={w} act={act} />
    case 'share': return <ShareView w={w} act={act} />
    case 'time': return <TimeView w={w} act={act} />
    case 'calendar': return <CalendarView w={w} act={act} />
    case 'list': return <ListView w={w} />
    case 'budgets': return <BudgetsView w={w} act={act} />
    case 'renewals': return <RenewalsView w={w} />
    case 'loan': return <LoanView />
    case 'worth': return <WorthView w={w} act={act} />
  }
}
export { plural }
