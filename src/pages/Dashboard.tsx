import { Check, LayoutGrid, Plus, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { fmtDate } from '../../shared/dates.ts'
import { filesDue, payWeek } from '../../shared/query.ts'
import { renewalAlerts, type Alert } from '../../shared/renewals.ts'
import { starterWidgets } from '../../shared/starter.ts'
import type { Txn, Widget } from '../../shared/types.ts'
import { Grid } from '../components/Grid.tsx'
import { TxnList } from '../components/Txns.tsx'
import { Button, cn, PageTitle, Sheet } from '../components/ui.tsx'
import { useQuery, when } from '../components/views.tsx'
import { WorthDetails } from '../components/Worth.tsx'
import { AddSheet, ConfigSheet } from '../components/WidgetSheet.tsx'
import { money, plural } from '../format.ts'
import { useBackCloses } from '../history.ts'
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
  const [all, setAll] = useState(false)
  const [sure, setSure] = useState(false)
  const alerts = renewalAlerts(renewals, data.dismissedAlerts, today)
  const due = filesDue(data.accounts, data.plan.payday, today)
  const dueId = `files:${due.since}`
  const askFiles = mode === 'real' && due.accounts.length > 0 && !data.dismissedAlerts.includes(dueId)
  const held = data.inbox?.waiting.length ?? 0
  const news = data.inbox?.news
  const dismiss = async (id: string, name: string) => {
    if (await change('POST', '/alerts/dismiss', { id })) toast(`${name} dismissed.`, { duration: 10_000, action: { label: 'Undo', onClick: () => void change('POST', '/alerts/restore', { id }) } })
  }
  const answerNews = async (remove: boolean) => { if (await change('POST', '/inbox-news', { remove })) { setSure(false); if (remove) toast.success('Taken out. To add a file again, choose it under Import.') } }
  const waiting = data.suggestions.length
  const strip = 'flex min-h-12 items-center gap-3 overflow-hidden rounded-2xl bg-surface py-1 pl-4 pr-1.5'
  if (!alerts.length && !waiting && !askFiles && !held && !news?.files) return null
  return (
    <div className="mb-3 grid grid-cols-1 gap-2 lg:grid-cols-2" role="region" aria-label="Alerts">
      <AnimatePresence initial={false}>
        {!!news?.files && <motion.div key="news" layout exit={{ opacity: 0 }} className={cn(strip, 'flex-wrap')}>
          <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-accent" />
          {sure ? <>
            <p className="min-w-0 flex-1 basis-60 text-[15px] font-medium leading-snug">Take out {news.added === 1 ? 'this transaction' : `these ${news.added} transactions`}?{news.touched > 0 && ` You changed ${news.touched} by hand, and that goes too.`}</p>
            <Button size="sm" look="bad" onClick={() => void answerNews(true)}>Take out</Button><Button size="sm" onClick={() => setSure(false)}>Keep</Button>
          </> : <>
            <a href="#import" className="flex min-h-11 min-w-0 flex-1 items-center text-[15px] font-medium leading-snug hover:underline">{plural(news.files, 'bank file')} came in, {news.added} new.</a>
            <Button size="sm" look="ghost" className="text-accent" onClick={() => setSure(true)}>Undo</Button>
            <Button look="ghost" size="icon" aria-label="Got it" onClick={() => void answerNews(false)}><X size={18} /></Button>
          </>}
        </motion.div>}
        {askFiles && <motion.div key={dueId} layout exit={{ opacity: 0 }} className={strip}>
          <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-accent" />
          <a href="#import" className="flex min-h-11 min-w-0 flex-1 items-center text-[15px] font-medium leading-snug hover:underline">Time for this week's bank files: {new Intl.ListFormat('en-CA').format(due.accounts.map((a) => a.name))}.</a>
          <Button look="ghost" size="icon" aria-label="Skip this week" onClick={() => void dismiss(dueId, 'Reminder')}><X size={18} /></Button>
        </motion.div>}
        {held > 0 && <motion.div key="held" layout className={strip}><span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: 'var(--warning)' }} /><a href="#import" className="flex min-h-11 min-w-0 flex-1 items-center text-[15px] font-medium leading-snug hover:underline">{plural(held, 'bank file')} {held === 1 ? 'needs' : 'need'} a quick check.</a></motion.div>}
        {alerts.slice(0, all ? undefined : 4).map((a, i) => (
          <motion.div key={a.id} layout exit={{ opacity: 0 }} className={cn(strip, i > 0 && !all && 'max-md:hidden')}>
            <span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: a.kind === 'back' ? 'var(--critical)' : a.kind === 'price' ? 'var(--warning)' : 'var(--accent)' }} />
            <a href="#renewals" className="flex min-h-11 min-w-0 flex-1 items-center text-[15px] font-medium leading-snug hover:underline">{say(a, today)}</a>
            <Button look="ghost" size="icon" aria-label={`Dismiss: ${say(a, today)}`} onClick={() => void dismiss(a.id, 'Alert')}><X size={18} /></Button>
          </motion.div>
        ))}
        {waiting > 0 && <motion.div key="check" layout className={strip}><span aria-hidden className="h-6 w-1.5 shrink-0 rounded-full bg-accent" /><a href="#sorting" className="flex min-h-11 min-w-0 flex-1 items-center text-[15px] font-medium leading-snug hover:underline">{plural(waiting, 'purchase')} you changed by hand now {waiting === 1 ? 'matches' : 'match'} a rule. Check {waiting === 1 ? 'it' : 'them'}.</a></motion.div>}
      </AnimatePresence>
      {!all && alerts.length > 1 && <Button look="ghost" className={cn('justify-self-start text-accent', alerts.length <= 4 && 'md:hidden')} onClick={() => setAll(true)}><span className="md:hidden">Show {alerts.length - 1} more</span><span className="max-md:hidden">Show {alerts.length - 4} more</span></Button>}
    </div>
  )
}

