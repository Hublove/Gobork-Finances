import { addDays, localToday, weekday } from '../shared/dates.ts'
import { Store } from './store.ts'

// Invented people, shops and amounts. The four files go through the real importer.
function random(seed: number) {
  return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
}

export function sampleFiles(today: string) {
  const rnd = random(20261)
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!
  const amex = ['Date,Date Processed,Description,Card Member,Amount']
  const chequing: string[] = []
  const card: string[] = []
  let owing = ''
  const ws = ['date,transaction_type,transaction_subtype,status,payee,amount,currency,notes']
  const shops: [string, number, number, number][] = [
    ['TIM HORTONS #2231 TORONTO', 3, 11, 0.5], ['UBER *EATS TORONTO', 19, 46, 0.24], ['LOBLAWS 1029 TORONTO', 28, 92, 0.2],
    ['NO FRILLS 3340 TORONTO', 18, 60, 0.14], ['PRESTO AUTOLOAD TORONTO', 10, 20, 0.16], ['AMAZON.CA*2X81 TORONTO', 14, 88, 0.12],
    ['SHOPPERS DRUG MART 0918', 8, 35, 0.09], ['CINEPLEX 7402 TORONTO', 16, 34, 0.06], ['SUSHI KAZE TORONTO', 18, 48, 0.1], ['MAPLE LANE GOODS', 9, 55, 0.07],
  ]
  const from = addDays(today, -112)
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const [y, m, day] = d.split('-')
    const us = `${m}/${day}/${y}`
    for (const [name, lo, hi, chance] of shops) {
      if (rnd() < chance) amex.push(`${us},${us},${name},A SAMPLE,${(lo + rnd() * (hi - lo)).toFixed(2)}`)
    }
    if (day === '08') amex.push(`${us},${us},SPOTIFY P2C81,A SAMPLE,12.69`, `${us},${us},NETFLIX.COM,A SAMPLE,${d > addDays(today, -31) ? '23.99' : '20.99'}`)
    if (day === '03' && d > addDays(today, -62)) amex.push(`${us},${us},PIXELPAD MEMBERSHIP,A SAMPLE,14.99`)
    if (weekday(d) === 4) chequing.unshift(`${d},Electronic Funds Transfer PAY NORTHWIND STUDIO,,900.00`)
    if (day === '01') chequing.unshift(`${d},Internet Banking E-TRANSFER 011${m}${day}4410 SAMPLE LANDLORD,650.00,`)
    if (day === '15') chequing.unshift(`${d},Preauthorized Debit NSLSC STUDENT LOAN,140.00,`)
    if (day === '20') {
      chequing.unshift(`${d},Internet Banking INTERNET BILL PAY 0000${m}${day} AMEX CARDS,820.00,`)
      amex.push(`${us},${us},PAYMENT RECEIVED - THANK YOU,A SAMPLE,-820.00`)
    }
    if (day === '05') {
      chequing.unshift(`${d},Internet Banking E-TRANSFER 0119${m}${day}77 ALEX SAMPLE,200.00,`)
      ws.push(`${d},Deposit,Interac e-Transfer,completed,Alex Sample,200.00,CAD,`)
    }
    if (rnd() < 0.13) ws.push(`${d},Spend,Prepaid,completed,${pick(['Esso', 'Dollarama', 'Kensington Coffee Bar', 'Value Village'])},-${(6 + rnd() * 32).toFixed(2)},CAD,`)
    if (day === '11') {
      owing = (30 + ((Number(m) * 7) % 25) + 0.4).toFixed(2)
      card.unshift(`${d},"PETRO-CANADA 4471 TORONTO, ON",${owing},,4500********1234`)
    }
    if (day === '24' && owing) {
      chequing.unshift(`${d},Internet Banking INTERNET BILL PAY 0000${m}${day} CIBC VISA,${owing},`)
      card.unshift(`${d},PAYMENT THANK YOU,,${owing},4500********1234`)
    }
    if (day === '28') ws.push(`${d},Interest,,completed,Wealthsimple Interest,1.84,CAD,`)
  }
  return [
    { filename: 'amex-sample.csv', text: amex.join('\n') },
    { filename: 'cibc-sample.csv', text: chequing.join('\n') },
    { filename: 'cibc-card-sample.csv', text: card.join('\n') },
    { filename: 'chequing-activities-sample.csv', text: ws.join('\n') },
  ]
}

const SAMPLE_BALANCES: Record<string, number> = { 'amex:credit': -64_210, 'cibc:debit': 412_655, 'wealthsimple:debit': 98_340 }

export function sampleStore(today = localToday()): Store {
  const store = new Store(':memory:')
  const budget = (id: string, budgetCents: number, budgetPeriod: 'week' | 'month') => store.saveCategory({ ...store.categories().find((c) => c.id === id)!, budgetCents, budgetPeriod })
  budget('eating-out', 9_000, 'week')
  budget('groceries', 12_000, 'week')
  budget('shopping', 20_000, 'month')
  budget('fun', 10_000, 'month')
  const rule = { id: 0, enabled: true, accountId: null, direction: 'out' as const, minCents: null, maxCents: null, category: null }
  store.saveRule({ ...rule, text: 'spotify, netflix', tags: [store.addTag('Subscription').id] })
  store.saveRule({ ...rule, text: 'uber *eats', tags: [store.addTag('Delivery').id] })
  store.saveRule({ ...rule, text: 'tim hortons, coffee', tags: [store.addTag('Coffee run').id] })
  store.saveRule({ ...rule, text: 'maple lane goods', category: 'shopping', tags: [store.addTag('Gift').id] })
  for (const f of sampleFiles(today)) store.import(f)
  // A few edits by hand that a later rule disagrees with, so "Check these" has something in it.
  const treat = store.addTag('Treat')
  for (const t of store.transactions().filter((x) => x.merchant.startsWith('Cineplex')).slice(0, 3)) store.setTag(t.id, treat.id, true)
  const work = store.transactions().filter((x) => x.merchant.startsWith('Sushi')).slice(0, 2)
  for (const t of work) store.setCategory(t.id, 'fun')
  store.saveRule({ ...rule, text: 'cineplex', tags: [store.addTag('Date night').id] })
  store.saveRule({ ...rule, text: 'sushi', category: 'eating-out', tags: [] })
  store.markRenewal({ key: 'spotify', status: 'keep', cadence: null, at: today })
  store.db.exec('DELETE FROM changes')
  store.savePlan({
    weeklyPayCents: 90_000, payday: 4, weeklySavingsCents: 10_000,
    bills: [{ id: 'rent', name: 'Rent', amountCents: 65_000, cadence: 'monthly', match: 'SAMPLE LANDLORD' }],
    loan: { balanceCents: 1_492_000, asOf: addDays(today, -100), match: '', ratePct: 5.2, monthlyPaymentCents: 14_000 },
    worth: {
      balances: store.accounts().map((a) => ({ key: a.key, asOf: today, cents: SAMPLE_BALANCES[a.key] ?? store.transactions().filter((t) => t.accountId === a.id).reduce((s, t) => s + t.amountCents, 0) })),
      items: [{ id: 'invest', name: 'Investments', kind: 'own', fresh: false, entries: [{ date: addDays(today, -110), cents: 310_000 }, { date: addDays(today, -74), cents: 342_500 }, { date: addDays(today, -38), cents: 336_000 }, { date: addDays(today, -9), cents: 381_000 }] }],
    },
  })
  return store
}
