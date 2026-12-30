import { Check } from 'lucide-react'
import { useRef } from 'react'
import { fmtDate } from '../../shared/dates.ts'
import { activeRenewals, renewalAlerts, subscriptions } from '../../shared/renewals.ts'
import type { Renewal } from '../../shared/types.ts'
import { Button, Card, cn, PageTitle } from '../components/ui.tsx'
import { Flag, when } from '../components/views.tsx'
import { money, plural, round } from '../format.ts'
import { useApp } from '../state.tsx'

const EVERY = { weekly: 'every week', monthly: 'every month', yearly: 'every year' }

function Row({ r, soon }: { r: Renewal; soon?: boolean }) {
  const { markRenewal, today } = useApp()
  const card = useRef<HTMLDivElement>(null)
  /** Answering moves this card to another list, so carry on from the one after it. */
  const mark = async (status: Parameters<typeof markRenewal>[1]) => {
    const cards = [...document.querySelectorAll<HTMLElement>('[data-renewal]')]
    const next = cards[cards.indexOf(card.current!) + 1] ?? cards[cards.indexOf(card.current!) - 1]
    const key = next?.dataset.renewal
    if (await markRenewal(r, status)) setTimeout(() => (document.querySelector<HTMLElement>(`[data-renewal="${CSS.escape(key ?? '')}"]`) ?? document.querySelector('h1'))?.focus({ preventScroll: true }))
  }
  const thisYear = today.slice(0, 4)
  const peak = Math.max(...r.byYear.map((y) => y.cents), 1)
  return (
    <div ref={card} data-renewal={r.key} tabIndex={-1} role="group" aria-label={r.name} className={cn('flex flex-col gap-4 rounded-[18px] bg-surface p-5', soon && 'ring-2 ring-inset ring-accent/40')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><h3 className="flex flex-wrap items-center gap-2 text-lg font-semibold leading-tight">{r.name}{r.chargedAfterCancel && <Flag>Charged after cancelling</Flag>}{r.wasCents !== null && <Flag>Was {money(r.wasCents)}</Flag>}{r.isNew && <Flag>New</Flag>}</h3>
          <p className="mt-1 text-[15px] text-ink-2">{r.status === 'cancelled' ? `Last charged ${fmtDate(r.lastDate)}` : r.ended ? `No charge since ${fmtDate(r.lastDate)}` : `Renews ${when(r.nextDate, today)}`}</p></div>
        <p className="shrink-0 text-right"><span className="block text-xl font-semibold tracking-tight">{money(r.amountCents)}</span><span className="text-sm text-ink-2">{EVERY[r.cadence]}</span></p>
      </div>
      <dl className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-sunken p-3"><dt className="text-sm text-ink-2">A year at this price</dt><dd className="text-lg font-semibold">{money(r.yearlyCents)}</dd></div>
        <div className="rounded-xl bg-sunken p-3"><dt className="text-sm text-ink-2">Spent since {fmtDate(r.since, { month: 'short', year: 'numeric' })}</dt><dd className="text-lg font-semibold">{money(r.totalCents)}</dd></div>
      </dl>
      {r.byYear.length > 1 && <div className="space-y-1.5 text-sm" role="group" aria-label="Paid each year">
        {r.byYear.map((y) => <div key={y.year} className="grid grid-cols-[5.5rem_1fr_5.5rem] items-center gap-2"><span className="text-ink-2">{y.year}{y.year === thisYear && ' so far'}</span><span className="h-2 rounded-r-[4px] bg-accent" style={{ width: `${(y.cents / peak) * 100}%` }} /><span className="text-right font-semibold">{money(y.cents)}</span></div>)}
      </div>}
      <div className="mt-auto flex flex-wrap gap-2">
        {r.status === 'found' && <><Button look="solid" size="sm" onClick={() => void mark('keep')}><Check size={16} />Keep tracking</Button><Button size="sm" onClick={() => void mark('ignored')}>Not a renewal</Button></>}
        {r.status !== 'cancelled' && !r.ended && <Button size="sm" look={r.status === 'keep' ? 'line' : 'ghost'} onClick={() => void mark('cancelled')}>I cancelled this</Button>}
        {r.status === 'keep' && <Button size="sm" look="ghost" onClick={() => void mark('ignored')}>Stop tracking</Button>}
        {r.status === 'cancelled' && <Button size="sm" onClick={() => void mark('keep')}>Track it again</Button>}
      </div>
    </div>
  )
}

/** Rent and loan payments. They are already in the plan, so one quiet line each is enough. */
function Bills({ rows }: { rows: Renewal[] }) {
  const { today, markRenewal } = useApp()
  if (!rows.length) return null
  return (
    <section className="mb-8">
      <h2 className="text-xl font-semibold">Bills you already plan for</h2>
      <p className="text-[15px] text-ink-2">From <a href="#plan" className="font-semibold text-accent underline underline-offset-4">Plan</a>, and loan payments. Not counted above.</p>
      <Card className="mt-3 py-2"><ul className="divide-y divide-line">{rows.map((r) => (
        <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3"><div className="min-w-0 flex-1"><p className="flex flex-wrap items-center gap-2 font-medium">{r.name}{r.wasCents !== null && <Flag>Was {money(r.wasCents)}</Flag>}</p><p className="text-sm text-ink-2">Next {when(r.nextDate, today)}, {EVERY[r.cadence]}. {money(r.totalCents)} since {fmtDate(r.since, { month: 'short', year: 'numeric' })}.</p></div><p className="font-semibold">{money(r.amountCents)}</p><Button size="sm" look="ghost" aria-label={`Hide ${r.name}`} onClick={() => void markRenewal(r, 'ignored')}>Hide</Button></li>
      ))}</ul></Card>
    </section>
  )
}

export function Renewals() {
  const { renewals, data, markRenewal, today } = useApp()
  const live = subscriptions(renewals)
  const bills = activeRenewals(renewals).filter((r) => r.bill)
  // The cards behind the number on the Renewals tab come first, with a ring round them.
  const alerting = new Set(renewalAlerts(renewals, data.dismissedAlerts, today).map((a) => a.key))
  const monthly = (rs: Renewal[]) => rs.reduce((s, r) => s + r.monthlyCents, 0)
  const groups = [
    { name: 'Is this a subscription?', about: 'Spotted from repeating charges.', rows: live.filter((r) => r.status === 'found') },
    { name: 'Tracking', about: '', rows: live.filter((r) => r.status === 'keep') },
    { name: 'Cancelled or stopped', about: "You'll get an alert if a cancelled one charges you again.", rows: renewals.filter((r) => r.status === 'cancelled' || r.ended) },
  ].filter((g) => g.rows.length).map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => Number(alerting.has(b.key)) - Number(alerting.has(a.key))) }))
  const start = data.transactions.at(-1)?.date
  const ignored = data.renewals.filter((m) => m.status === 'ignored')
  return (
    <>
      <PageTitle>Renewals</PageTitle>
      {live.length > 0 && (
        <div className="mb-8 rounded-[18px] p-6" style={{ background: 'var(--hero)', color: 'var(--hero-ink)' }}>
          <p className="text-[clamp(2.5rem,8vw,4rem)] font-semibold leading-none tracking-[-0.04em]" style={{ color: 'var(--mint)' }}>{round(monthly(live))}</p>
          <p className="mt-2 text-lg font-medium">a month across {plural(live.length, 'subscription')}, or {round(live.reduce((s, r) => s + r.yearlyCents, 0))} a year</p>
          {bills.length > 0 && <p className="mt-1 text-[15px]" style={{ color: 'var(--hero-ink-2)' }}>Plus {round(monthly(bills))} a month in bills you already plan for.</p>}
        </div>
      )}
      {!groups.length && !bills.length && <Card className="py-10 text-center"><h2 className="text-lg font-semibold">No repeating charges spotted yet</h2><p className="mx-auto mt-1 max-w-md text-ink-2">Import about three months of history so there's enough to spot a pattern. You can also open any purchase and mark it as renewing.</p></Card>}
      {groups.map((g) => <section key={g.name} className="mb-8"><h2 className="text-xl font-semibold">{g.name}</h2>{g.about && <p className="text-[15px] text-ink-2">{g.about}</p>}<div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{g.rows.map((r) => <Row key={r.key} r={r} soon={alerting.has(r.key)} />)}</div></section>)}
      <Bills rows={bills} />
      {start && groups.length > 0 && <p className="text-sm text-ink-2">Totals only go back to {fmtDate(start, { month: 'long', day: 'numeric', year: 'numeric' })}, where your imported files begin.</p>}
      {ignored.length > 0 && <details className="mt-4 text-sm"><summary className="font-semibold text-accent">Hidden ({ignored.length})</summary><ul className="mt-2 max-w-md">{ignored.map((m) => <li key={m.key} className="flex items-center justify-between gap-3 capitalize">{m.key.split('|')[0]}<Button size="sm" look="ghost" onClick={() => void markRenewal({ key: m.key, name: m.key.split('|')[0]!.replace(/\b\w/g, (c) => c.toUpperCase()) }, null)}>Bring back</Button></li>)}</ul></details>}
    </>
  )
}
