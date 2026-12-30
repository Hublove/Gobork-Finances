import { useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { fmtDate } from '../../shared/dates.ts'
import { resolveRange } from '../../shared/query.ts'
import type { Widget } from '../../shared/types.ts'
import { netWorth, scale, type WorthPart } from '../../shared/worth.ts'
import { money, round, shortMoney } from '../format.ts'
import { useApp } from '../state.tsx'
import { Button, cn, Flag, Sheet, useSize } from './ui.tsx'
import type { Act } from './views.tsx'

export const WORTH_LINK = '#plan/worth'
const names = new Intl.ListFormat('en-CA')
const dayName = (d: string, today: string) => fmtDate(d, { month: 'short', day: 'numeric', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) })

function useWorth(w: Widget) {
  const { data, today } = useApp()
  const { accounts, transactions, plan } = data
  const worth = useMemo(() => netWorth({ accounts, transactions, plan }, today), [accounts, transactions, plan, today])
  const points = useMemo(() => {
    if (w.query.range === 'all') return worth.points
    const { from, to } = resolveRange(w.query, today, plan.payday)
    return worth.points.filter((p) => p.date >= from && p.date <= to)
  }, [worth, w.query, today, plan.payday])
  return { ...worth, points, any: worth.points.length > 0, today }
}

