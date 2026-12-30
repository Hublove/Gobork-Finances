import { Banknote, CalendarDays, ChartColumn, ChartNoAxesColumnDecreasing, Copy, Gauge, GraduationCap, Hash, List, RefreshCw, SquareSplitHorizontal, Trash2, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import { COLS, GROUPS, MAX_ROWS, RANGES, isSpendCategory, minSize, type GridSize, type Query, type View, type Widget } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { fromKind, KINDS, kindOf, titleOf } from '../widgets.ts'
import { Button, Chips, cn, Field, hasMistake, Input, MoneyInput, Select, Sheet } from './ui.tsx'
import { RANGE_NAMES, ViewBody } from './views.tsx'

const ICONS: Record<View, typeof Hash> = { number: Hash, bars: ChartNoAxesColumnDecreasing, share: SquareSplitHorizontal, time: ChartColumn, calendar: CalendarDays, list: List, budgets: Gauge, renewals: RefreshCw, left: Banknote, loan: GraduationCap, worth: TrendingUp }

export function AddSheet({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (w: Widget) => void }) {
  const { data } = useApp()
  return (
    <Sheet open={open} onClose={onClose} title="Add a component" description="Add as many as you like, even several of the same kind.">
      <div className="grid grid-cols-2 gap-3">
        {KINDS.map((k) => {
          const Icon = ICONS[k.view]
          return (
            <button key={k.view} type="button" onClick={() => onPick(fromKind(k, data.widgets))} className="rounded-card border border-line bg-surface p-4 text-left transition-colors hover:bg-soft">
              <Icon size={24} className="mb-3 text-accent" />
              <span className="block font-semibold">{k.name}</span>
              <span className="mt-0.5 block text-sm text-ink-2">{k.about}</span>
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}

function Stepper({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label}>
      <span className="text-sm text-ink-2">{label}</span>
      <Button size="sm" aria-label={`Less ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}>−</Button>
      <span className="w-4 text-center font-semibold" aria-live="polite">{value}</span>
      <Button size="sm" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(value + 1)}>+</Button>
    </div>
  )
}

export function ConfigSheet({ start, isNew, grid, onClose, onSave, onCopy, onRemove }: { start: Widget; isNew: boolean; grid: GridSize; onCopy: () => void; onRemove: () => void; onClose: () => void; onSave: (w: Widget) => void }) {
  const { data } = useApp()
  const [w, setW] = useState(start)
  const kind = kindOf(w.view)
  const asks = (a: (typeof kind.asks)[number]) => kind.asks.includes(a)
  const q = w.query
  // A name written for the old question would be wrong for the new one, so fall back to the automatic name.
  const ask = (patch: Partial<Query>) => setW((x) => ({ ...x, title: x.title === start.title ? '' : x.title, query: { ...x.query, ...patch } }))
  const cols = COLS[grid]
  const box = w[grid]
  const [minW, minH] = minSize(w.view, grid)
  const hero = w.view === 'left'
  return (
    <Sheet open onClose={onClose} edited={JSON.stringify(w) !== JSON.stringify(start)} title={isNew ? kind.name : 'Customize'} footer={<><Button look="solid" className="flex-1" onClick={(e) => { if (!hasMistake(e.currentTarget)) onSave(w) }}>{isNew ? 'Add to dashboard' : 'Save'}</Button><Button onClick={onClose}>Cancel</Button></>}>
      <div className="space-y-6">
        <div className={cn('flex flex-col rounded-card border border-line p-4', !hero && 'bg-surface')} style={{ height: w.view === 'number' || w.view === 'loan' ? 124 : 230, ...(hero ? { background: 'var(--hero)', color: 'var(--hero-ink)' } : {}) }}>
          {!hero && <p className="mb-2 truncate text-[15px] font-semibold">{titleOf(w, data)}</p>}
          <div className="min-h-0 flex-1"><ViewBody w={w} /></div>
        </div>

        <div><p className="mb-1.5 text-sm font-semibold">Size on {{ wide: 'desktop', medium: 'tablet', narrow: 'phone' }[grid]}</p>
          <div className="flex flex-wrap gap-5">
            <Stepper label="wide" value={box.w} min={minW} max={cols} onChange={(n) => setW({ ...w, [grid]: { ...box, w: n, x: Math.min(box.x, cols - n) } })} />
            <Stepper label="tall" value={box.h} min={minH} max={MAX_ROWS} onChange={(n) => setW({ ...w, [grid]: { ...box, h: n } })} />
          </div>
          <p className="mt-1.5 text-sm text-ink-2">Smallest is {minW} wide, {minH} tall.</p>
        </div>

        {asks('measure') && <Field label="Show"><Select value={q.measure} onChange={(e) => ask({ measure: e.target.value as Query['measure'], categories: [] })}><option value="spent">Money spent</option><option value="count">Number of purchases</option><option value="income">Money in</option><option value="net">Money in minus money out</option></Select></Field>}
        {asks('range') && <div className="space-y-3">
          <Field label="When"><Select value={q.range} onChange={(e) => ask({ range: e.target.value as Query['range'] })}>{RANGES.map((r) => <option key={r} value={r}>{RANGE_NAMES[r]}</option>)}</Select></Field>
          {q.range === 'custom' && <div className="grid grid-cols-2 gap-3"><Field label="From"><Input type="date" value={q.from ?? ''} onChange={(e) => ask({ from: e.target.value || null })} /></Field><Field label="To"><Input type="date" value={q.to ?? ''} onChange={(e) => ask({ to: e.target.value || null })} /></Field></div>}
        </div>}
        {asks('group') && <Field label="Compare by"><Select value={q.groupBy} onChange={(e) => ask({ groupBy: e.target.value as Query['groupBy'] })}>{GROUPS.map((g) => <option key={g} value={g}>{{ category: 'Category', merchant: 'Place', account: 'Account', tag: 'Tag' }[g]}</option>)}</Select></Field>}
        {asks('bucket') && <Field label="One bar for each"><Select value={q.bucket} onChange={(e) => ask({ bucket: e.target.value as Query['bucket'] })}><option value="day">Day</option><option value="week">Pay week</option><option value="month">Month</option></Select></Field>}
        {asks('sort') && <Field label="Order"><Select value={q.sort} onChange={(e) => ask({ sort: e.target.value as Query['sort'] })}><option value="newest">Newest first</option><option value="biggest">Biggest first, without bills</option></Select></Field>}

        {(asks('filters') || asks('accounts')) && <div><p className="mb-1.5 text-sm font-semibold">Accounts <span className="font-normal text-ink-2">{q.accounts.length ? '' : '(all)'}</span></p><Chips options={data.accounts} value={q.accounts} onChange={(accounts) => ask({ accounts })} empty="Your accounts show up here after an import." /></div>}
        {((asks('filters') && q.measure !== 'income') || asks('categories')) && <div><p className="mb-1.5 text-sm font-semibold">Categories <span className="font-normal text-ink-2">{q.categories.length ? '' : '(all)'}</span></p><Chips options={data.categories.filter((c) => isSpendCategory(c.id) || q.measure === 'net')} value={q.categories} onChange={(categories) => ask({ categories })} /></div>}
        {asks('filters') && <>
          <div><p className="mb-1.5 text-sm font-semibold">Tags <span className="font-normal text-ink-2">{q.tags.length ? '' : '(any)'}</span></p><Chips options={data.tags} value={q.tags} onChange={(tags) => ask({ tags })} empty="You haven't made any tags yet." /></div>
          <Field label="Only places containing"><Input value={q.search} maxLength={100} placeholder="tim hortons" onChange={(e) => ask({ search: e.target.value })} /></Field>
          <Field label="Only amounts of at least"><MoneyInput value={q.minCents} onValue={(minCents) => ask({ minCents })} placeholder="0" /></Field>
        </>}
        {!hero && <Field label="Name"><Input value={w.title} maxLength={80} placeholder={titleOf({ ...w, title: '' }, data)} onChange={(e) => setW({ ...w, title: e.target.value })} /></Field>}
        {!isNew && <div className="flex gap-2"><Button onClick={onCopy}><Copy size={17} />Duplicate</Button><Button look="bad" onClick={onRemove}><Trash2 size={17} />Remove</Button></div>}
      </div>
    </Sheet>
  )
}
