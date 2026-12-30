import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { guessCategory, merchantName } from '../server/categorize.ts'
import { parseBankCsv, parseCents, parseDate } from '../server/parse.ts'
import { sampleFiles, sampleStore } from '../server/sample.ts'
import { Store } from '../server/store.ts'
import { draftAccount, type AccountKind } from '../shared/accounts.ts'
import { fitWidget, starterWidgets } from '../shared/starter.ts'
import { EMPTY_PLAN, type Widget } from '../shared/types.ts'

const amex = 'Date,Date Processed,Description,Amount\n12/24/2026,12/26/2026,TIM HORTONS #22 TORONTO,4.50\n12/24/2026,12/26/2026,TIM HORTONS #22 TORONTO,4.50\n12/26/2026,12/26/2026,PAYMENT RECEIVED - THANK YOU,-200.00'
const cibc = '2026-12-24,"Internet Banking INTERNET BILL PAY 0001 AMEX CARDS",200.00,\n2026-12-24,"Electronic Funds Transfer PAY NORTHWIND",,500.00'
const cat = (s: Store, text: string) => s.transactions().find((t) => t.description.includes(text))?.category

describe('reading files', () => {
  it('reads dates and money', () => {
    expect(parseDate('03/04/2026', 'mdy')).toBe('2026-03-04')
    expect(parseDate('03/04/2026', 'dmy')).toBe('2026-04-03')
    expect(parseDate('24 Dec. 2026', 'mdy')).toBe('2026-12-24')
    expect(parseDate('2026-12-24T21:03:00Z', 'mdy')).toBe('2026-12-24')
    expect(parseDate('2026-02-30', 'mdy')).toBeNull()
    expect(parseCents('$1,234.50')).toBe(123450)
    expect(parseCents('(12.00)')).toBe(-1200)
    expect(parseCents('−3.10')).toBe(-310)
    expect(parseCents('abc')).toBeNull()
  })
  it('reads AMEX, where charges are positive', () => {
    const f = parseBankCsv(amex)
    expect([f.account.bank, f.account.kind]).toEqual(['amex', 'credit'])
    expect(f.rows.map((r) => r.amountCents)).toEqual([-450, -450, 20000])
  })
  it('finds the header under a preamble', () => {
    expect(parseBankCsv(`Transaction Details\nPrepared for,A SAMPLE\n\n${amex}`).rows).toHaveLength(3)
  })
  it('reads CIBC without a header, and keeps only four card digits', () => {
    expect(parseBankCsv(cibc).rows.map((r) => r.amountCents)).toEqual([-20000, 50000])
    const card = parseBankCsv('2026-12-24,"ESSO TORONTO, ON",40.00,,4500********1234')
    expect(card.account.key).toBe('cibc:credit:1234')
    expect(card.rows[0]!.amountCents).toBe(-4000)
  })
  it('reads both Wealthsimple shapes', () => {
    const cheq = parseBankCsv('date,transaction_type,status,payee,amount,currency\n2026-12-24,Spend,completed,Esso,-20.00,CAD\n2026-12-24,Spend,pending,Esso,-9.00,CAD\n2026-12-24,Spend,completed,Shop,-9.00,USD')
    expect([cheq.account.bank, cheq.account.kind, cheq.rows.length, cheq.skipped.length]).toEqual(['wealthsimple', 'debit', 1, 2])
    const card = parseBankCsv('transaction_date,post_date,type,details,amount,currency\n2026-12-24,2026-12-25,Purchase,Esso,20.00,CAD\n2026-12-25,2026-12-25,Payment,From chequing,50.00,CAD')
    expect([card.account.kind, ...card.rows.map((r) => r.amountCents)]).toEqual(['credit', -2000, 5000])
  })
  it('says when dates are ambiguous, and refuses files it cannot read', () => {
    expect(parseBankCsv('Date,Description,Amount\n03/04/2026,X,1.00').warnings).toHaveLength(1)
    expect(() => parseBankCsv('hello,world\n1,2')).toThrow(/columns/)
  })
})

