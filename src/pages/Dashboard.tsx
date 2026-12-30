import { Check, LayoutGrid, Plus, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { fmtDate } from '../../shared/dates.ts'
import { filesDue } from '../../shared/query.ts'
import { renewalAlerts, type Alert } from '../../shared/renewals.ts'
import { starterWidgets } from '../../shared/starter.ts'
import type { Widget } from '../../shared/types.ts'
import { Grid } from '../components/Grid.tsx'
import { TxnList } from '../components/Txns.tsx'
import { Button, cn, PageTitle, Sheet } from '../components/ui.tsx'
import { useQuery, when } from '../components/views.tsx'
import { AddSheet, ConfigSheet } from '../components/WidgetSheet.tsx'
import { money, plural } from '../format.ts'
import { useApp } from '../state.tsx'
import { copyOf, gridFor, titleOf } from '../widgets.ts'

const say = ({ kind, renewal: r }: Alert, today: string) => ({
  back: `${r.name} charged you ${money(r.amountCents)} on ${fmtDate(r.lastDate)}, after you cancelled it.`,
  price: `${r.name} went up from ${money(r.wasCents ?? 0)} to ${money(r.amountCents)}.`,
  soon: `${r.name} renews ${when(r.nextDate, today)} for ${money(r.amountCents)}.`,
  new: `${r.name} looks like a new subscription at ${money(r.amountCents)}.`,
}[kind])

function Alerts() {
  const { renewals, data, today, change, mode } = useApp()
  const alerts = renewalAlerts(renewals, data.dismissedAlerts, today)
  const due = filesDue(data.accounts, data.plan.payday, today)
  const dueId = `files:${due.since}`
  const askFiles = mode === 'real' && due.accounts.length > 0 && !data.dismissedAlerts.includes(dueId)
  const held = data.inbox?.waiting.length ?? 0
  const waiting = data.suggestions.length
  const strip = 'flex min-h-12 items-center gap-3 overflow-hidden rounded-2xl bg-surface py-1 pl-4 pr-1.5'
  if (!alerts.length && !waiting && !askFiles && !held) return null
  return (
    <div className="mb-3 grid grid-cols-1 gap-2 lg:grid-cols-2" role="region" aria-label="Alerts">
      <AnimatePresence initial={false}>
        {askFiles && <motion.div key={dueId} layout exit={{ opacity: 0 }} className={strip}>
          <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-accent" />
          <a href="#import" className="min-w-0 flex-1 text-[15px] font-medium leading-snug hover:underline">Time for this week's bank files: {new Intl.ListFormat('en-CA').format(due.accounts.map((a) => a.name))}.</a>
          <Button look="ghost" size="icon" aria-label="Skip this week" onClick={() => void change('POST', '/alerts/dismiss', { id: dueId })}><X size={18} /></Button>
        </motion.div>}
        {held > 0 && <motion.div key="held" layout className={strip}><span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--warning)' }} /><a href="#import" className="flex-1 text-[15px] font-medium leading-snug hover:underline">{plural(held, 'bank file')} {held === 1 ? 'needs' : 'need'} a quick check.</a></motion.div>}
        {alerts.slice(0, 4).map((a, i) => (
          <motion.div key={a.id} layout exit={{ opacity: 0 }} className={cn(strip, i > 0 && 'max-md:hidden')}>
            <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: a.kind === 'back' ? 'var(--critical)' : a.kind === 'price' ? 'var(--warning)' : 'var(--accent)' }} />
            <a href="#renewals" className="min-w-0 flex-1 text-[15px] font-medium leading-snug hover:underline">{say(a, today)}</a>
            <Button look="ghost" size="icon" aria-label="Dismiss" onClick={() => void change('POST', '/alerts/dismiss', { id: a.id })}><X size={18} /></Button>
          </motion.div>
        ))}
        {waiting > 0 && <motion.div key="check" layout className={strip}><span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-accent" /><a href="#sorting" className="flex-1 text-[15px] font-medium leading-snug hover:underline">{plural(waiting, 'purchase')} you changed by hand now {waiting === 1 ? 'matches' : 'match'} a rule. Check {waiting === 1 ? 'it' : 'them'}.</a></motion.div>}
      </AnimatePresence>
      {alerts.length > 4 && <a href="#renewals" className="self-center px-4 text-sm font-semibold text-accent max-md:hidden">{alerts.length - 4} more under Renewals</a>}
      {alerts.length > 1 && <a href="#renewals" className="px-4 text-sm font-semibold text-accent md:hidden">{alerts.length - 1} more under Renewals</a>}
    </div>
  )
}

