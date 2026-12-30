import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { Inbox } from '../server/inbox.ts'
import { Store } from '../server/store.ts'
import { filesDue, loanNow } from '../shared/query.ts'
import type { AccountData } from '../shared/accounts.ts'
import { EMPTY_PLAN, type Txn } from '../shared/types.ts'

const file = (...rows: string[]) => ['Date,Description,Amount', ...rows].join('\n')
const first = file('11/24/2026,TIM HORTONS,4.50', '11/26/2026,ESSO,40.00')

describe('bank file folder', () => {
  let dir: string, s: Store, inbox: Inbox, now: number
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'inbox-')); s = new Store(':memory:'); inbox = new Inbox(s, dir); now = 1_000_000 })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const save = (name: string, text: string) => writeFileSync(join(dir, name), text)
  const settle = () => { inbox.scan(now); now += 15_000; inbox.scan(now) }

  it('asks about the first file, then imports the next by itself, once', () => {
    save('nov.csv', first)
    settle()
    expect(s.transactions()).toHaveLength(0)
    const [w] = inbox.state().waiting
    expect(w).toMatchObject({ filename: 'nov.csv', canReview: true })
    s.import(inbox.read(w!.id)!)
    expect(inbox.settle(w!.id, 2)).toBe(true)
    save('dec.csv', file('11/26/2026,ESSO,40.00', '12/18/2026,ESSO,30.00'))
    settle()
    expect(inbox.state()).toMatchObject({ waiting: [], last: { filename: 'dec.csv', added: 1 } })
    expect(s.transactions()).toHaveLength(3)
    expect(inbox.state().news).toEqual({ files: 1, added: 1, touched: 0 })
    // Renamed, restarted, or removed on purpose: the same contents never come back.
    s.deleteImport(s.imports()[0]!.id)
    save('copy.csv', file('11/26/2026,ESSO,40.00', '12/18/2026,ESSO,30.00'))
    inbox = new Inbox(s, dir)
    settle()
    expect(s.transactions()).toHaveLength(2)
  })
  it('takes back what it added by itself, when asked', () => {
    save('nov.csv', first)
    settle()
    const w = inbox.state().waiting[0]!
    s.import(inbox.read(w.id)!)
    inbox.settle(w.id, 2)
    expect(inbox.state().news.files).toBe(0)
    save('dec.csv', file('12/18/2026,ESSO,30.00'))
    settle()
    s.inboxSeenNews(true)
    expect(s.transactions()).toHaveLength(2)
    expect(inbox.state().news.files).toBe(0)
  })
  it('leaves a file alone while it is still being copied', () => {
    s.import({ text: first, filename: 'a.csv' })
    save('b.csv', file('12/18/2026,ESSO,3'))
    inbox.scan(now)
    save('b.csv', file('12/18/2026,ESSO,30.00', '12/19/2026,ESSO,31.00'))
    inbox.scan(now + 15_000)
    expect(s.transactions()).toHaveLength(2)
    inbox.scan(now + 30_000)
    expect(s.transactions()).toHaveLength(4)
  })
  it('reads ambiguous dates the way earlier files from the account were read', () => {
    save('b.csv', file('12/01/2026,ESSO,30.00'))
    settle()
    expect(inbox.state().waiting).toHaveLength(1)
    s.import({ text: first, filename: 'a.csv' })
    inbox.scan(now)
    expect(inbox.state().waiting).toEqual([])
    expect(s.transactions()[0]!.date).toBe('2026-12-01')
  })
  it('holds files that could belong to a different account', () => {
    s.import({ text: first, filename: 'a.csv' })
    save('other.csv', file('11/25/2026,ZARA,80.00', '11/30/2026,ZARA,10.00'))
    settle()
    expect(inbox.state().waiting[0]!.reason).toMatch(/same account/)
    s.import({ text: file('11/25/2026,ZARA,80.00'), filename: 'other.csv', accountId: 0 })
    save('later.csv', file('12/25/2026,ZARA,8.00'))
    settle()
    expect(inbox.state().waiting.find((w) => w.filename === 'later.csv')!.reason).toMatch(/more than one/)
  })
  it('sorts out two accounts at the same bank, and asks when a file fits both', () => {
    const debit = (day: string) => `2026-12-${day},Interac PURCHASE ESSO,20.00,`
    const card = (day: string, number: string) => `2026-12-${day},"ZARA TORONTO, ON",40.00,,${number}`
    s.import({ text: debit('01'), filename: 'cibc.csv' })
    s.import({ text: card('01', '4500********1234'), filename: 'cibc.csv' })
    save('a.csv', debit('10'))
    save('b.csv', card('11', '4500********1234'))
    settle()
    expect(inbox.state().waiting).toEqual([])
    const [d, c] = s.accounts()
    expect(s.transactions().map((t) => [t.date, t.accountId])).toEqual([['2026-12-11', c!.id], ['2026-12-10', d!.id], ['2026-12-01', c!.id], ['2026-12-01', d!.id]])
    // A card whose file has no number reads just like the debit account's file.
    s.import({ text: '2026-12-02,"ZARA TORONTO, ON",41.00,', filename: 'cibc.csv', kind: 'credit' })
    save('c.csv', '2026-12-20,SHOP,9.00,')
    settle()
    expect(inbox.state().waiting).toMatchObject([{ filename: 'c.csv', reason: expect.stringMatching(/more than one/) }])
  })
  it('explains files it cannot use, ignores everything else, and survives a missing folder', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    save('bad.csv', 'hello,world\n1,2')
    save('.hidden.csv', first)
    save('notes.txt', first)
    settle()
    expect(inbox.state().waiting).toMatchObject([{ filename: 'bad.csv', reason: expect.stringMatching(/columns/) }])
    expect(inbox.settle(inbox.state().waiting[0]!.id, null)).toBe(true)
    inbox.scan(now)
    expect(inbox.state().waiting).toEqual([])
    rmSync(dir, { recursive: true })
    inbox.scan(now)
    expect(inbox.state().problem).toMatch(/folder/)
  })
  it('serves only waiting files, and never to sample mode', async () => {
    save('nov.csv', first)
    settle()
    const app = createApp(s, inbox)
    const get = (path: string, mode = 'real') => app.request(path, { headers: { 'x-finances': mode } })
    const { inbox: state } = await (await get('/api/snapshot')).json() as any
    expect(await (await get(`/api/inbox/${state.waiting[0].id}`)).json()).toEqual({ filename: 'nov.csv', text: first })
    expect((await get('/api/inbox/..%2Fsecret')).status).toBe(404)
    expect((await (await get('/api/snapshot', 'sample')).json() as any).inbox).toBeNull()
  })
})

