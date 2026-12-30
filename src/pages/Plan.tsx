import { Check, Download, Plus, Trash2, Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { fmtDate, WEEKDAYS } from '../../shared/dates.ts'
import { loanNow, payWeek, weeklyCost } from '../../shared/query.ts'
import type { Bill, Cadence } from '../../shared/types.ts'
import { Button, Card, Field, Input, MoneyInput, NumberInput, PageTitle, Select } from '../components/ui.tsx'
import { WorthForm } from '../components/WorthForm.tsx'
import { money, plural, round } from '../format.ts'
import { useApp } from '../state.tsx'
import { newId } from '../widgets.ts'

export function Plan() {
  const { data, today, mode, setPlan: setP, planSaving } = useApp()
  // Everything saves as it is typed. This is what it looked like when the page was opened, for going back.
  const [opened] = useState(data.plan)
  const [version, setVersion] = useState(0)
  const p = data.plan
  useEffect(() => { const at = location.hash.split('/')[1]; if (at) document.getElementById(at)?.scrollIntoView() }, [])
  const edited = JSON.stringify(p) !== JSON.stringify(opened)
  const bill = (id: string, patch: Partial<Bill>) => setP((x) => ({ ...x, bills: x.bills.map((b) => (b.id === id ? { ...b, ...patch } : b)) }))
  const removeBill = (b: Bill) => {
    const at = p.bills.indexOf(b)
    setP((x) => ({ ...x, bills: x.bills.filter((y) => y.id !== b.id) }))
    toast(`${b.name || 'Bill'} removed.`, { duration: 10_000, action: { label: 'Undo', onClick: () => setP((x) => (x.bills.some((y) => y.id === b.id) ? x : { ...x, bills: x.bills.toSpliced(at, 0, b) })) } })
  }
  const owed = loanNow(data.transactions, p.loan, today)
  const week = payWeek([], p, today)
  const backup = async () => {
    try {
      const res = await fetch('/api/backup', { headers: { 'x-finances': mode } })
      if (!res.ok) throw new Error()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await res.blob())
      a.download = `finances-backup-${today}.db`
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    } catch { toast.error("The backup didn't download. Try again.") }
  }
  return (
    <>
      <PageTitle aside={<div className="flex min-h-10 items-center gap-3 text-[15px]">
        <p role="status" className={planSaving === 'failed' ? 'font-medium text-bad' : 'flex items-center gap-1.5 text-ink-2'}>{planSaving === 'failed' ? 'Not saved yet' : planSaving === 'saving' ? 'Saving…' : edited ? <><Check size={16} />Saved</> : 'Saves as you type'}</p>
        {edited && <Button size="sm" onClick={() => { setP(opened); setVersion(version + 1) }}><Undo2 size={16} />Undo changes</Button>}
      </div>}>Plan</PageTitle>
      <div className="mb-9 rounded-[18px] p-6" style={{ background: 'var(--hero)', color: 'var(--hero-ink)' }}>
        {week.allowance === null ? <p className="text-lg font-medium">Add your weekly pay to see what is free to spend.</p> : <>
          <p className="text-[clamp(2.5rem,8vw,4rem)] font-semibold leading-none tracking-[-0.04em]" style={{ color: week.allowance < 0 ? 'var(--coral)' : 'var(--mint)' }}>{round(Math.abs(week.allowance))}</p>
          <p className="mt-2 text-lg font-medium">{week.allowance < 0 ? 'more in bills and savings than your pay each week' : 'free to spend each pay week'}</p>
          {week.setAside > 0 && <p className="mt-1 text-[15px]" style={{ color: 'var(--hero-ink-2)' }}>After {round(week.setAside)} for bills, loan and savings.</p>}
        </>}
      </div>
      <div key={version} className="grid grid-cols-1 items-start gap-9 lg:grid-cols-2">
        <section><h2 className="mb-3 text-xl font-semibold">Pay</h2><Card className="space-y-4">
          <div className="grid grid-cols-2 gap-3"><Field label="Take-home each week"><MoneyInput value={p.weeklyPayCents} onValue={(weeklyPayCents) => setP((x) => ({ ...x, weeklyPayCents }))} /></Field><Field label="Payday"><Select value={p.payday} onChange={(e) => setP({ ...p, payday: Number(e.target.value) })}>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field></div>
          <Field label="Put toward savings each week"><MoneyInput value={p.weeklySavingsCents || null} onValue={(v) => setP((x) => ({ ...x, weeklySavingsCents: v ?? 0 }))} /></Field>
        </Card></section>
        <section><h2 className="mb-3 text-xl font-semibold">Student loan</h2><Card className="space-y-4">
          <div className="grid grid-cols-2 gap-3"><Field label="Balance"><MoneyInput value={p.loan.balanceCents} onValue={(balanceCents) => setP((x) => ({ ...x, loan: { ...x.loan, balanceCents, asOf: x.loan.asOf ?? today } }))} /></Field><Field label="Balance as of"><Input type="date" max={today} value={p.loan.asOf ?? ''} onChange={(e) => setP({ ...p, loan: { ...p.loan, asOf: e.target.value || null } })} /></Field></div>
          {p.loan.balanceCents !== opened.loan.balanceCents && p.loan.asOf && p.loan.asOf !== today && <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px]"><p>Is this what you owe today?</p><Button size="sm" onClick={() => setP({ ...p, loan: { ...p.loan, asOf: today } })}>Yes, use today's date</Button></div>}
          {owed && p.loan.asOf && <p className="rounded-xl bg-sunken p-3 text-[15px]"><span className="block text-lg font-semibold">{money(owed.cents)} left today</span>{plural(owed.payments, 'payment')} since {fmtDate(p.loan.asOf)}, {money(owed.paidCents)} in total</p>}
          <div className="grid grid-cols-2 gap-3"><Field label="Monthly payment"><MoneyInput value={p.loan.monthlyPaymentCents} onValue={(monthlyPaymentCents) => setP((x) => ({ ...x, loan: { ...x.loan, monthlyPaymentCents } }))} /></Field><Field label="Interest rate (%)" hint="Enter 0 for a Canadian federal loan"><NumberInput value={p.loan.ratePct} format={(n) => n?.toString() ?? ''} parse={(s) => { const n = Number(s.replace('%', '')); return s.trim() === '' || Number.isNaN(n) || n < 0 || n > 100 ? null : n }} wrong="Not saved. Use a number from 0 to 100, like 5.2." onValue={(ratePct) => setP((x) => ({ ...x, loan: { ...x.loan, ratePct } }))} /></Field></div>
          <Field label="On your statement it says" hint="Leave empty to count everything under Loan payments. Fill it in if you have another loan."><Input value={p.loan.match} maxLength={100} placeholder="Student loan" onChange={(e) => setP({ ...p, loan: { ...p.loan, match: e.target.value } })} /></Field>
        </Card></section>
        <WorthForm />
        <section className="lg:col-span-2">
          <div className="flex items-center justify-between"><h2 className="text-xl font-semibold">Fixed bills</h2><Button size="sm" onClick={() => setP({ ...p, bills: [...p.bills, { id: newId(), name: '', amountCents: 0, cadence: 'monthly', match: '' }] })}><Plus size={16} />Add</Button></div>
          <p className="mb-3 text-[15px] text-ink-2">A bit is set aside from every pay, so rent week doesn't look like a disaster.</p>
          <Card className="space-y-5">
            {!p.bills.length && <p className="text-ink-2">Add rent, phone or insurance.</p>}
            {p.bills.map((b) => (
              <div key={b.id} className="grid grid-cols-[1fr_1fr_auto] items-end gap-3 md:grid-cols-[1.2fr_1fr_1fr_1.6fr_auto]">
                <Field label="Name" className="max-md:col-span-2"><Input value={b.name} maxLength={100} placeholder="Rent" onChange={(e) => bill(b.id, { name: e.target.value })} /></Field>
                <Button look="ghost" size="icon" className="md:order-1" aria-label={`Remove ${b.name || 'bill'}`} onClick={() => removeBill(b)}><Trash2 size={17} /></Button>
                <Field label="Amount"><MoneyInput value={b.amountCents || null} onValue={(v) => bill(b.id, { amountCents: v ?? 0 })} /></Field>
                <Field label="How often" className="max-md:col-span-2"><Select value={b.cadence} onChange={(e) => bill(b.id, { cadence: e.target.value as Cadence })}><option value="weekly">Weekly</option><option value="biweekly">Every 2 weeks</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></Select></Field>
                <Field label="On your statement it says" className="max-md:col-span-3"><Input value={b.match} maxLength={100} placeholder="Name on the e-transfer" onChange={(e) => bill(b.id, { match: e.target.value })} /></Field>
                {b.amountCents > 0 && !b.match.trim() && <p className="col-span-full text-sm text-ink-2 md:order-2">Fill in the statement text, or this bill will be counted twice when it's paid.</p>}
                {b.amountCents > 0 && b.cadence !== 'weekly' && b.match.trim() && <p className="col-span-full text-sm text-ink-2 md:order-2">{round(weeklyCost(b))} set aside each week.</p>}
              </div>
            ))}
          </Card>
        </section>
        <section><h2 className="mb-3 text-xl font-semibold">Backup</h2><Card><p className="mb-4 text-[15px] text-ink-2">Everything in one file: purchases, tags, rules, budgets and layout. Keep it somewhere private.</p><Button onClick={() => void backup()}><Download size={17} />Download backup</Button></Card></section>
      </div>
    </>
  )
}
