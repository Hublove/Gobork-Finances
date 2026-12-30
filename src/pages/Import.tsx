import { FileUp, Trash2, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { fmtDate } from '../../shared/dates.ts'
import type { ImportOptions, ImportPreview } from '../../shared/types.ts'
import { Button, Card, cn, Dot, Field, Input, PageTitle, Select, TagPill } from '../components/ui.tsx'
import { money, plural } from '../format.ts'
import { useApp } from '../state.tsx'

const HOW = [
  { bank: 'AMEX', steps: 'On the website, open Statements & Activity, choose Download, then CSV.' },
  { bank: 'Wealthsimple', steps: 'On the website, open Profile, then Documents, Generate document, Custom activity statement, and Download CSV. For the credit card, open the card and choose Download activities.' },
  { bank: 'CIBC', steps: 'On the website, choose Download Transactions from the menu, pick the account and dates, then the CSV or spreadsheet format.' },
]
const GUESSED = { amex: 'AMEX', wealthsimple: 'Wealthsimple', cibc: 'CIBC' }
interface Pending { inboxId?: string; options: ImportOptions; preview: ImportPreview | null; error: string }

export function Import() {
  const { data, call, change, refresh, category, tag } = useApp()
  const [files, setFiles] = useState<Pending[]>([])
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const [undoId, setUndoId] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const inbox = data.inbox
  const watching = inbox !== null
  // Files dropped in the folder show up here without a reload.
  useEffect(() => { if (!watching) return; const t = setInterval(() => void refresh(), 10_000); return () => clearInterval(t) }, [watching, refresh])
  const waiting = (inbox?.waiting ?? []).filter((w) => !files.some((f) => f.inboxId === w.id))

  const look = async (options: ImportOptions): Promise<Pending> => {
    try { return { options, preview: await call<ImportPreview>('POST', '/import/preview', options), error: '' } } catch (e) { return { options, preview: null, error: (e as Error).message } }
  }
  const add = async (list: FileList | null) => {
    const picked = [...(list ?? [])]
    if (!picked.length) return
    setBusy(true)
    const next = await Promise.all(picked.map(async (f) => (f.size > 5 * 1024 * 1024 ? { options: { text: '', filename: f.name }, preview: null, error: 'That file is over 5 MB. Export a shorter period.' } : look({ text: await f.text(), filename: f.name }))))
    setFiles((x) => [...x, ...next])
    setBusy(false)
    if (input.current) input.current.value = ''
  }
  const review = async (id: string) => {
    setBusy(true)
    try {
      const next = await look(await call<{ text: string; filename: string }>('GET', `/inbox/${id}`))
      setFiles((x) => [...x, { ...next, inboxId: id }])
    } catch (e) { toast.error((e as Error).message); await refresh() }
    setBusy(false)
  }
  /** Tells the folder this file is finished with. If the server got there first, that's fine too. */
  const settle = async (id: string | undefined, added: number | null) => { if (id) { await call('POST', `/inbox/${id}/done`, { added }).catch(() => {}); await refresh() } }
  const update = async (i: number, patch: Partial<ImportOptions>) => { const next = await look({ ...files[i]!.options, ...patch }); setFiles((x) => x.map((f, j) => (j === i ? { ...next, inboxId: f.inboxId } : f))) }
  const drop = (i: number) => setFiles((x) => x.filter((_, j) => j !== i))
  const never = async (i: number) => { await settle(files[i]!.inboxId, null); drop(i) }
  const save = async (i: number) => {
    setBusy(true)
    const { options, preview, inboxId } = files[i]!
    const r = await change<{ added: number; duplicates: number }>('POST', '/import', { ...options, flip: preview!.flip })
    if (r) {
      await settle(inboxId, r.added)
      toast.success(`${plural(r.added, 'transaction')} added.${r.duplicates ? ` ${r.duplicates} you already had.` : ''}`)
      const rest = files.filter((_, j) => j !== i)
      // The account just made may now fit another waiting file.
      setFiles(await Promise.all(rest.map(async (f) => (f.preview ? { ...(await look(f.options)), inboxId: f.inboxId } : f))))
      if (!rest.length && !waiting.length) location.hash = 'dashboard'
    }
    setBusy(false)
  }

  return (
    <>
      <PageTitle>Import</PageTitle>
      <div onDragOver={(e: DragEvent) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e: DragEvent) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files) }}
        className={cn('rounded-[18px] border-2 border-dashed p-10 text-center transition-colors', over ? 'border-accent bg-soft' : 'border-line bg-surface')}>
        <FileUp size={32} className="mx-auto text-accent" />
        <p className="mt-3 text-lg font-semibold">Drop your bank files here</p>
        <p className="mt-1 text-ink-2">AMEX, Wealthsimple or CIBC, as CSV. Overlapping dates are fine.</p>
        <Button look="solid" className="mt-5" disabled={busy} onClick={() => input.current?.click()}>Choose files</Button>
        <input ref={input} type="file" accept=".csv,text/csv,.txt" multiple hidden onChange={(e) => void add(e.target.files)} />
      </div>

      {inbox?.problem && <p className="mt-4 flex gap-2 font-medium text-bad"><TriangleAlert size={20} className="shrink-0" />{inbox.problem}</p>}
      {waiting.length > 0 && <Card className="mt-4"><h2 className="text-lg font-semibold">Waiting in your folder</h2><ul className="mt-1 divide-y divide-line">{waiting.map((w) => (
        <li key={w.id} className="flex items-center gap-3 py-3"><div className="min-w-0 flex-1"><p className="truncate font-medium">{w.filename}</p><p className="text-[15px] text-ink-2">{w.reason}</p></div>{w.canReview && <Button look="solid" size="sm" disabled={busy} onClick={() => void review(w.id)}>Check it</Button>}</li>
      ))}</ul></Card>}
      {inbox && !inbox.problem && <p className="mt-3 text-[15px] text-ink-2">Files saved to your bank file folder come in by themselves.{inbox.last && ` Last one: ${inbox.last.filename}, ${inbox.last.added === null ? 'skipped' : `${inbox.last.added} added`}.`}</p>}

      {files.map((f, i) => {
        const p = f.preview
        return (
          <Card key={`${f.options.filename}-${i}`} className="mt-4">
            <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{p ? p.accountName : f.options.filename}</h2><p className="text-[15px] text-ink-2">{p ? `${f.options.filename}, ${fmtDate(p.from)} to ${fmtDate(p.to, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</p></div></div>
            {f.error && <p className="mt-3 flex gap-2 font-medium text-bad"><TriangleAlert size={20} className="shrink-0" />{f.error}</p>}
            {p && <>
              <div className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">{[['New', String(p.newRows)], ['Already here', String(p.duplicates)], ['Money out', money(p.outCents)], ['Money in', money(p.inCents)]].map(([k, v]) => <div key={k} className="rounded-xl bg-sunken p-3"><p className="text-sm text-ink-2">{k}</p><p className="text-lg font-semibold">{v}</p></div>)}</div>
              {p.warnings.map((w) => <p key={w} className="mb-2 flex gap-2 rounded-xl p-3 text-[15px] font-medium text-[#3d2a00]" style={{ background: 'var(--honey)' }}><TriangleAlert size={19} className="shrink-0" />{w}</p>)}
              <p className="mb-1 text-sm font-semibold">Does this look right?</p>
              <ul className="divide-y divide-line">{p.sample.map((r, j) => <li key={j} className="flex items-center gap-3 py-2 text-[15px]"><span className="w-14 shrink-0 text-ink-2">{fmtDate(r.date)}</span><span className="min-w-0 flex-1 truncate font-medium">{r.merchant}</span><span className="hidden items-center gap-2 text-sm text-ink-2 sm:flex"><Dot color={category(r.category)?.color} />{category(r.category)?.name}{r.tags.map((t) => <TagPill key={t}>{tag(t)?.name}</TagPill>)}</span><span className={cn('w-24 text-right font-semibold', r.amountCents > 0 && 'text-good')}>{r.amountCents > 0 ? '+' : '−'}{money(Math.abs(r.amountCents))}</span></li>)}</ul>
              {p.skipped.length > 0 && <details className="mt-3 text-[15px]"><summary className="font-semibold text-accent">{plural(p.skipped.length, 'line')} left out</summary><ul className="mt-1 text-ink-2">{p.skipped.slice(0, 50).map((s) => <li key={s.line}>Line {s.line}: {s.reason}.</li>)}</ul></details>}
              <details className="mt-3"><summary className="text-[15px] font-semibold text-accent">Something looks wrong</summary>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <Field label="Purchases show as money in"><Button className="w-full" onClick={() => void update(i, { flip: !p.flip })}>Swap in and out</Button></Field>
                  <Field label="Account"><Select value={p.accountId ?? 0} onChange={(e) => void update(i, { accountId: Number(e.target.value), flip: undefined })}><option value={0}>New account</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
                  {p.accountId === null && <>
                    <Field label="Bank"><Select value={p.bank} onChange={(e) => void update(i, { bank: e.target.value as ImportPreview['bank'] })}>{Object.entries(GUESSED).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Select></Field>
                    <Field label="Type"><Select value={p.kind} onChange={(e) => void update(i, { kind: e.target.value as ImportPreview['kind'] })}><option value="chequing">Chequing or cash</option><option value="credit">Credit card</option></Select></Field>
                    <Field label="Account name"><Input maxLength={60} placeholder={p.accountName} value={f.options.accountName ?? ''} onChange={(e) => setFiles((x) => x.map((g, j) => (j === i ? { ...g, options: { ...g.options, accountName: e.target.value } } : g)))} /></Field>
                  </>}
                  {p.dateOrder && <Field label="Dates are written"><Select value={p.dateOrder} onChange={(e) => void update(i, { dateOrder: e.target.value as 'mdy' })}><option value="mdy">Month first</option><option value="dmy">Day first</option></Select></Field>}
                </div>
              </details>
            </>}
            <div className="mt-5 flex flex-wrap gap-2">{p && <Button look="solid" disabled={busy || p.newRows === 0} onClick={() => void save(i)}>{p.newRows ? `Add ${p.newRows}` : 'Nothing new to add'}</Button>}<Button onClick={() => drop(i)}>{f.inboxId ? 'Not now' : p ? 'Skip this file' : 'Dismiss'}</Button>{f.inboxId && <Button look="ghost" onClick={() => void never(i)}>Never import this</Button>}</div>
          </Card>
        )
      })}

      <div className="mt-9 grid grid-cols-1 gap-9 lg:grid-cols-2">
        <section><h2 className="mb-3 text-xl font-semibold">Where to get the files</h2><Card className="space-y-4">{HOW.map((h) => <div key={h.bank}><h3 className="font-semibold">{h.bank}</h3><p className="text-[15px] text-ink-2">{h.steps}</p></div>)}</Card></section>
        {data.imports.length > 0 && <section><h2 className="mb-3 text-xl font-semibold">Past imports</h2><Card className="py-2"><ul className="divide-y divide-line">{data.imports.map((r) => (
          <li key={r.id} className="py-3">
            <div className="flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate font-medium">{data.accounts.find((a) => a.id === r.accountId)?.name}</p><p className="truncate text-sm text-ink-2">{fmtDate(r.createdAt.slice(0, 10))}, {plural(r.rows, 'transaction')}, {r.filename}</p></div><Button look="ghost" size="icon" aria-label={`Remove import ${r.filename}`} onClick={() => setUndoId(r.id)}><Trash2 size={17} /></Button></div>
            {undoId === r.id && <div className="mt-2 rounded-xl bg-sunken p-3"><p className="font-medium">Remove these {plural(r.rows, 'transaction')}? Tags and changes you made on them go too.</p><div className="mt-2 flex gap-2"><Button size="sm" look="bad" onClick={async () => { await change('DELETE', `/imports/${r.id}`); setUndoId(null) }}>Remove</Button><Button size="sm" onClick={() => setUndoId(null)}>Keep them</Button></div></div>}
          </li>
        ))}</ul></Card></section>}
      </div>
    </>
  )
}
