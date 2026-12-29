import { useMemo, useState } from 'react'
import { DEFAULT_QUERY, select } from '../../shared/query.ts'
import { TxnList } from '../components/Txns.tsx'
import { Card, Input, PageTitle, Select } from '../components/ui.tsx'
import { money, plural } from '../format.ts'
import { useApp } from '../state.tsx'

export function Purchases() {
  const { data } = useApp()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [tag, setTag] = useState('')
  const [account, setAccount] = useState('')
  const txns = useMemo(() => select(data.transactions, {
    ...DEFAULT_QUERY, measure: 'net', search, categories: category ? [category] : data.categories.map((c) => c.id), tags: tag ? [Number(tag)] : [], accounts: account ? [Number(account)] : [],
  }, { from: '0000-01-01', to: '9999-12-31' }), [data, search, category, tag, account])
  const out = txns.filter((t) => t.category !== 'transfer' && t.category !== 'income').reduce((s, t) => s - t.amountCents, 0)
  return (
    <>
      <PageTitle>Purchases</PageTitle>
      <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        <Input type="search" className="max-md:col-span-2" placeholder="Search places" aria-label="Search places" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Select aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value)}><option value="">Any tag</option>{data.tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
        <Select aria-label="Account" className="max-md:col-span-2" value={account} onChange={(e) => setAccount(e.target.value)}><option value="">All accounts</option>{data.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>
      </div>
      <Card className="p-2">
        <p className="px-3 pt-3 text-[15px]"><span className="font-semibold">{money(out)} spent</span> <span className="text-ink-2">across {plural(txns.length, 'transaction')}. Moves between your accounts aren't counted.</span></p>
        {txns.length ? <TxnList key={`${search}|${category}|${tag}|${account}`} txns={txns} /> : <p className="p-8 text-center text-ink-2">Nothing matches. Try fewer filters.</p>}
      </Card>
    </>
  )
}
