import { Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { fmtDate } from '../../shared/dates.ts'
import { FIXED_CATEGORIES, isSpendCategory, type Category, type Change, type Decision, type Rule, type Suggestion, type Txn } from '../../shared/types.ts'
import { blankRule, NewTag, RuleSheet } from '../components/Txns.tsx'
import { Button, Card, cn, Dot, Field, hasMistake, Input, MoneyInput, PageTitle, Select, Sheet, TagPill } from '../components/ui.tsx'
import { colorVar, money, plural } from '../format.ts'
import { useApp } from '../state.tsx'

function useDecide() {
  const { change, offerUndo } = useApp()
  return async (ids: number[], decision: Decision) => {
    offerUndo((await change<{ change: Change | null }>('POST', '/review', { ids, decision }))?.change)
  }
}

function Look({ category, tags }: { category: string; tags: number[] }) {
  const app = useApp()
  const c = app.category(category)
  return <span className="flex flex-wrap items-center gap-2"><span className="inline-flex items-center gap-1.5 font-medium"><Dot color={c?.color} />{c?.name}</span>{tags.map((t) => <TagPill key={t}>{app.tag(t)?.name}</TagPill>)}</span>
}
const after = (t: Txn, s: Suggestion) => ({ category: s.category?.id ?? t.category, tags: s.add.length ? [...t.tags.filter((x) => x.source === 'rule' && !s.drop.includes(x.id)).map((x) => x.id), ...s.add.map((x) => x.id)] : t.tags.map((x) => x.id).filter((x) => !s.drop.includes(x)) })

function Choices({ ids, both, small }: { ids: number[]; both: boolean; small?: boolean }) {
  const decide = useDecide()
  const size = small ? 'sm' : 'md'
  return <div className="flex flex-wrap gap-2"><Button size={size} onClick={() => void decide(ids, 'mine')}>Keep mine</Button><Button size={size} look="soft" onClick={() => void decide(ids, 'new')}>Use new</Button>{both && <Button size={size} onClick={() => void decide(ids, 'both')} title="Keeps your category and tags, and adds the new tags">Keep both</Button>}</div>
}

function CheckThese() {
  const { data } = useApp()
  const byId = new Map(data.transactions.map((t) => [t.id, t]))
  const groups = new Map<string, { t: Txn; s: Suggestion }[]>()
  for (const s of data.suggestions) {
    const t = byId.get(s.txnId)
    if (!t) continue
    // Similar means the same place, the same current sorting and the same suggested change.
    const key = JSON.stringify([t.merchant.toLowerCase(), t.category, t.tags.map((x) => x.id), s.category?.id, s.add.map((x) => x.id), s.drop])
    groups.set(key, [...(groups.get(key) ?? []), { t, s }])
  }
  if (!groups.size) return null
  const ids = data.suggestions.map((s) => s.txnId)
  return (
    <section className="mb-9" id="check">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div><h2 className="text-[17px] font-semibold">Check these</h2><p className="text-[15px] text-ink-2">You changed {ids.length === 1 ? 'this' : `these ${ids.length}`} by hand, and a rule now says something else.</p></div>
        {groups.size > 1 && <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold">All {ids.length}:</span><Choices small ids={ids} both={data.suggestions.some((s) => s.add.length)} /></div>}
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 lg:gap-x-9">
        {[...groups].map(([key, items]) => {
          const { t, s } = items[0]!
          const next = after(t, s)
          return (
            <Card key={key}>
              <h3 className="text-base font-semibold">{t.merchant} <span className="font-normal text-ink-2">{items.length > 1 ? `${items.length} similar` : `${money(Math.abs(t.amountCents))}, ${fmtDate(t.date)}`}</span></h3>
              <dl className="my-4 grid grid-cols-[4rem_1fr] items-center gap-y-2 text-[15px]"><dt className="text-ink-2">Yours</dt><dd><Look category={t.category} tags={t.tags.map((x) => x.id)} /></dd><dt className="text-ink-2">New</dt><dd><Look {...next} /></dd></dl>
              <Choices ids={items.map((i) => i.t.id)} both={s.add.length > 0} />
              {items.length > 1 && <details className="mt-3"><summary className="text-sm font-semibold text-accent">Decide one by one</summary><ul className="mt-2 divide-y divide-line">{items.map((i) => <li key={i.t.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>{fmtDate(i.t.date)}, {money(Math.abs(i.t.amountCents))}</span><Choices small ids={[i.t.id]} both={i.s.add.length > 0} /></li>)}</ul></details>}
            </Card>
          )
        })}
      </div>
    </section>
  )
}

function CategorySheet({ start, onClose }: { start: Category; onClose: () => void }) {
  const { change, data } = useApp()
  const [c, setC] = useState(start)
  const [sure, setSure] = useState(false)
  const exists = data.categories.some((x) => x.id === start.id)
  const fixed = (FIXED_CATEGORIES as readonly string[]).includes(start.id)
  const used = data.transactions.filter((t) => t.category === start.id).length
  return (
    <Sheet open onClose={onClose} edited={JSON.stringify(c) !== JSON.stringify(start)} title={exists ? start.name : 'New category'} footer={<><Button look="solid" className="flex-1" disabled={!c.name.trim()} onClick={async (e) => { if (!hasMistake(e.currentTarget) && (await change('PUT', `/categories/${c.id}`, c))) onClose() }}>Save</Button><Button onClick={onClose}>Cancel</Button></>}>
      <div className="space-y-6">
        <Field label="Name"><Input value={c.name} maxLength={40} onChange={(e) => setC({ ...c, name: e.target.value })} /></Field>
        {isSpendCategory(c.id) && <div className="grid grid-cols-2 gap-3"><Field label="Budget" hint="Leave empty for none"><MoneyInput value={c.budgetCents} onValue={(budgetCents) => setC((x) => ({ ...x, budgetCents }))} /></Field><Field label="Each"><Select value={c.budgetPeriod} onChange={(e) => setC({ ...c, budgetPeriod: e.target.value as Category['budgetPeriod'] })}><option value="week">Pay week</option><option value="month">Month</option></Select></Field></div>}
        {isSpendCategory(c.id) && <div><p className="mb-2 text-sm font-semibold">Colour</p><div className="flex flex-wrap gap-2">{[1, 2, 3, 4, 5, 6, 7, 8, null].map((n) => <button key={n ?? 0} type="button" aria-label={n ? `Colour ${n}` : 'Grey'} aria-pressed={c.color === n} onClick={() => setC({ ...c, color: n })} className={cn('size-10 rounded-control pointer-coarse:size-11', c.color === n && 'ring-2 ring-ink ring-offset-2 ring-offset-page')} style={{ background: colorVar(n) }} />)}</div></div>}
        {exists && !fixed && (sure
          ? <div className="rounded-card border border-line bg-surface p-4"><p className="font-medium">Delete {start.name}? {used > 0 && `${plural(used, 'purchase')} will be sorted again without it.`}</p><div className="mt-3 flex gap-2"><Button size="sm" look="bad" onClick={async () => { if (await change('DELETE', `/categories/${c.id}`)) onClose() }}>Delete it</Button><Button size="sm" onClick={() => setSure(false)}>Keep it</Button></div></div>
          : <Button look="bad" onClick={() => setSure(true)}><Trash2 size={17} />Delete category</Button>)}
      </div>
    </Sheet>
  )
}

function RuleLine({ r, onEdit }: { r: Rule; onEdit: () => void }) {
  const { category, tag, data, saveRule, deleteRule } = useApp()
  const extra = [r.accountId !== null && data.accounts.find((a) => a.id === r.accountId)?.name, r.direction !== 'any' && (r.direction === 'out' ? 'money out' : 'money in'), r.minCents !== null && `${money(r.minCents)} or more`, r.maxCents !== null && `${money(r.maxCents)} or less`].filter(Boolean).join(', ')
  return (
    <li className={cn('flex items-center gap-3 py-3', !r.enabled && 'opacity-60')}>
      <label className="-my-1 -ml-2 grid size-10 shrink-0 place-items-center pointer-coarse:size-11"><input type="checkbox" className="size-5 accent-(--accent)" checked={r.enabled} aria-label={`Rule for ${r.text || extra} is on`} onChange={() => void saveRule({ ...r, enabled: !r.enabled })} /></label>
      <div className="min-w-0 flex-1"><p className="truncate font-medium">{r.text || 'Any place'}{extra && <span className="font-normal text-ink-2">, {extra}</span>}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-sm">{r.category && <span className="inline-flex items-center gap-1.5"><Dot color={category(r.category)?.color} />{category(r.category)?.name}</span>}{r.tags.map((t) => <TagPill key={t}>{tag(t)?.name}</TagPill>)}</p></div>
      <Button look="ghost" size="icon" aria-label={`Edit rule for ${r.text || extra}`} onClick={onEdit}><Pencil size={17} /></Button>
      <Button look="ghost" size="icon" aria-label={`Delete rule for ${r.text || extra}`} onClick={() => void deleteRule(r.id)}><Trash2 size={17} /></Button>
    </li>
  )
}

export function Sorting() {
  const { data, undo, change } = useApp()
  const [cat, setCat] = useState<Category | null>(null)
  const [rule, setRule] = useState<(Omit<Rule, 'id'> & { id?: number }) | null>(null)
  const [tagToDelete, setTagToDelete] = useState<number | null>(null)
  const uses = (id: number) => data.transactions.filter((t) => t.tags.some((x) => x.id === id)).length
  return (
    <>
      <PageTitle>Budgets and rules</PageTitle>
      {data.lastChange && <div className="-mt-2 mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px]"><p className="text-ink-2">Last change: <span className="font-medium text-ink">{data.lastChange.summary}</span></p><Button size="sm" onClick={() => void undo(data.lastChange!.id)}><Undo2 size={16} />Undo it</Button></div>}
      <CheckThese />
      <div className="grid grid-cols-1 gap-9 lg:grid-cols-2">
        <section>
          <div className="mb-3 flex items-center justify-between"><h2 className="text-[17px] font-semibold">Budget categories</h2><Button size="sm" onClick={() => setCat({ id: `c-${Date.now().toString(36)}`, name: '', color: null, budgetCents: null, budgetPeriod: 'week' })}><Plus size={16} />Add</Button></div>
          <Card className="p-2">{data.categories.map((c) => (
            <button key={c.id} type="button" onClick={() => setCat(c)} className="flex min-h-12 w-full items-center gap-3 rounded-control px-3 text-left hover:bg-sunken"><Dot color={c.color} /><span className="flex-1 font-medium">{c.name}</span><span className="text-[15px] text-ink-2">{!isSpendCategory(c.id) ? 'Not spending' : c.budgetCents ? <><b className="font-semibold text-ink">{money(c.budgetCents)}</b> a {c.budgetPeriod === 'week' ? 'pay week' : 'month'}</> : 'No budget'}</span></button>
          ))}</Card>
        </section>
        <div className="space-y-9">
          <section>
            <div className="mb-3 flex items-center justify-between"><h2 className="text-[17px] font-semibold">Rules</h2><Button size="sm" onClick={() => setRule(blankRule())}><Plus size={16} />Add</Button></div>
            <Card className="py-2">{data.rules.length ? <ul className="divide-y divide-line">{data.rules.map((r) => <RuleLine key={r.id} r={r} onEdit={() => setRule(r)} />)}</ul> : <p className="py-4 text-ink-2">No rules yet. Tag a purchase and the app will offer to make one.</p>}</Card>
            {data.rules.length > 1 && <p className="mt-2 text-sm text-ink-2">If two rules set a category, the one higher up wins. Tags from every matching rule are added.</p>}
          </section>
          <section>
            <h2 className="mb-3 text-[17px] font-semibold">Tags</h2>
            <Card>
              {data.tags.length > 0 && <ul className="mb-4 flex flex-wrap gap-2">{data.tags.map((t) => <li key={t.id} className="inline-flex min-h-9 items-center gap-2 rounded-control border border-line bg-surface pl-3 pr-1 pointer-coarse:pr-0 text-[15px] font-medium">{t.name}<span className="text-sm font-normal text-ink-2">{uses(t.id)}</span><button type="button" aria-label={`Delete tag ${t.name}`} className="grid size-8 place-items-center rounded-control text-ink-2 hover:bg-sunken pointer-coarse:size-11" onClick={() => setTagToDelete(t.id)}><Trash2 size={14} /></button></li>)}</ul>}
              {tagToDelete !== null && <div className="mb-4 rounded-control bg-sunken p-3"><p className="font-medium">Delete {data.tags.find((t) => t.id === tagToDelete)?.name}? It comes off {plural(uses(tagToDelete), 'purchase')} and can't be undone.</p><div className="mt-2 flex gap-2"><Button size="sm" look="bad" onClick={async () => { await change('DELETE', `/tags/${tagToDelete}`); setTagToDelete(null) }}>Delete it</Button><Button size="sm" onClick={() => setTagToDelete(null)}>Keep it</Button></div></div>}
              <NewTag onMade={() => {}} />
            </Card>
          </section>
        </div>
      </div>
      {cat && <CategorySheet key={cat.id} start={cat} onClose={() => setCat(null)} />}
      {rule && <RuleSheet key={rule.id ?? 'new'} start={rule} onClose={() => setRule(null)} />}
    </>
  )
}
