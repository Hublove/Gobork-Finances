import { useMemo, useState } from 'react'
import { SortQueue, unsorted } from '../components/SortQueue.tsx'
import { DEFAULT_QUERY, select } from '../../shared/query.ts'
import { TxnList } from '../components/Txns.tsx'
import { Button, Card, Input, PageTitle, Select } from '../components/ui.tsx'
import { money, plural } from '../format.ts'
import { useApp } from '../state.tsx'

const EMPTY = { search: '', category: '', tag: '', account: '' }

export function Purchases() {
  const { data, mode } = useApp()
  const [sorting, setSorting] = useState(false)
  // Kept for as long as the tab is open, so checking another page doesn't lose your place.
  const key = `filters-${mode}`
  const [f, setF] = useState<typeof EMPTY>(() => { try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(key) ?? '{}') } } catch { return EMPTY } })
  const set = (patch: Partial<typeof EMPTY>) => { const next = { ...f, ...patch }; setF(next); sessionStorage.setItem(key, JSON.stringify(next)) }
  const { search } = f
  // One of these may have been deleted since it was picked.
  const category = data.categories.some((c) => c.id === f.category) ? f.category : ''
  const tag = data.tags.some((t) => String(t.id) === f.tag) ? f.tag : ''
  const account = data.accounts.some((a) => String(a.id) === f.account) ? f.account : ''
  const filtered = !!(search || category || tag || account)
  const places = unsorted(data.transactions)
  const waiting = places.reduce((n, p) => n + p.txns.length, 0)
  const txns = useMemo(() => select(data.transactions, {
    ...DEFAULT_QUERY, measure: 'net', search, categories: category ? [category] : data.categories.map((c) => c.id), tags: tag ? [Number(tag)] : [], accounts: account ? [Number(account)] : [],
  }, { from: '0000-01-01', to: '9999-12-31' }), [data, search, category, tag, account])
  const out = txns.filter((t) => t.category !== 'transfer' && t.category !== 'income').reduce((s, t) => s - t.amountCents, 0)
  if (!data.transactions.length) {
    return <><PageTitle>Purchases</PageTitle><Card className="py-10 text-center"><h2 className="text-base font-semibold">No purchases yet</h2><p className="mt-1 text-ink-2">They show up here once you add a bank file.</p><Button look="solid" className="mt-5" onClick={() => { location.hash = 'import' }}>Import a file</Button></Card></>
  }
  return (
    <>
      <PageTitle aside={waiting > 0 && <Button look="soft" onClick={() => setSorting(true)}>Sort {plural(waiting, 'purchase')}</Button>}>Purchases</PageTitle>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Input type="search" className="max-md:col-span-2" placeholder="Search places" aria-label="Search places" value={search} onChange={(e) => set({ search: e.target.value })} />
        <Select aria-label="Category" value={category} onChange={(e) => set({ category: e.target.value })}><option value="">All categories</option>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select aria-label="Tag" value={tag} onChange={(e) => set({ tag: e.target.value })}><option value="">Any tag</option>{data.tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
        <Select aria-label="Account" className="max-md:col-span-2" value={account} onChange={(e) => set({ account: e.target.value })}><option value="">All accounts</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
      </div>
      <Card className="p-2">
        <p className="px-3 pt-3 text-[15px]"><span className="font-semibold">{money(out)} spent</span> <span className="text-ink-2">across {plural(txns.length, 'transaction')}. Moves between your accounts aren't counted.</span>{filtered && <Button size="sm" look="ghost" className="ml-1 text-accent" onClick={() => set(EMPTY)}>Clear filters</Button>}</p>
        {txns.length ? <TxnList key={`${search}|${category}|${tag}|${account}`} txns={txns} /> : <p className="p-8 text-center text-ink-2">Nothing matches these filters.</p>}
      </Card>
      {sorting && <SortQueue onClose={() => setSorting(false)} />}
    </>
  )
}