describe('loan and reminder', () => {
  const pay = (date: string, amountCents: number, description = 'NSLSC', category = 'loan') => ({ date, amountCents, description, merchant: description, category }) as Txn
  const loan = { ...EMPTY_PLAN.loan, balanceCents: 1_000_000, asOf: '2026-10-01', ratePct: 0 }
  it('takes payments since the balance date off the loan', () => {
    const txns = [pay('2026-10-01', -14_000), pay('2026-11-01', -14_000), pay('2026-12-01', -14_000), pay('2026-12-02', 14_000), pay('2026-12-03', -500, 'Lunch', 'fun')]
    expect(loanNow(txns, loan, '2026-12-29')).toEqual({ cents: 986_000, paidCents: 14_000, payments: 2 })
    expect(loanNow([...txns, pay('2026-12-05', -40_000, 'CAR LOAN')], { ...loan, match: 'nslsc' }, '2026-12-29')!.cents).toBe(986_000)
    expect(loanNow(txns, { ...loan, asOf: null }, '2026-12-29')!.cents).toBe(1_000_000)
    expect(loanNow(txns, { ...loan, balanceCents: null }, '2026-12-29')).toBeNull()
  })
  it('charges interest before principal', () => {
    // 73 days at 5% on $10,000 is $100.
    expect(loanNow([pay('2026-12-13', -30_000)], { ...loan, ratePct: 5 }, '2026-12-13')!.cents).toBe(980_000)
  })
  it('asks for files from payday until each account has one', () => {
    const a = (name: string, lastImportAt: string | null) => ({ name, lastImportAt }) as AccountData
    const names = (today: string) => filesDue([a('old', '2026-12-20T17:00:00Z'), a('new', '2026-12-24T17:00:00Z')], 4, today).accounts.map((x) => x.name)
    expect(names('2026-12-23')).toEqual([])
    expect(names('2026-12-24')).toEqual(['old'])
    expect(names('2026-12-31')).toEqual(['old', 'new'])
  })
})