/** What was tapped: a whole component, or the purchases behind one part of it. */
interface Opened { w: Widget; part?: { label: string; ids: number[] } }
const spentOn = (txns: Txn[]) => -txns.reduce((s, t) => s + t.amountCents, 0) || 0
function Details({ w, part, onClose, onConfigure }: Opened & { onClose: () => void; onConfigure: () => void }) {
  const { data } = useApp()
  const { txns, range, today } = useQuery(w)
  const week = w.view === 'left' ? payWeek(data.transactions, data.plan, today) : null
  const ids = part && new Set(part.ids)
  const found = ids ? data.transactions.filter((t) => ids.has(t.id)) : (week?.txns ?? txns)
  const rows = w.query.sort === 'biggest' && w.view === 'list' ? [...found].sort((a, b) => a.amountCents - b.amountCents) : found
  const total = spentOn(rows)
  const dates = part ? '' : `, ${fmtDate(week?.start ?? range.from)} to ${fmtDate(range.to < today && !week ? range.to : today)}`
  return (
    <Sheet open onClose={onClose} title={part?.label ?? titleOf(w, data)} description={`${money(Math.abs(total))} ${total < 0 ? 'in' : 'spent'} across ${plural(rows.length, 'transaction')}${dates}`} footer={part ? undefined : <Button className="flex-1" onClick={onConfigure}>Customize this component</Button>}>
      {!rows.length && <p className="py-6 text-center text-ink-2">Nothing here.</p>}
      <div className="-mx-3"><TxnList txns={rows} /></div>
      {!part && !!week?.covered.length && <section className="mt-6"><h3 className="font-semibold">Already set aside, {money(spentOn(week.covered))}</h3><p className="text-[15px] text-ink-2">Bills you save for a bit each week, so they don't count here.</p><div className="-mx-3"><TxnList txns={week.covered} /></div></section>}
    </Sheet>
  )
}

export function Dashboard() {
  const { data, today, setWidgets } = useApp()
  const [editing, setEditing] = useState(false)
  const [adding, setAdding] = useState(false)
  const [config, setConfig] = useState<{ w: Widget; isNew: boolean } | null>(null)
  const [open, setOpen] = useState<Opened | null>(null)
  const [added, setAdded] = useState('')
  useBackCloses(editing, () => setEditing(false))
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
    else setOpen({ w })
  }

  const configureOpen = () => { if (open) setConfig({ w: open.w, isNew: false }); setOpen(null) }

  return (
    <>
      <PageTitle aside={
        <div className="flex gap-2">
          {editing ? <><Button onClick={() => setAdding(true)}><Plus size={18} />Add</Button><Button look="solid" onClick={() => setEditing(false)}><Check size={18} />Done</Button></>
            : <Button onClick={() => setEditing(true)}><LayoutGrid size={17} />Edit layout</Button>}
        </div>
      }>{fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</PageTitle>
      {editing ? <p className="-mt-2 mb-4 text-[15px] text-ink-2"><span className="pointer-coarse:hidden">Drag to move. Pull the corner to resize. With a keyboard, use the arrows, and hold Shift to resize.</span><span className="hidden pointer-coarse:inline">Drag by the dots. Pull the corner to resize. Other screen sizes keep their own layout.</span></p> : <Alerts />}

      <div ref={area}>{data.widgets.length ? <Grid editing={editing} onOpen={openWidget} onPick={(w, label, txns) => setOpen({ w, part: { label, ids: txns.map((t) => t.id) } })} onConfigure={(w) => setConfig({ w, isNew: false })} onCopy={copy} onRemove={remove} /> : (
        <div className="rounded-[18px] bg-surface p-10 text-center"><h2 className="text-xl font-semibold">Your dashboard is empty</h2><div className="mt-5 flex justify-center gap-2"><Button look="solid" onClick={() => setAdding(true)}><Plus size={18} />Add a component</Button><Button onClick={() => setWidgets(starterWidgets())}>Use the starter layout</Button></div></div>
      )}</div>
      {editing && data.widgets.length > 0 && <Button look="ghost" className="mt-6" onClick={() => { const before = data.widgets; setWidgets(starterWidgets()); toast('Back to the starter layout.', { duration: 10_000, action: { label: 'Undo', onClick: () => setWidgets(before) } }) }}>Start over with the starter layout</Button>}

      <AddSheet open={adding} onClose={() => setAdding(false)} onPick={(w) => { setAdding(false); setConfig({ w, isNew: true }) }} />
      {config && <ConfigSheet key={config.w.id} start={config.w} isNew={config.isNew} grid={gridFor(area.current?.clientWidth ?? 1200)} onCopy={() => { copy(config.w); setConfig(null) }} onRemove={() => { remove(config.w); setConfig(null) }} onClose={() => setConfig(null)} onSave={(w) => {
        setWidgets((ws) => (config.isNew ? [...ws, w] : ws.map((x) => (x.id === w.id ? w : x))))
        setConfig(null)
        if (config.isNew) { setEditing(true); setAdded(w.id) }
      }} />}
      {open && (open.w.view === 'worth' ? <WorthDetails w={open.w} title={titleOf(open.w, data)} onClose={() => setOpen(null)} onConfigure={configureOpen} /> : <Details {...open} onClose={() => setOpen(null)} onConfigure={configureOpen} />)}
    </>
  )
}