describe('sorting', () => {
  it('names merchants and guesses categories', () => {
    expect(merchantName('TIM HORTONS #2231 TORONTO')).toBe('Tim Hortons')
    expect(merchantName('SQ *KENSINGTON CAFE')).toBe('Kensington Cafe')
    expect(merchantName('UBER *EATS TORONTO')).toBe('Uber Eats')
    expect(merchantName('AMAZON.CA*2X81 TORONTO ON')).toBe('Amazon.ca')
    expect(merchantName('Internet Banking E-TRANSFER 011226774410 SAMPLE LANDLORD')).toBe('Sample Landlord')
    expect(merchantName('ESSO TORONTO, ON')).toBe('Esso')
    expect(merchantName('SPOTIFY P2C81')).toBe('Spotify')
    const g = (description: string, amountCents: number, kind: AccountKind) => guessCategory({ description, amountCents, account: draftAccount('cibc', kind), merchant: merchantName(description) })
    expect(g('UBER *EATS TORONTO', -2000, 'credit')).toBe('eating-out')
    expect(g('UBER *TRIP', -2000, 'credit')).toBe('transport')
    expect(g('AMAZON.CA REFUND', 2000, 'credit')).toBe('shopping')
  })
})

describe('store', () => {
  it('keeps twin purchases, ignores a second import, and never counts a card payment', () => {
    const s = new Store(':memory:')
    s.import({ text: amex, filename: 'a.csv' })
    s.import({ text: cibc, filename: 'c.csv' })
    expect(s.import({ text: amex, filename: 'again.csv' })).toMatchObject({ added: 0, duplicates: 3 })
    expect(s.transactions()).toHaveLength(5)
    expect(cat(s, 'PAYMENT RECEIVED')).toBe('transfer')
    expect(cat(s, 'BILL PAY')).toBe('transfer')
    expect(cat(s, 'NORTHWIND')).toBe('income')
  })
  it('pairs a move between accounts, and unpairs it when an import is removed', () => {
    const s = new Store(':memory:')
    s.import({ text: '2026-12-20,Internet Banking E-TRANSFER 0119 ALEX,75.00,', filename: 'c.csv' })
    expect(cat(s, 'ALEX')).toBe('other')
    s.import({ text: 'date,transaction_type,payee,amount,currency\n2026-12-21,Deposit,Alex,75.00,CAD', filename: 'w.csv' })
    expect(s.transactions().map((t) => t.category)).toEqual(['transfer', 'transfer'])
    s.deleteImport(s.imports()[0]!.id)
    expect(cat(s, 'ALEX')).toBe('other')
    expect(s.accounts()).toHaveLength(1)
  })
  it('remembers a flipped sign', () => {
    const s = new Store(':memory:')
    s.import({ text: amex, filename: 'a.csv', flip: true })
    expect(s.preview({ text: amex, filename: 'a.csv' })).toMatchObject({ flip: true, duplicates: 3 })
  })
  const rule = { id: 0, enabled: true, text: 'tim hortons', accountId: null, direction: 'any' as const, minCents: null, maxCents: null, category: 'fun' }
  const tims = (s: Store) => s.transactions().filter((t) => t.merchant === 'Tim Hortons')
  const withTims = () => { const s = new Store(':memory:'); s.import({ text: amex, filename: 'a.csv' }); return s }
  it('runs a new rule on old and new purchases, and records which rule did it', () => {
    const s = withTims()
    const tag = s.addTag('Coffee')
    expect(s.addTag('coffee').id).toBe(tag.id)
    const { id, ...counts } = s.saveRule({ ...rule, tags: [tag.id] })
    expect(counts).toMatchObject({ updated: 2, toCheck: 0, change: { id: s.lastChange()!.id } })
    s.import({ text: amex.replaceAll('12/24/2026', '12/27/2026'), filename: 'b.csv' })
    expect(tims(s)).toHaveLength(4)
    for (const t of tims(s)) expect(t).toMatchObject({ category: 'fun', categorySource: 'rule', categoryRuleId: id, tags: [{ id: tag.id, source: 'rule', ruleId: id }], locked: false })
  })
  it('clears tags an edited rule no longer asks for, and undoes the edit', () => {
    const s = withTims()
    const [a, b] = [s.addTag('A').id, s.addTag('B').id]
    const { id } = s.saveRule({ ...rule, tags: [a] })
    s.saveRule({ ...rule, id, category: null, tags: [b] })
    expect(tims(s).map((t) => [t.category, t.tags.map((x) => x.id)])).toEqual([['eating-out', [b]], ['eating-out', [b]]])
    s.undo(s.lastChange()!.id)
    expect(tims(s).map((t) => [t.category, t.tags.map((x) => x.id)])).toEqual([['fun', [a]], ['fun', [a]]])
    expect(s.undo(s.lastChange()!.id)).toMatch(/switched off/)
    expect(tims(s).every((t) => t.category === 'eating-out' && !t.tags.length)).toBe(true)
    expect(s.rules()).toMatchObject([{ id, enabled: false }])
  })
  it('brings a deleted rule back on undo', () => {
    const s = withTims()
    const { id } = s.saveRule({ ...rule, tags: [] })
    s.deleteRule(id)
    expect(tims(s)[0]!.category).toBe('eating-out')
    s.undo(s.lastChange()!.id)
    expect(s.rules()[0]!.id).toBe(id)
    expect(tims(s)[0]!.category).toBe('fun')
  })
  it('never changes an edit made by hand, and puts it in the pile', () => {
    const s = withTims()
    const [mine, theirs] = [s.addTag('Mine').id, s.addTag('Theirs').id]
    const [t, other] = tims(s)
    s.setTag(t!.id, mine, true)
    expect(s.saveRule({ ...rule, tags: [theirs] })).toMatchObject({ updated: 1, toCheck: 1 })
    expect(tims(s).find((x) => x.id === t!.id)).toMatchObject({ category: 'eating-out', tags: [{ id: mine }] })
    expect(tims(s).find((x) => x.id === other!.id)).toMatchObject({ category: 'fun', tags: [{ id: theirs }] })
    expect(s.suggestions()).toMatchObject([{ txnId: t!.id, category: { id: 'fun' }, add: [{ id: theirs }], drop: [] }])
  })
  it('answers the pile three ways, and undoes each', () => {
    const s = withTims()
    const [mine, theirs] = [s.addTag('Mine').id, s.addTag('Theirs').id]
    const ids = tims(s).map((t) => t.id)
    ids.forEach((id) => s.setTag(id, mine, true))
    s.saveRule({ ...rule, tags: [theirs] })
    const look = () => tims(s).map((t) => [t.category, t.tags.map((x) => x.id)])
    const outcomes = { mine: ['eating-out', [mine]], both: ['eating-out', [mine, theirs]], new: ['fun', [theirs]] } as const
    for (const d of ['mine', 'both', 'new'] as const) {
      expect(s.review(ids, d)).toBe(2)
      expect(look()).toEqual([outcomes[d], outcomes[d]])
      expect(s.suggestions()).toEqual([])
      s.undo(s.lastChange()!.id)
      expect(look()).toEqual([outcomes.mine, outcomes.mine])
      expect(s.suggestions()).toHaveLength(2)
    }
  })
  it('does not undo over a later edit', () => {
    const s = withTims()
    const [t] = tims(s)
    s.setCategory(t!.id, 'health')
    s.saveRule({ ...rule, tags: [] })
    s.review([t!.id], 'new')
    const reviewed = s.lastChange()!.id
    s.setCategory(t!.id, 'shopping')
    // Only the newest change can be undone, so an old Undo button can't wipe out what came after.
    try { s.undo(reviewed) } catch { /* refused */ }
    expect(tims(s).find((x) => x.id === t!.id)!.category).toBe('shopping')
  })
  it('undoes edits made by hand, one at a time', () => {
    const s = withTims()
    const [t, other] = tims(s)
    const now = () => tims(s).find((x) => x.id === t!.id)!
    s.setCategory(t!.id, 'health')
    s.setTag(t!.id, s.addTag('Mine').id, true)
    expect(now()).toMatchObject({ category: 'health', locked: true, tags: [{ source: 'hand' }] })
    s.undo(s.lastChange()!.id)
    expect(now()).toMatchObject({ category: 'health', tags: [] })
    s.undo(s.lastChange()!.id)
    expect(now()).toMatchObject({ category: 'eating-out', locked: false })
    s.setCategory([t!.id, other!.id], 'fun')
    expect(tims(s).every((x) => x.category === 'fun' && x.locked)).toBe(true)
    s.undo(s.lastChange()!.id)
    expect(tims(s).every((x) => x.category === 'eating-out' && !x.locked)).toBe(true)
  })
  it('sorts several purchases in one request, and brings a dismissed alert back', async () => {
    const s = withTims()
    const app = createApp(s)
    const post = (path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-finances': 'real' }, body: JSON.stringify(body) })
    const ids = tims(s).map((t) => t.id)
    const res = await post('/api/sort', { ids, category: 'health' })
    expect(await res.json()).toMatchObject({ change: { id: s.lastChange()!.id } })
    expect(tims(s).every((t) => t.category === 'health')).toBe(true)
    expect((await post('/api/sort', { ids, category: 'nope' })).status).toBeGreaterThanOrEqual(400)
    await post('/api/alerts/dismiss', { id: 'x' })
    expect(s.dismissedAlerts()).toEqual(['x'])
    await post('/api/alerts/restore', { id: 'x' })
    expect(s.dismissedAlerts()).toEqual([])
  })
  it('does not nag about a rule tag someone just took off, but does ask when a different rule turns up', () => {
    const s = withTims()
    const [a, b] = [s.addTag('A').id, s.addTag('B').id]
    s.saveRule({ ...rule, category: null, tags: [a] })
    const t = tims(s)[0]!
    s.setTag(t.id, a, false)
    s.import({ text: cibc, filename: 'c.csv' })
    expect(tims(s).find((x) => x.id === t.id)!.tags).toEqual([])
    expect(s.suggestions()).toEqual([])
    s.saveRule({ ...rule, category: null, tags: [b] })
    expect(s.suggestions()).toMatchObject([{ txnId: t.id, add: [{ id: b }] }])
    s.unlock(t.id)
    expect(s.suggestions()).toEqual([])
    expect(tims(s).find((x) => x.id === t.id)!.tags.map((x) => x.id)).toEqual([a, b])
  })
  it('moves transactions to Not sorted when their category is deleted, and protects the fixed ones', () => {
    const s = new Store(':memory:')
    s.import({ text: amex, filename: 'a.csv' })
    expect(s.deleteCategory('eating-out')).toBe(true)
    expect(cat(s, 'TIM HORTONS')).toBe('other')
    expect(s.deleteCategory('transfer')).toBe(false)
  })
  it('knows a CIBC card by its number, even after its type was corrected', () => {
    const s = new Store(':memory:')
    const row = (day: string) => `2026-12-${day},ESSO,40.00,,4500********1234`
    expect(s.preview({ text: row('01'), filename: 'c.csv' })).toMatchObject({ kind: 'credit', accountName: 'CIBC credit 1234' })
    s.import({ text: row('01'), filename: 'c.csv', kind: 'debit' })
    expect(s.preview({ text: row('02'), filename: 'c.csv' })).toMatchObject({ kind: 'debit', accountId: s.accounts()[0]!.id })
  })
  it('reads a file the way the account someone picked works', () => {
    const s = new Store(':memory:')
    s.import({ text: 'date,transaction_type,payee,amount,currency\n2026-12-01,Transfer,Me,5.00,CAD', filename: 'w.csv', bank: 'cibc', kind: 'debit' })
    // On its own this looks like AMEX, where a positive amount is a purchase.
    const text = 'Date,Description,Amount\n12/20/2026,Pay,900.00'
    expect(s.preview({ text, filename: 'x.csv' })).toMatchObject({ kind: 'credit', outCents: 90000 })
    expect(s.preview({ text, filename: 'x.csv', accountId: s.accounts()[0]!.id })).toMatchObject({ kind: 'debit', inCents: 90000 })
  })
  it('carries accounts, typed balances and date orders over from the older version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'finances-'))
    try {
      const path = join(dir, 'f.db')
      const old = new Store(path)
      old.import({ text: cibc, filename: 'c.csv' })
      old.import({ text: amex, filename: 'a.csv' })
      old.savePlan({ ...EMPTY_PLAN, worth: { ...EMPTY_PLAN.worth, balances: [{ key: 'cibc:chequing', cents: 5000, asOf: '2026-12-24' }] } })
      old.db.exec(`UPDATE accounts SET kind = 'chequing', key = 'cibc:chequing', name = 'CIBC chequing' WHERE bank = 'cibc';
        INSERT INTO settings VALUES ('dateOrders', '{"cibc:chequing":"dmy","amex:credit":"mdy"}') ON CONFLICT (key) DO UPDATE SET value = excluded.value; PRAGMA user_version = 1`)
      const before = old.transactions()
      old.db.close()
      const s = new Store(path)
      expect(s.accounts().map((a) => [a.key, a.kind, a.name])).toEqual([['cibc:debit', 'debit', 'CIBC chequing'], ['amex:credit', 'credit', 'AMEX']])
      expect(s.plan().worth.balances[0]!.key).toBe('cibc:debit')
      expect(s.accounts().map((a) => s.knownDateOrder(a.id))).toEqual(['dmy', 'mdy'])
      expect(s.transactions()).toEqual(before)
      expect(s.import({ text: cibc, filename: 'c.csv' })).toMatchObject({ added: 0, duplicates: 2 })
      s.db.close()
    } finally { rmSync(dir, { recursive: true }) }
  })
  it('makes a full sample', () => {
    const s = sampleStore('2026-12-29')
    expect(s.accounts().map((a) => [a.bank, a.kind])).toEqual([['amex', 'credit'], ['cibc', 'debit'], ['cibc', 'credit'], ['wealthsimple', 'debit']])
    for (const f of sampleFiles('2026-12-29')) expect(s.preview(f)).toMatchObject({ newRows: 0, skipped: [] })
    expect(s.transactions().filter((t) => t.amountCents === 20000 || t.amountCents === -20000).every((t) => t.category === 'transfer')).toBe(true)
  })
})

