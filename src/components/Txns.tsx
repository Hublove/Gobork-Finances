import { Hand, Plus, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
import { fmtDate } from '../../shared/dates.ts'
import { renewalKey } from '../../shared/renewals.ts'
import { matches } from '../../shared/rules.ts'
import { isSpendCategory, type Change, type Rule, type Tag, type Txn } from '../../shared/types.ts'
import { money, plural } from '../format.ts'
import { useApp } from '../state.tsx'
import { Button, Chips, cn, Field, Flag, hasMistake, Input, MoneyInput, Select, Sheet, TagPill } from './ui.tsx'

export function TxnRow({ t, onClick }: { t: Txn; onClick: () => void }) {
  const { category, tag, data } = useApp()
  return (
    <button type="button" onClick={onClick} className="flex min-h-14 w-full items-center gap-3 rounded-control px-3 py-2 text-left hover:bg-sunken">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2"><span className="truncate font-medium">{t.merchant}</span>{t.locked && <Hand size={14} className="shrink-0 text-ink-2" aria-label="Changed by hand" />}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">{t.category === 'other' ? <Flag tone="ask">Not sorted yet</Flag> : category(t.category)?.name}<span className="max-sm:hidden">{data.accounts.find((a) => a.id === t.accountId)?.name}</span>{t.tags.map((x) => <TagPill key={x.id} auto={x.source === 'rule'}>{tag(x.id)?.name}</TagPill>)}</span>
      </span>
      <span className={cn('font-semibold', t.category === 'transfer' ? 'text-ink-2' : t.amountCents > 0 && 'text-good')}>{t.amountCents > 0 ? '+' : ''}{money(Math.abs(t.amountCents))}</span>
    </button>
  )
}

export function TxnList({ txns, limit = 60 }: { txns: Txn[]; limit?: number }) {
  const [shown, setShown] = useState(limit)
  const [openId, setOpenId] = useState<number | null>(null)
  const { data } = useApp()
  const open = data.transactions.find((t) => t.id === openId)
  let last = ''
  return (
    <>
      {txns.slice(0, shown).map((t) => {
        const head = t.date !== last
        last = t.date
        return <div key={t.id}>{head && <p className="px-3 pb-1 pt-4 text-sm font-semibold text-ink-2">{fmtDate(t.date, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}</p>}<div className={cn(!head && 'rules')}>{!head && <span />}<TxnRow t={t} onClick={() => setOpenId(t.id)} /></div></div>
      })}
      {txns.length > shown && <Button className="mt-4 w-full" onClick={() => setShown(shown + 100)}>Show more ({txns.length - shown} left)</Button>}
      {open && <TxnSheet key={open.id} t={open} onClose={() => setOpenId(null)} />}
    </>
  )
}

export function NewTag({ onMade }: { onMade: (t: Tag) => void }) {
  const { change } = useApp()
  const [name, setName] = useState('')
  const make = async () => {
    if (!name.trim()) return
    const t = await change<Tag>('POST', '/tags', { name })
    if (t) { setName(''); onMade(t) }
  }
  return <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); void make() }}><Input value={name} maxLength={40} placeholder="New tag" aria-label="New tag" onChange={(e) => setName(e.target.value)} /><Button type="submit" disabled={!name.trim()}><Plus size={17} />Add</Button></form>
}

export const blankRule = (): Omit<Rule, 'id'> => ({ enabled: true, text: '', accountId: null, direction: 'any', minCents: null, maxCents: null, category: null, tags: [] })

