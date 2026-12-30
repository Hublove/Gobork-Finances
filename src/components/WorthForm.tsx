import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { fmtDate, isDate } from '../../shared/dates.ts'
import type { Plan, WorthItem } from '../../shared/types.ts'
import { itemName, netWorth } from '../../shared/worth.ts'
import { fromCents, money } from '../format.ts'
import { useApp } from '../state.tsx'
import { newId } from '../widgets.ts'
import { Button, Card, Field, Input, MoneyInput, NumberInput } from './ui.tsx'

/** Unlike other amounts, a balance can be below zero. */
const toBalance = (s: string) => { const v = s.replace(/[$,\s]/g, '').replace(/^[−–]/, '-'); return v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) }

export function WorthForm() {
  const { data, today, setPlan } = useApp()
  const [opened] = useState(data.plan.worth)
  const { worth } = data.plan
  const now = netWorth(data, today)
  const set = (next: (x: Plan['worth']) => Plan['worth']) => setPlan((p) => ({ ...p, worth: next(p.worth) }))
  const item = (id: string, next: (i: WorthItem) => WorthItem) => set((x) => ({ ...x, items: x.items.map((i) => (i.id === id ? next(i) : i)) }))
  const entry = (id: string, at: number, patch: Partial<WorthItem['entries'][number]>) => item(id, (i) => ({ ...i, entries: i.entries.map((e, n) => (n === at ? { ...e, ...patch } : e)) }))
  const add = (kind: WorthItem['kind']) => set((x) => ({ ...x, items: [...x.items, { id: newId(), name: '', kind, fresh: false, entries: [] }] }))
  const remove = (i: WorthItem) => {
    const at = worth.items.indexOf(i)
    set((x) => ({ ...x, items: x.items.filter((y) => y.id !== i.id) }))
    toast(`${itemName(i)} removed.`, { duration: 10_000, action: { label: 'Undo', onClick: () => set((x) => (x.items.some((y) => y.id === i.id) ? x : { ...x, items: x.items.toSpliced(at, 0, i) })) } })
  }
  return (
    <section id="worth" className="scroll-mt-4 lg:col-span-2">
      <h2 className="text-[17px] font-semibold">Net worth</h2>
      <p className="mb-3 max-w-[65ch] text-[15px] text-ink-2">Balances aren't read from your bank files. Type in one for each account, and the site works out every other day from your purchases and pay.</p>
      <Card className="divide-y divide-line *:py-5 *:first:pt-0 *:last:pb-0">
        {!data.accounts.length && <p className="text-ink-2">Your accounts show up here after an import.</p>}
        {data.accounts.map((a) => {
          const typed = worth.balances.find((b) => b.key === a.key)
          const before = opened.balances.find((b) => b.key === a.key)
          const sign = a.kind === 'credit' ? -1 : 1
          const save = (cents: number | null, asOf: string) => set((x) => ({ ...x, balances: [...x.balances.filter((b) => b.key !== a.key), ...(cents === null ? [] : [{ key: a.key, cents, asOf }])] }))
          const current = now.parts.find((p) => p.key === `account:${a.key}`)
          return (
            <div key={a.key} role="group" aria-label={a.name}>
              <h3 className="mb-2 font-semibold">{a.name}</h3>
              <div className="grid max-w-xl grid-cols-2 gap-3">
                <Field label={a.kind === 'credit' ? 'You owe' : 'Balance'}><NumberInput prefix="$" format={fromCents} parse={toBalance} wrong="Not saved. Use numbers only, like 900 or 12.50." value={typed ? typed.cents * sign || 0 : null} onValue={(n) => save(n === null ? null : n * sign || 0, typed?.asOf ?? today)} /></Field>
                <Field label="Balance as of"><Input type="date" max={today} disabled={!typed} value={typed?.asOf ?? today} onChange={(e) => { if (typed && isDate(e.target.value)) save(typed.cents, e.target.value) }} /></Field>
              </div>
              {typed && before && typed.cents !== before.cents && typed.asOf !== today && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px]"><p>Is this the balance today?</p><Button size="sm" onClick={() => save(typed.cents, today)}>Yes, use today's date</Button></div>}
              {typed && current && typed.asOf < today && <p className="mt-2 text-sm text-ink-2">Works out to {money(current.cents * sign || 0)} today. If your bank says something else, type that in.</p>}
            </div>
          )
        })}
        <p className="text-[15px] text-ink-2">{data.plan.loan.balanceCents === null ? 'Fill in your student loan above to count it too.' : 'Your student loan is already counted, from the balance above.'}</p>
        {worth.items.map((i) => {
          const last = i.entries.length - 1
          const latest = i.entries[last]
          const first = i.entries.map((e) => e.date).sort()[0]
          return (
            <div key={i.id} role="group" aria-label={itemName(i)}>
              <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 md:grid-cols-[1.4fr_1fr_1fr_auto]">
                <Field label={i.kind === 'own' ? 'Something you own' : 'Something you owe'} className="max-md:col-span-2"><Input value={i.name} maxLength={100} placeholder={i.kind === 'own' ? 'Savings, investments, car' : 'Car loan'} onChange={(e) => item(i.id, (x) => ({ ...x, name: e.target.value }))} /></Field>
                <Button look="ghost" size="icon" className="md:order-1" aria-label={`Remove ${itemName(i)}`} onClick={() => remove(i)}><Trash2 size={17} /></Button>
                {/* Keyed by position, so a new value starts with a clean box. */}
                <Field key={last} label={i.kind === 'own' ? 'Worth' : 'You owe'}><MoneyInput value={latest?.cents ?? null} onValue={(cents) => (latest ? cents === null ? item(i.id, (x) => ({ ...x, entries: x.entries.slice(0, -1) })) : entry(i.id, last, { cents }) : cents !== null && item(i.id, (x) => ({ ...x, entries: [{ date: today, cents }] })))} /></Field>
                <Field label="As of" className="max-md:col-span-2"><Input type="date" max={today} disabled={!latest} value={latest?.date ?? today} onChange={(e) => { if (latest && isDate(e.target.value)) entry(i.id, last, { date: e.target.value }) }} /></Field>
              </div>
              {latest && <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                {latest.date < today && <Button size="sm" onClick={() => item(i.id, (x) => ({ ...x, entries: [...x.entries, { date: today, cents: latest.cents }] }))}><Plus size={16} />Add today's value</Button>}
                <label className="flex min-h-11 items-center gap-2.5 text-[15px]"><input type="checkbox" className="size-5 accent-(--accent)" checked={i.fresh} onChange={(e) => item(i.id, (x) => ({ ...x, fresh: e.target.checked }))} />This was new on {fmtDate(first!, { month: 'short', day: 'numeric', year: 'numeric' })}. Don't count it before then.</label>
              </div>}
              {last > 0 && <details className="mt-1"><summary className="flex min-h-11 items-center text-[15px] font-medium text-accent">Earlier values ({last})</summary>
                <ul className="max-w-sm">{i.entries.slice(0, -1).map((e, n) => <li key={n} className="flex items-center gap-3 text-[15px]"><span className="text-ink-2">{fmtDate(e.date, { month: 'short', day: 'numeric', year: 'numeric' })}</span><span className="ml-auto font-medium">{money(e.cents)}</span><Button look="ghost" size="icon" aria-label={`Remove the value from ${fmtDate(e.date)}`} onClick={() => item(i.id, (x) => ({ ...x, entries: x.entries.toSpliced(n, 1) }))}><Trash2 size={16} /></Button></li>).reverse()}</ul>
              </details>}
            </div>
          )
        })}
        <div className="flex flex-wrap gap-2"><Button size="sm" onClick={() => add('own')}><Plus size={16} />Something I own</Button><Button size="sm" onClick={() => add('owe')}><Plus size={16} />Something I owe</Button></div>
      </Card>
    </section>
  )
}