function Details({ w, onClose, onConfigure }: { w: Widget; onClose: () => void; onConfigure: () => void }) {
  const { data } = useApp()
  const { txns, range, today } = useQuery(w)
  const rows = w.query.sort === 'biggest' && w.view === 'list' ? [...txns].sort((a, b) => a.amountCents - b.amountCents) : txns
  return (
    <Sheet open onClose={onClose} title={titleOf(w, data)} description={`${plural(txns.length, 'transaction')}, ${fmtDate(range.from)} to ${fmtDate(range.to < today ? range.to : today)}`} footer={<Button className="flex-1" onClick={onConfigure}>Customize this component</Button>}>
      <div className="-mx-3"><TxnList txns={rows} /></div>
    </Sheet>
  )
}

export function Dashboard() {
  const { data, today, setWidgets } = useApp()
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [config, setConfig] = useState<{ w: Widget; isNew: boolean } | null>(null)
  const [open, setOpen] = useState<Widget | null>(null)
  const [added, setAdded] = useState('')
  const area = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!added) return
    const t = setTimeout(() => document.querySelector(`[data-id="${added}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 250)
    return () => clearTimeout(t)
  }, [added])

  const remove = (w: Widget) => {
    const before = data.widgets
    setWidgets((ws) => ws.filter((x) => x.id !== w.id))
    toast(`${titleOf(w, data)} removed.`, { duration: 8000, action: { label: 'Undo', onClick: () => setWidgets((ws) => [...ws.map((x) => before.find((b) => b.id === x.id) ?? x), w]) } })
  }
  const copy = (w: Widget) => { const c = copyOf(w); setWidgets((ws) => [...ws, c]); setAdded(c.id) }
  const openWidget = (w: Widget) => {
    if (w.view === 'renewals') location.hash = 'renewals'
    else if (w.view === 'budgets') location.hash = 'sorting'
    else if (w.view === 'loan') location.hash = 'plan'
    else setOpen(w)
  }

  return (
    <>
      <PageTitle aside={
        <div className="flex gap-2">
          {editing ? <><Button onClick={() => setAdding(true)}><Plus size={18} />Add</Button><Button look="solid" onClick={() => setEditing(false)}><Check size={18} />Done</Button></>
            : <Button onClick={() => setEditing(true)}><LayoutGrid size={17} />Edit layout</Button>}
        </div>
      }>{fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</PageTitle>
      {editing ? <p className="-mt-2 mb-4 text-[15px] text-ink-2"><span className="pointer-coarse:hidden">Drag to move. Pull the corner to resize. With a keyboard, use the arrows, and hold Shift to resize.</span><span className="hidden pointer-coarse:inline">Drag by the dots. Pull the corner to resize. Other screen sizes keep their own layout.</span></p> : <Alerts />}

      <div ref={area}>{data.widgets.length ? <Grid editing={editing} onOpen={openWidget} onConfigure={(w) => setConfig({ w, isNew: false })} onCopy={copy} onRemove={remove} /> : (
        <div className="rounded-[18px] bg-surface p-10 text-center"><h2 className="text-xl font-semibold">Your dashboard is empty</h2><div className="mt-5 flex justify-center gap-2"><Button look="solid" onClick={() => setAdding(true)}><Plus size={18} />Add a component</Button><Button onClick={() => setWidgets(starterWidgets())}>Use the starter layout</Button></div></div>
      )}</div>
      {editing && data.widgets.length > 0 && <Button look="ghost" className="mt-6" onClick={() => { const before = data.widgets; setWidgets(starterWidgets()); toast('Back to the starter layout.', { duration: 10_000, action: { label: 'Undo', onClick: () => setWidgets(before) } }) }}>Start over with the starter layout</Button>}

      <AddSheet open={adding} onClose={() => setAdding(false)} onPick={(w) => { setAdding(false); setConfig({ w, isNew: true }) }} />
      {config && <ConfigSheet key={config.w.id} start={config.w} isNew={config.isNew} grid={gridFor(area.current?.clientWidth ?? 1200)} onCopy={() => { copy(config.w); setConfig(null) }} onRemove={() => { remove(config.w); setConfig(null) }} onClose={() => setConfig(null)} onSave={(w) => {
        setWidgets((ws) => (config.isNew ? [...ws, w] : ws.map((x) => (x.id === w.id ? w : x))))
        setConfig(null)
        if (config.isNew) { setEditing(true); setAdded(w.id) }
      }} />}
      {open && <Details w={open} onClose={() => setOpen(null)} onConfigure={() => { setConfig({ w: open, isNew: false }); setOpen(null) }} />}
    </>
  )
}