describe('api', () => {
  const app = createApp(new Store(':memory:'))
  const call = (path: string, method = 'GET', body?: unknown, mode = 'real') =>
    app.request(path, { method, headers: { 'x-finances': mode, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  it('refuses requests that did not come from the app', async () => {
    expect((await app.request('/api/snapshot')).status).toBe(403)
  })
  it('keeps sample data apart from real data', async () => {
    const sample = await (await call('/api/snapshot', 'GET', undefined, 'sample')).json() as any
    const real = await (await call('/api/snapshot')).json() as any
    expect(sample.transactions.length).toBeGreaterThan(100)
    expect(real.transactions).toHaveLength(0)
  })
  it('saves a layout, fits it to the grid, and rejects nonsense', async () => {
    const w = starterWidgets()[0]!
    expect((await call('/api/widgets', 'PUT', [{ ...w, wide: { x: 7, y: 0, w: 5, h: 5 } }, { ...w, id: 'copy' }])).status).toBe(200)
    const saved = await (await call('/api/snapshot')).json() as any
    expect(saved.widgets).toHaveLength(2)
    expect(saved.widgets[0].wide).toEqual({ x: 3, y: 0, w: 5, h: 5 })
    expect(saved.widgets[0].medium).toEqual(w.medium)
    expect((await call('/api/widgets', 'PUT', [w, w])).status).toBe(400)
    expect((await call('/api/widgets', 'PUT', [{ ...w, view: 'nope' }])).status).toBe(400)
  })
  it('grows a layout saved with components that are too small, and leaves the rest alone', async () => {
    const store = new Store(':memory:')
    const [left, budgets] = starterWidgets() as [Widget, Widget]
    const tiny = { x: 7, y: 0, w: 1, h: 1 }
    // Written straight to the database, the way a layout from before smallest sizes would be.
    store.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('widgets', ?)").run(JSON.stringify([left, { ...budgets, wide: tiny, narrow: { ...tiny, x: 1 } }]))
    const saved = store.widgets()
    expect(saved[0]).toEqual(left)
    expect(saved[1]!.wide).toEqual({ x: 6, y: 0, w: 2, h: 2 })
    expect(saved[1]!.narrow).toEqual({ x: 0, y: 0, w: 2, h: 1 })
    expect(saved[1]!.medium).toEqual(budgets.medium)
  })
  it('never starts a component below its smallest size', () => {
    for (const w of starterWidgets()) expect(fitWidget(w)).toEqual(w)
  })
  it('saves budgets and rules, and refuses a rule that would match everything', async () => {
    expect((await call('/api/categories/pets', 'PUT', { name: 'Pets', color: 3, budgetCents: 4000, budgetPeriod: 'month' })).status).toBe(200)
    const tag = await (await call('/api/tags', 'POST', { name: 'Vet' })).json() as any
    const r = { text: 'vet', accountId: null, direction: 'any', minCents: null, maxCents: null, category: 'pets', tags: [tag.id] }
    expect((await call('/api/rules', 'POST', r)).status).toBe(200)
    expect((await call('/api/rules', 'POST', { ...r, text: ' ' })).status).toBe(400)
    expect((await call('/api/rules', 'POST', { ...r, category: 'gone' })).status).toBe(400)
  })
  it('explains a bad file', async () => {
    const r = await call('/api/import/preview', 'POST', { text: 'a,b', filename: 'x.csv' })
    expect(r.status).toBe(400)
    expect(((await r.json()) as any).error).toMatch(/columns/)
  })
})
