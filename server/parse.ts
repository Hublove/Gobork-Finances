import Papa from 'papaparse'
import { isDate } from '../shared/dates.ts'
import type { AccountKind, Bank, DateOrder } from '../shared/types.ts'

export interface ParsedRow { date: string; description: string; amountCents: number }
export interface ParsedFile {
  bank: Bank
  kind: AccountKind
  /** Identifies the account across exports, for example cibc:credit:1234. */
  accountKey: string
  last4: string | null
  dateOrder: DateOrder | null
  rows: ParsedRow[]
  skipped: { line: number; reason: string }[]
  warnings: string[]
}
export interface ParseOptions { filename?: string; bank?: Bank; kind?: AccountKind; flip?: boolean; dateOrder?: DateOrder }

export class ParseError extends Error {}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const iso = (y: number, m: number, d: number) => {
  const s = `${y < 100 ? y + 2000 : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return isDate(s) ? s : null
}
const SLASH = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/

export function parseDate(raw: string, order: DateOrder): string | null {
  const s = raw.trim()
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/.exec(s)
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!)
  m = SLASH.exec(s)
  if (m) return order === 'mdy' ? iso(+m[3]!, +m[1]!, +m[2]!) : iso(+m[3]!, +m[2]!, +m[1]!)
  m = /^(\d{1,2})[ -]([a-z]{3})[a-z]*\.?,?[ -](\d{4}|\d{2})/i.exec(s)
  if (m) return iso(+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!)
  m = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i.exec(s)
  if (m) return iso(+m[3]!, MONTHS.indexOf(m[1]!.toLowerCase()) + 1, +m[2]!)
  return null
}

export function parseCents(raw: string): number | null {
  let s = raw.trim().replace(/CAD|CA\$|[$\s\u00a0]/gi, '').replace(/[−–]/g, '-')
  let negative = false
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1) }
  if (/^-/.test(s) || /-$/.test(s)) { negative = !negative; s = s.replace(/^-|-$/g, '') }
  s = s.replace(/^\+/, '').replace(/,(?=\d{3}(\D|$))/g, '')
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(s)) return null
  const cents = Math.round(Number(s) * 100)
  return negative ? -cents || 0 : cents
}

const norm = (h: string) => h.replace(/^\ufeff/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const COLUMNS = {
  date: ['date', 'transaction date', 'date time', 'transaction date time', 'date and time', 'transaction date and time', 'transaction time', 'posted date', 'activity date', 'created at', 'effective date'],
  description: ['description', 'details', 'payee', 'payee name', 'merchant', 'merchant name', 'name', 'appears on your statement as'],
  amount: ['amount', 'net cash amount', 'amount cad', 'amount in cad', 'transaction amount'],
  debit: ['debit', 'withdrawal', 'withdrawals', 'money out', 'charge', 'charges'],
  credit: ['credit', 'deposit', 'deposits', 'money in', 'credits'],
  type: ['transaction type', 'type', 'transaction', 'activity type'],
  subtype: ['subtype', 'sub type', 'transaction subtype', 'transaction sub type', 'activity sub type'],
  status: ['status', 'transaction status'],
  currency: ['currency', 'amount currency', 'transaction currency'],
  account: ['account number', 'account', 'account id', 'card number', 'account no'],
  notes: ['notes', 'note', 'memo'],
} as const
type Column = keyof typeof COLUMNS

function mapHeader(row: string[]): Partial<Record<Column, number>> | null {
  const cells = row.map(norm)
  const map: Partial<Record<Column, number>> = {}
  for (const col of Object.keys(COLUMNS) as Column[]) {
    for (const alias of COLUMNS[col]) {
      const i = cells.indexOf(alias)
      if (i >= 0) { map[col] = i; break }
    }
  }
  const money = map.amount !== undefined || (map.debit !== undefined && map.credit !== undefined)
  return map.date !== undefined && money && (map.description !== undefined || map.type !== undefined) ? map : null
}

const last4Of = (s: string | undefined) => /(\d{4})\D*$/.exec(s ?? '')?.[1] ?? null

export function parseBankCsv(text: string, opts: ParseOptions = {}): ParsedFile {
  const grid = Papa.parse<string[]>(text.replace(/^\ufeff/, ''), { skipEmptyLines: false }).data
  const filled = (r: string[]) => r.some((c) => c.trim() !== '')
  if (!grid.some(filled)) throw new ParseError('This file is empty.')

  let headerAt = -1
  let map: Partial<Record<Column, number>> | null = null
  for (let i = 0; i < Math.min(grid.length, 25); i++) {
    map = mapHeader(grid[i]!)
    if (map) { headerAt = i; break }
  }
  let headerless = false
  if (!map) {
    // CIBC files have no header row: date, description, money out, money in, and for cards the card number.
    const first = grid.find(filled)!
    if (first.length < 4 || first.length > 6 || !parseDate(first[0]!, 'mdy')) {
      throw new ParseError("I couldn't find date, description and amount columns in this file. Download it from the bank as CSV and try again.")
    }
    headerless = true
    map = { date: 0, description: 1, debit: 2, credit: 3, account: 4 }
  }
  const cols = map
  const body = grid.map((cells, i) => ({ cells, line: i + 1 })).slice(headerAt + 1).filter((r) => filled(r.cells))
  const cell = (r: string[], c: Column) => (cols[c] === undefined ? '' : (r[cols[c]!] ?? '').trim())

  const headerNames = headerAt >= 0 ? grid[headerAt]!.map(norm) : []
  const file = (opts.filename ?? '').toLowerCase()
  const looksWealthsimple = /chequing-activities|wealthsimple|credit-card-activit|activities-export/.test(file) || (cols.type !== undefined && (cols.currency !== undefined || headerNames.includes('balance') || cols.subtype !== undefined))
  const bank: Bank = opts.bank ?? (headerless || /cibc/.test(file) ? 'cibc' : looksWealthsimple ? 'wealthsimple' : 'amex')
  const types = body.map((r) => `${cell(r.cells, 'type')} ${cell(r.cells, 'subtype')}`.toLowerCase())
  const last4 = last4Of(body.map((r) => cell(r.cells, 'account')).find(Boolean))
  const kind: AccountKind = opts.kind ?? (
    bank === 'amex' ? 'credit'
    : bank === 'cibc' ? (last4 ? 'credit' : 'chequing')
    : /credit/.test(file) || types.some((t) => /credit.?card/.test(t) && /purchase/.test(t)) || (types.some((t) => /^purchase/.test(t)) && !types.some((t) => /transfer|deposit|direct/.test(t))) ? 'credit' : 'chequing')

  // 03/04/2026 can be read two ways. Any day above 12 in the file settles it.
  const slashes = body.map((r) => SLASH.exec(cell(r.cells, 'date'))).filter((m) => m !== null)
  const provesDmy = slashes.some((m) => +m[1]! > 12)
  const provesMdy = slashes.some((m) => +m[2]! > 12)
  const dateOrder = opts.dateOrder ?? (provesDmy && !provesMdy ? 'dmy' : 'mdy')
  const warnings: string[] = []
  if (slashes.length && provesDmy === provesMdy && !opts.dateOrder) warnings.push('Dates in this file could be month first or day first. I read them as month first, so check the dates below.')

  const signed = cols.amount !== undefined && body.some((r) => (parseCents(cell(r.cells, 'amount')) ?? 0) < 0)
  const rows: ParsedRow[] = []
  const skipped: ParsedFile['skipped'] = []
  let guessed = 0
  body.forEach(({ cells, line }, i) => {
    const skip = (reason: string) => skipped.push({ line, reason })
    const date = parseDate(cell(cells, 'date'), dateOrder)
    if (!date) return skip("The date couldn't be read")
    const status = cell(cells, 'status').toLowerCase()
    if (/pending|processing|authori[sz]ed/.test(status)) return skip('Still pending, so it will come in with a later export')
    if (/cancel|declin|fail|reject|expired|revers/.test(status)) return skip(`Marked ${status} by the bank`)
    const currency = cell(cells, 'currency').toUpperCase()
    if (currency && !['CAD', 'CA$', '$'].includes(currency)) return skip(`In ${currency}, and only Canadian dollars are supported so far`)

    let amount: number
    if (cols.amount !== undefined) {
      const v = parseCents(cell(cells, 'amount'))
      if (v === null) return skip("The amount couldn't be read")
      if (bank === 'wealthsimple') {
        const type = types[i]!
        const out = /purchase|withdraw|sent|send|spend|bill|fee|pre.?authori[sz]ed debit|outgoing|cash advance/.test(type)
        const into = /payment(?! sent)|refund|deposit|received|interest|reward|cash ?back|reimburse|incoming/.test(type)
        // Card files list purchases as positive, so the transaction type decides there.
        if (kind === 'credit') {
          if (/purchase|cash advance|fee|interest/.test(type)) amount = /refund/.test(type) ? Math.abs(v) : signed && v < 0 && !into ? v : -Math.abs(v)
          else if (/payment|refund|reward|cash ?back/.test(type)) amount = Math.abs(v)
          else { amount = -v; guessed++ }
        } else if (signed) amount = v
        else if (out) amount = -v
        else { amount = v; if (!into) guessed++ }
      } else amount = kind === 'credit' ? -v : v
    } else {
      const debit = parseCents(cell(cells, 'debit'))
      const credit = parseCents(cell(cells, 'credit'))
      if (debit === null && credit === null) return skip("The amount couldn't be read")
      amount = (credit ?? 0) - (debit ?? 0)
    }
    if (amount === 0) return skip('Zero dollars')
    if (opts.flip) amount = -amount

    // Wealthsimple splits the story over several columns, so keep the type next to the payee.
    const main = cell(cells, 'description')
    const extra = bank === 'wealthsimple' ? [cell(cells, 'type'), cell(cells, 'subtype'), cell(cells, 'notes')] : []
    const description = [main, ...extra].filter((p, j, all) => p && all.indexOf(p) === j).join(' · ').replace(/\s+/g, ' ')
    rows.push({ date, description: description || 'No description', amountCents: amount })
  })
  if (!rows.length) throw new ParseError(skipped.length ? `No transactions could be read. First problem: line ${skipped[0]!.line}, ${skipped[0]!.reason.toLowerCase()}.` : 'This file has no transactions in it.')
  if (guessed) warnings.push(`I had to guess the direction of ${guessed} ${guessed === 1 ? 'transaction' : 'transactions'}. Check the money in and money out totals.`)

  return { bank, kind, accountKey: [bank, kind, last4].filter(Boolean).join(':'), last4, dateOrder: slashes.length ? dateOrder : null, rows, skipped, warnings }
}