function TxnSheet({ t, onClose }: { t: Txn; onClose: () => void }) {
  const { data, change, tag, category, saveRule, markRenewal, renewals, offerUndo } = useApp()
  const [offer, setOffer] = useState<Pick<Rule, 'category' | 'tags'> | null>(null)
  const [editRule, setEditRule] = useState(false)
  const path = `/transactions/${t.id}`
  const addToOffer = (patch: { category?: string; tag?: number }) => setOffer((o) => ({ category: patch.category ?? o?.category ?? null, tags: patch.tag ? [...new Set([...(o?.tags ?? []), patch.tag])] : (o?.tags ?? []) }))
  const setTag = async (id: number, on: boolean) => {
    const r = await change<{ change: Change }>('PATCH', path, { tag: id, on })
    if (!r) return
    offerUndo(r.change)
    if (on) addToOffer({ tag: id })
    else setOffer((o) => { const tags = o?.tags.filter((x) => x !== id) ?? []; return o && (tags.length || o.category) ? { ...o, tags } : null })
  }
  const on = t.tags.map((x) => x.id)
  const rule = { ...blankRule(), text: t.merchant.replaceAll(',', ' '), ...offer }
  const others = offer ? data.transactions.filter((x) => x.id !== t.id && matches(rule, x)).length : 0
  const what = offer && [offer.category && category(offer.category)?.name, ...offer.tags.map((id) => tag(id)?.name)].filter(Boolean).join(' and ')
  const renewing = renewals.find((r) => r.txnIds.includes(t.id))
  return (
    <>
      <Sheet open={!editRule} onClose={onClose} title={t.merchant} description={`${money(Math.abs(t.amountCents))} ${t.amountCents > 0 ? 'in' : 'out'} on ${fmtDate(t.date, { month: 'long', day: 'numeric', year: 'numeric' })}`}>
        <div className="space-y-6">
          {offer && (
            <div className="rounded-card bg-soft p-4" role="status">
              <div className="flex items-start gap-3"><Sparkles size={20} className="mt-0.5 shrink-0 text-accent" /><p className="flex-1 font-medium">Always mark {t.merchant} as {what}?{others > 0 && <span className="block text-sm font-normal text-ink-2">{plural(others, 'other purchase')} would match.</span>}</p><Button look="ghost" size="icon" className="-mr-2 -mt-2" aria-label="No thanks" onClick={() => setOffer(null)}><X size={18} /></Button></div>
              <div className="mt-3 flex gap-2"><Button look="solid" size="sm" onClick={async () => { if (await saveRule(rule)) setOffer(null) }}>Make it a rule</Button><Button size="sm" look="ghost" onClick={() => setEditRule(true)}>Adjust first</Button></div>
            </div>
          )}
          <div><p className="mb-2 text-sm font-semibold">Tags <span className="font-normal text-ink-2">(any number)</span></p><Chips label="Tags" options={data.tags} value={on} onChange={(v) => { const id = v.find((x) => !on.includes(x)) ?? on.find((x) => !v.includes(x))!; void setTag(id, v.includes(id)) }} empty="Make your first tag below." /><NewTag onMade={(n) => void setTag(n.id, true)} /></div>
          <div><p className="mb-2 text-sm font-semibold">Category <span className="font-normal text-ink-2">(pick one)</span></p><Chips single label="Category, pick one" options={data.categories} value={[t.category]} onChange={async ([id]) => { if (!id || id === t.category) return; const r = await change<{ change: Change }>('PATCH', path, { category: id }); if (r) { offerUndo(r.change); addToOffer({ category: id }) } }} /></div>
          {!renewing && t.amountCents < 0 && isSpendCategory(t.category) && <Field label="Does this renew?" hint="It will show under Renewals with its next date."><Select value="" onChange={(e) => e.target.value && void markRenewal({ key: renewalKey(t), name: t.merchant }, 'keep', e.target.value as 'monthly')}><option value="">No</option><option value="weekly">Every week</option><option value="monthly">Every month</option><option value="yearly">Every year</option></Select></Field>}
          {renewing && <p className="flex flex-wrap items-center justify-between gap-2 rounded-control bg-surface p-3 text-[15px]"><span><span className="font-semibold">Renews every {{ weekly: 'week', monthly: 'month', yearly: 'year' }[renewing.cadence]}.</span> {renewing.status === 'cancelled' ? 'You marked it as cancelled.' : 'You can see it under Renewals.'}</span><Button size="sm" onClick={() => void markRenewal(renewing, 'ignored')}>Not a renewal</Button></p>}
          <div className="text-sm text-ink-2"><p>From the bank: {t.description}</p><p className="mt-1">{data.accounts.find((a) => a.id === t.accountId)?.name}</p>
            {t.locked && <div className="mt-3 flex items-center gap-3"><p className="flex-1">You changed this by hand, so rules leave it alone.</p><Button size="sm" onClick={async () => { setOffer(null); offerUndo((await change<{ change: Change }>('PATCH', path, { unlock: true }))?.change) }}>Let rules handle it</Button></div>}
          </div>
        </div>
      </Sheet>
      {editRule && <RuleSheet start={rule} onClose={(saved) => { setEditRule(false); if (saved) setOffer(null) }} />}
    </>
  )
}