const TOP = 8, BOTTOM = 24, SIDE = 52
/** The line. Pointing at it, dragging a finger along it or using the arrow keys reads out one day. */
function Line({ points, at, setAt, live, today }: { points: { date: string; value: number }[]; at: number | null; setAt: (i: number | null) => void; live: boolean; today: string }) {
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const side = width >= 260 && height >= 90
  const dates = height >= 90
  const left = side ? SIDE : 4, right = width - 6, bottom = height - (dates ? BOTTOM : 4)
  const s = useMemo(() => scale(points.map((p) => p.value), Math.max(1, Math.min(4, Math.floor(height / 45)))), [points, height])
  const last = points.length - 1
  const x = (i: number) => left + (i / last) * (right - left)
  const y = (v: number) => bottom - ((v - s.lo) / (s.hi - s.lo)) * (bottom - TOP)
  const long = last > 330
  const marks = Math.max(1, Math.min(last, Math.floor((right - left) / (long ? 110 : 90))))
  const shown = at ?? last
  const near = (e: PointerEvent) => {
    const box = ref.current!.getBoundingClientRect()
    setAt(Math.min(last, Math.max(0, Math.round(((e.clientX - box.left - left) / (right - left)) * last))))
  }
  const key = (e: KeyboardEvent) => {
    const next = { ArrowLeft: shown - 1, ArrowDown: shown - 1, ArrowRight: shown + 1, ArrowUp: shown + 1, PageDown: shown - 7, PageUp: shown + 7, Home: 0, End: last }[e.key]
    if (next === undefined) return
    e.preventDefault()
    setAt(Math.min(last, Math.max(0, next)))
  }
  const say = `${dayName(points[shown]!.date, today)}: ${round(points[shown]!.value)}`
  return (
    <div ref={ref} className={cn('min-h-0 flex-1', live && 'touch-pan-y')}
      {...(live ? { role: 'slider', tabIndex: 0, 'aria-label': 'Net worth by day', 'aria-valuemin': 0, 'aria-valuemax': last, 'aria-valuenow': shown, 'aria-valuetext': say, onKeyDown: key, onPointerMove: near, onPointerDown: near, onPointerLeave: () => setAt(null), onPointerCancel: () => setAt(null), onBlur: () => setAt(null) }
        : { role: 'img', 'aria-label': `Net worth from ${dayName(points[0]!.date, today)} to ${say}` })}>
      {width > 0 && height > 20 && (
        <svg width={width} height={height} aria-hidden className="block">
          {side && s.ticks.map((t) => <g key={t}><line x1={left} x2={right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--ink-2)' : 'var(--line)'} /><text x={left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={12} fill="var(--ink-2)">{shortMoney(t, s.step)}</text></g>)}
          {dates && Array.from({ length: marks + 1 }, (_, n) => Math.round((n / marks) * last)).map((i, n) => <g key={i}><line x1={x(i)} x2={x(i)} y1={TOP} y2={bottom} stroke="var(--line)" /><text x={x(i)} y={height - 5} textAnchor={n === 0 ? 'start' : n === marks ? 'end' : 'middle'} fontSize={12} fill="var(--ink-2)">{fmtDate(points[i]!.date, long ? { month: 'short', year: 'numeric' } : undefined)}</text></g>)}
          <path d={points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join('')} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />
          {at !== null && <line x1={x(at)} x2={x(at)} y1={TOP} y2={bottom} stroke="var(--ink-2)" />}
          <circle cx={x(shown)} cy={y(points[shown]!.value)} r={4} fill="var(--accent)" stroke="var(--surface)" strokeWidth={2} />
        </svg>
      )}
    </div>
  )
}

export function WorthView({ w, act }: { w: Widget; act?: Act }) {
  const { points, any, missing, today } = useWorth(w)
  const [ref, { width, height }] = useSize<HTMLDivElement>()
  const [picked, setAt] = useState<number | null>(null)
  const link = 'font-semibold text-accent underline underline-offset-4'
  if (!points.length) return <div ref={ref} className="flex h-full"><p className="m-auto max-w-[30ch] text-center text-sm text-ink-2">{any ? 'Nothing known for these dates.' : <><a className={link} href={WORTH_LINK}>Add your balances</a>{height > 70 && ' to see what you own minus what you owe.'}</>}</p></div>
  const at = picked !== null && picked < points.length ? picked : null
  const point = points[at ?? points.length - 1]!
  const diff = point.value - points[0]!.value
  const text = round(point.value)
  const chart = height >= 120 && points.length > 1
  const since = dayName(points[0]!.date, today)
  return (
    <div ref={ref} className={cn('flex h-full min-h-0 flex-col', chart ? 'gap-3' : 'justify-end')}>
      <div className="shrink-0">
        <p className="font-semibold leading-none tracking-[-0.03em]" style={{ fontSize: Math.max(22, Math.min((width / text.length) * 1.7, height * (chart ? 0.16 : 0.5), chart ? 40 : 56)) }}>{text}</p>
        {height > 48 && <p className="mt-1.5 truncate text-[13px] text-ink-2">
          {at !== null ? dayName(point.date, today)
            : points.length === 1 ? 'The line grows from today'
            : <><span className={cn('font-semibold', diff > 0 ? 'text-good' : 'text-ink')}>{diff === 0 ? 'No change' : `${diff > 0 ? 'Up' : 'Down'} ${round(Math.abs(diff))}`}</span> since {since}</>}
        </p>}
      </div>
      {chart && <Line points={points} at={at} setAt={setAt} live={!!act} today={today} />}
      {missing.length > 0 && height >= 170 && <a href={act && WORTH_LINK} className="-my-2 flex min-h-11 shrink-0 items-center gap-2 text-[13px] text-ink-2"><Flag tone="ask">Add balance</Flag><span className="truncate">{names.format(missing)}</span></a>}
    </div>
  )
}

function Parts({ title, parts }: { title: string; parts: WorthPart[] }) {
  if (!parts.length) return null
  const sum = parts.reduce((s, p) => s + p.cents, 0)
  const sign = parts[0]!.kind === 'owe' ? -1 : 1
  return (
    <section className="mb-6">
      <h3 className="flex justify-between gap-3 rule-b pb-2 text-base font-semibold"><span>{title}</span><span>{money(sum * sign || 0)}</span></h3>
      <ul className="rules">{[...parts].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents)).map((p) => <li key={p.key} className="flex min-h-11 items-center justify-between gap-3 text-[15px]"><span className="min-w-0 truncate">{p.name}</span><span className="font-medium">{money(p.cents * sign || 0)}</span></li>)}</ul>
    </section>
  )
}
/** What the line is made of today, and the same line as a table. */
export function WorthDetails({ w, title, onClose, onConfigure }: { w: Widget; title: string; onClose: () => void; onConfigure: () => void }) {
  const { points, parts, missing, today } = useWorth(w)
  const now = parts.reduce((s, p) => s + p.cents, 0)
  // The last day of each month, and today.
  const months = points.filter((p, i) => points[i + 1]?.date.slice(0, 7) !== p.date.slice(0, 7)).reverse()
  const update = () => { onClose(); location.hash = WORTH_LINK }
  return (
    <Sheet open onClose={onClose} title={title} description={parts.length ? `${money(now)} today` : 'What you own minus what you owe'} footer={<><Button look="solid" className="flex-1" onClick={update}>{parts.length ? 'Update balances' : 'Add balances'}</Button><Button onClick={onConfigure}>Customize</Button></>}>
      {!parts.length && <p className="py-6 text-center text-ink-2">Add a balance for each account to start the line.</p>}
      <Parts title="What you own" parts={parts.filter((p) => p.kind === 'own')} />
      <Parts title="What you owe" parts={parts.filter((p) => p.kind === 'owe')} />
      {parts.length > 0 && missing.length > 0 && <p className="mb-6 flex flex-wrap items-center gap-2 text-[15px] text-ink-2"><Flag tone="ask">Balance needed</Flag>{names.format(missing)}</p>}
      {months.length > 1 && <table className="w-full text-[15px]"><caption className="rule-b pb-2 text-left text-base font-semibold">Month by month</caption><tbody className="rules">{months.map((p) => <tr key={p.date}><th scope="row" className="h-11 text-left font-normal">{p.date === today ? 'Today' : `End of ${fmtDate(p.date, { month: 'long', year: 'numeric' })}`}</th><td className="text-right font-medium">{money(p.value)}</td></tr>)}</tbody></table>}
    </Sheet>
  )
}
