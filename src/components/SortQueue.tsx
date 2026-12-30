import { useState } from 'react'
import { fmtDate } from '../../shared/dates.ts'
import { matches } from '../../shared/rules.ts'
import type { Change, Txn } from '../../shared/types.ts'
import { money, plural } from '../format.ts'
import { useApp } from '../state.tsx'
import { blankRule } from './Txns.tsx'
import { Button, Chips, Sheet } from './ui.tsx'

export interface Place { merchant: string; txns: Txn[] }
/** Unsorted purchases by place, the most frequent first. */
export function unsorted(txns: Txn[]): Place[] {
  const places = new Map<string, Txn[]>()
  for (const t of txns) if (t.category === 'other' && t.amountCents < 0) places.set(t.merchant, [...(places.get(t.merchant) ?? []), t])
  return [...places].map(([merchant, list]) => ({ merchant, txns: list })).sort((a, b) => b.txns.length - a.txns.length || a.merchant.localeCompare(b.merchant))
}

/** One place at a time: pick a category and the next one comes up. */
export function SortQueue({ onClose }: { onClose: () => void }) {
  const { data, change, offerUndo, saveRule } = useApp()
  const [skipped, setSkipped] = useState<string[]>([])
  const [always, setAlways] = useState(true)
  const [busy, setBusy] = useState(false)
  const left = unsorted(data.transactions).filter((p) => !skipped.includes(p.merchant))
  const place = left[0]
  if (!place) return <Sheet open onClose={onClose} title="All sorted" footer={<Button look="solid" className="flex-1" onClick={onClose}>Done</Button>}><p className="text-ink-2">{skipped.length ? `You skipped ${plural(skipped.length, 'place')}. They stay under Not sorted yet.` : 'Every purchase has a category.'}</p></Sheet>
  const rule = { ...blankRule(), text: place.merchant.replaceAll(',', ' ').trim(), direction: 'out' as const }
  const ids = place.txns.map((t) => t.id)
  const others = data.transactions.filter((t) => !t.locked && !ids.includes(t.id) && matches(rule, t)).length
  const pick = async (category: string) => {
    setBusy(true)
    if (always) await saveRule({ ...rule, category })
    else offerUndo((await change<{ change: Change }>('POST', '/sort', { ids, category }))?.change)
    setBusy(false)
  }
  return (
    <Sheet open onClose={onClose} title={place.merchant} description={`${plural(place.txns.length, 'purchase')}, ${money(place.txns.reduce((s, t) => s - t.amountCents, 0))}. Last on ${fmtDate(place.txns[0]!.date)}.`}
      footer={<><Button className="flex-1" disabled={busy} onClick={() => setSkipped([...skipped, place.merchant])}>Skip</Button><Button onClick={onClose}>Stop here</Button></>}>
      <fieldset disabled={busy} className="space-y-5">
        <p className="text-[15px] font-medium text-ink-2" role="status">{left.length === 1 ? 'Last one' : `${left.length} places to go`}</p>
        <Chips key={place.merchant} single label="What is it?" options={data.categories.filter((c) => c.id !== 'other' && c.id !== 'income')} value={[] as string[]} onChange={([id]) => { if (id) void pick(id) }} />
        <label className="flex min-h-11 items-center gap-3"><input type="checkbox" className="size-5 shrink-0 accent-(--accent)" checked={always} onChange={(e) => setAlways(e.target.checked)} /><span><span className="font-medium">Do this for new ones too</span>{always && others > 0 && <span className="block text-sm text-ink-2">Also changes {plural(others, 'other purchase')} with this name in it.</span>}</span></label>
      </fieldset>
    </Sheet>
  )
}
