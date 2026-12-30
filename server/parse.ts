import Papa from 'papaparse'
import { isDate } from '../shared/dates.ts'
import { draftAccount, type Account, type AccountKind } from '../shared/accounts.ts'
import type { Bank } from '../shared/banks.ts'
import type { DateOrder } from '../shared/types.ts'

export interface ParsedRow { date: string; description: string; amountCents: number }
export interface ParsedFile {
  /** The account it looks like it's from. Not a saved one. */
  account: Account
  /** False when nothing in the file settles debit or credit. */
  kindSure: boolean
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

/** What there is to go on when working out where a file came from. */
interface Clues { file: string; headerless: boolean; typed: boolean; last4: string | null; types: string[]; moneyIn: string[] }
interface Format {
  bank: Bank
  matches: (c: Clues) => boolean
  /** Null when the file doesn't settle it, and it's taken for a debit account. */
  kind: (c: Clues) => AccountKind | null
  /** The transaction type says which way the money went, and is worth keeping next to the payee. */
  readsType?: boolean
}
/** How each bank's files are recognised. The first match wins, so the one that takes anything goes last. */
const FORMATS: Format[] = [
  { bank: 'cibc', matches: (c) => c.headerless || /cibc/.test(c.file), kind: (c) => (c.last4 || c.moneyIn.some((d) => /thank you|merci/i.test(d)) ? 'credit' : null) },
  {
    bank: 'wealthsimple', readsType: true,
    matches: (c) => /chequing-activities|wealthsimple|credit-card-activit|activities-export/.test(c.file) || c.typed,
    kind: ({ file, types }) => {
      const moves = types.some((t) => /transfer|deposit|direct/.test(t))
      if (/credit/.test(file) || types.some((t) => /credit.?card/.test(t) && /purchase/.test(t)) || (types.some((t) => /^purchase/.test(t)) && !moves)) return 'credit'
      return moves || /chequing/.test(file) ? 'debit' : null
    },
  },
  { bank: 'amex', matches: () => true, kind: () => 'credit' },
]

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
  const types = body.map((r) => `${cell(r.cells, 'type')} ${cell(r.cells, 'subtype')}`.toLowerCase())
  const last4 = last4Of(body.map((r) => cell(r.cells, 'account')).find(Boolean))
  const clues: Clues = {
    file, headerless, last4, types,
    typed: cols.type !== undefined && (cols.currency !== undefined || headerNames.includes('balance') || cols.subtype !== undefined),
    moneyIn: body.filter((r) => parseCents(cell(r.cells, 'credit'))).map((r) => cell(r.cells, 'description')),
  }
  const format = FORMATS.find((f) => (opts.bank ? f.bank === opts.bank : f.matches(clues)))!
  const foundKind = opts.kind ?? format.kind(clues)
  const account = draftAccount(format.bank, foundKind ?? 'debit', last4)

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
      if (format.readsType) {
        const type = types[i]!
        const out = /purchase|withdraw|sent|send|spend|bill|fee|pre.?authori[sz]ed debit|outgoing|cash advance/.test(type)
        const into = /payment(?! sent)|refund|deposit|received|interest|reward|cash ?back|reimburse|incoming/.test(type)
        // Card files list purchases as positive, so the transaction type decides there.
        if (account.kind === 'credit') {
          if (/purchase|cash advance|fee|interest/.test(type)) amount = /refund/.test(type) ? Math.abs(v) : signed && v < 0 && !into ? v : -Math.abs(v)
          else if (/payment|refund|reward|cash ?back/.test(type)) amount = Math.abs(v)
          else { amount = -v; guessed++ }
        } else if (signed) amount = v
        else if (out) amount = -v
        else { amount = v; if (!into) guessed++ }
      } else amount = account.signed(v)
    } else {
      const debit = parseCents(cell(cells, 'debit'))
      const credit = parseCents(cell(cells, 'credit'))
      if (debit === null && credit === null) return skip("The amount couldn't be read")
      amount = (credit ?? 0) - (debit ?? 0)
    }
    if (amount === 0) return skip('Zero dollars')
    if (opts.flip) amount = -amount

    // Some banks split the story over several columns, so keep the type next to the payee.
    const main = cell(cells, 'description')
    const extra = format.readsType ? [cell(cells, 'type'), cell(cells, 'subtype'), cell(cells, 'notes')] : []
    const description = [main, ...extra].filter((p, j, all) => p && all.indexOf(p) === j).join(' · ').replace(/\s+/g, ' ')
    rows.push({ date, description: description || 'No description', amountCents: amount })
  })
  if (!rows.length) throw new ParseError(skipped.length ? `No transactions could be read. First problem: line ${skipped[0]!.line}, ${skipped[0]!.reason.toLowerCase()}.` : 'This file has no transactions in it.')
  if (guessed) warnings.push(`I had to guess the direction of ${guessed} ${guessed === 1 ? 'transaction' : 'transactions'}. Check the money in and money out totals.`)

  return { account, kindSure: foundKind !== null, dateOrder: slashes.length ? dateOrder : null, rows, skipped, warnings }
}