export function RuleSheet({ start, onClose }: { start: Omit<Rule, 'id'> & { id?: number }; onClose: (saved?: boolean) => void }) {
  const { data, saveRule } = useApp()
  const [r, setR] = useState(start)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<Rule>) => setR((x) => ({ ...x, ...p }))
  const hits = data.transactions.filter((t) => matches(r, t))
  const hand = hits.filter((t) => t.locked).length
  const ready = (!!r.category || r.tags.length > 0) && (r.text.replace(/[\s,]/g, '') !== '' || r.accountId !== null || r.direction !== 'any' || r.minCents !== null || r.maxCents !== null)
  return (
    <Sheet open onClose={() => onClose()} edited={JSON.stringify(r) !== JSON.stringify(start)} title={start.id ? 'Edit rule' : 'New rule'} description="Rules sort purchases you already have and new ones as they come in."
      footer={<><Button look="solid" className="flex-1" disabled={!ready || busy} onClick={async (e) => { if (hasMistake(e.currentTarget)) return; setBusy(true); const ok = await saveRule(r); setBusy(false); if (ok) onClose(true) }}>Save rule</Button><Button onClick={() => onClose()}>Cancel</Button></>}>
      <div className="space-y-6">
        <Field label="When the place contains" hint="Separate several with commas."><Input value={r.text} maxLength={200} placeholder="netflix, spotify" onChange={(e) => set({ text: e.target.value })} /></Field>
        <details open={r.accountId !== null || r.direction !== 'any' || r.minCents !== null || r.maxCents !== null}><summary className="text-sm font-semibold text-accent">More conditions</summary>
          <div className="mt-3 space-y-4">
            <Field label="Account"><Select value={r.accountId ?? ''} onChange={(e) => set({ accountId: e.target.value ? Number(e.target.value) : null })}><option value="">Any account</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
            <Field label="Direction"><Select value={r.direction} onChange={(e) => set({ direction: e.target.value as Rule['direction'] })}><option value="any">In or out</option><option value="out">Money out</option><option value="in">Money in</option></Select></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="At least"><MoneyInput value={r.minCents} onValue={(minCents) => set({ minCents })} /></Field><Field label="At most"><MoneyInput value={r.maxCents} onValue={(maxCents) => set({ maxCents })} /></Field></div>
          </div>
        </details>
        <div><p className="mb-2 text-sm font-semibold">Add these tags</p><Chips options={data.tags} value={r.tags} onChange={(tags) => set({ tags })} empty="Make your first tag below." /><NewTag onMade={(t) => setR((x) => ({ ...x, tags: [...x.tags, t.id] }))} /></div>
        <Field label="Set the category to"><Select value={r.category ?? ''} onChange={(e) => set({ category: e.target.value || null })}><option value="">Leave it as it is</option>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <div className="rounded-card border border-line bg-surface p-4">
          <p className="font-semibold">Matches {plural(hits.length, 'purchase')}</p>
          {hand > 0 && <p className="mt-1 text-sm text-ink-2">{hand} you changed by hand will go to “Check these” instead of changing.</p>}
          {hits.length > 0 && <details className="mt-2"><summary className="text-sm font-semibold text-accent">See them</summary><ul className="mt-2 space-y-1 text-sm">{hits.slice(0, 30).map((t) => <li key={t.id} className="flex justify-between gap-3"><span className="truncate">{fmtDate(t.date)} {t.merchant}</span><span className="">{money(Math.abs(t.amountCents))}</span></li>)}{hits.length > 30 && <li className="text-ink-2">and {hits.length - 30} more</li>}</ul></details>}
        </div>
      </div>
    </Sheet>
  )
}
