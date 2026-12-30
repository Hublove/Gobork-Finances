import type { AccountData, AccountKind } from './accounts.ts'
import type { Bank } from './banks.ts'

export interface Txn {
  id: number
  accountId: number
  importId: number
  date: string
  /** Text exactly as the bank wrote it. */
  description: string
  merchant: string
  /** Negative is money out, positive is money in. */
  amountCents: number
  category: CategoryId
  categorySource: Source
  categoryRuleId: number | null
  tags: TxnTag[]
  /** True once a person has changed its category or tags. Rules leave it alone and ask instead. */
  locked: boolean
}

/** Built-in ids the money maths relies on. Everything else can be renamed or deleted. */
export const FIXED_CATEGORIES = ['other', 'income', 'transfer'] as const
export type CategoryId = string
export type BudgetPeriod = 'week' | 'month'
export interface Category {
  id: CategoryId
  name: string
  /** One of the eight chart colours, or null for grey. */
  color: number | null
  budgetCents: number | null
  /** A week is a pay week, a month is a calendar month. */
  budgetPeriod: BudgetPeriod
}
const cat = (id: string, name: string, color: number | null = null): Category => ({ id, name, color, budgetCents: null, budgetPeriod: 'week' })
export const STARTER_CATEGORIES: Category[] = [
  cat('groceries', 'Groceries', 1), cat('eating-out', 'Eating out', 2), cat('shopping', 'Shopping', 3), cat('transport', 'Transport', 4),
  cat('fun', 'Fun', 5), cat('health', 'Health', 6), cat('home', 'Home and bills', 7), cat('loan', 'Loan payments', 8),
  cat('other', 'Not sorted yet'), cat('income', 'Money in'), cat('transfer', 'Between my accounts'),
]
export const isSpendCategory = (id: string) => id !== 'income' && id !== 'transfer'

export interface Tag { id: number; name: string }

/** Who decided: a person, a saved rule, a built-in guess, or a matching transfer in another account. */
export type Source = 'hand' | 'rule' | 'guess' | 'pair'
export interface TxnTag { id: number; source: 'hand' | 'rule'; ruleId: number | null }

export interface Rule {
  id: number
  enabled: boolean
  /** Any of these, separated by commas. Empty matches every description. */
  text: string
  accountId: number | null
  direction: 'any' | 'out' | 'in'
  minCents: number | null
  maxCents: number | null
  category: CategoryId | null
  tags: number[]
}

/** A saved rule disagrees with something set by hand. Nothing changes until the person decides. */
export interface Suggestion {
  txnId: number
  category: { id: CategoryId; ruleId: number } | null
  /** Tags the rules would put on. */
  add: { id: number; ruleId: number }[]
  /** Tags an earlier rule put on that no rule asks for any more. */
  drop: number[]
}
export type Decision = 'mine' | 'new' | 'both'
/** A change that can still be undone, and what it did in a few words. */
export interface Change { id: number; summary: string; at: string }
export interface RuleResult { id: number; updated: number; toCheck: number; change: Change }

export type RenewalCadence = 'weekly' | 'monthly' | 'yearly'
/** What the person said about a repeating charge. A cadence is only set when they added it themselves. */
export interface RenewalMark { key: string; status: 'keep' | 'cancelled' | 'ignored'; cadence: RenewalCadence | null; at: string }
export interface Renewal {
  key: string
  name: string
  cadence: RenewalCadence
  amountCents: number
  monthlyCents: number
  lastDate: string
  nextDate: string
  status: 'found' | 'keep' | 'cancelled'
  /** The old price, when it has just gone up. */
  wasCents: number | null
  isNew: boolean
  /** The expected charge never came, so it has probably stopped. */
  ended: boolean
  chargedAfterCancel: boolean
  /** Rent, a loan or another cost already on the Plan page, so it isn't counted as a subscription. */
  bill: boolean
  /** What a year costs at the current price. */
  yearlyCents: number
  /** Paid so far, going back to the first charge in the imported files. */
  totalCents: number
  since: string
  /** Actually paid in each calendar year, newest first. */
  byYear: { year: string; cents: number }[]
  txnIds: number[]
}

export type Cadence = 'weekly' | 'biweekly' | 'monthly' | 'yearly'
export interface Bill {
  id: string
  name: string
  amountCents: number
  cadence: Cadence
  /** Transactions containing this text are this bill, so they don't eat into spending money. */
  match: string
}
/** Something that isn't in the bank files, such as investments, a car or a car loan. */
export interface WorthItem {
  id: string
  name: string
  kind: 'own' | 'owe'
  /** Bought or borrowed on the day of its first value, so it counts for nothing before then. */
  fresh: boolean
  /** What it was worth, or how much was owed, each time someone looked. */
  entries: { date: string; cents: number }[]
}
export interface Plan {
  weeklyPayCents: number | null
  /** 0 is Sunday, 4 is Thursday. */
  payday: number
  weeklySavingsCents: number
  bills: Bill[]
  loan: {
    /** The balance on the day in asOf. Payments after that day come off it. */
    balanceCents: number | null
    asOf: string | null
    ratePct: number | null
    monthlyPaymentCents: number | null
    /** Payments containing this text are for this loan. Empty means everything under Loan payments. */
    match: string
  }
  worth: {
    /** What an account held at the end of a day. Negative is owed. By key, so importing a file again finds it. */
    balances: { key: string; cents: number; asOf: string }[]
    items: WorthItem[]
  }
}
export const EMPTY_PLAN: Plan = {
  weeklyPayCents: null,
  payday: 4,
  weeklySavingsCents: 0,
  bills: [],
  loan: { balanceCents: null, asOf: null, ratePct: null, monthlyPaymentCents: null, match: '' },
  worth: { balances: [], items: [] },
}

export interface ImportRecord {
  id: number
  accountId: number
  filename: string
  createdAt: string
  rows: number
}

// ---- Dashboard components -------------------------------------------------

export const VIEWS = ['left', 'number', 'bars', 'share', 'time', 'calendar', 'list', 'budgets', 'renewals', 'loan', 'worth'] as const
export type View = (typeof VIEWS)[number]
export const RANGES = ['this-week', 'last-week', '4-weeks', '12-weeks', 'this-month', 'last-month', 'this-year', 'all', 'custom'] as const
export type Range = (typeof RANGES)[number]
export const MEASURES = ['spent', 'income', 'net', 'count'] as const
export type Measure = (typeof MEASURES)[number]
export const GROUPS = ['category', 'merchant', 'account', 'tag'] as const
export type Group = (typeof GROUPS)[number]
export const BUCKETS = ['day', 'week', 'month'] as const
export type Bucket = (typeof BUCKETS)[number]

export interface Query {
  measure: Measure
  range: Range
  from: string | null
  to: string | null
  /** Empty means every account. */
  accounts: number[]
  /** Empty means every category that suits the measure. */
  categories: CategoryId[]
  /** Empty means tagged or not. Otherwise any of these tags. */
  tags: number[]
  search: string
  minCents: number | null
  groupBy: Group
  bucket: Bucket
  sort: 'newest' | 'biggest'
}
export interface Box { x: number; y: number; w: number; h: number }
export interface Widget {
  id: string
  title: string
  view: View
  query: Query
  /** A separate place on each screen size, so rearranging a phone leaves the desktop alone. */
  wide: Box
  medium: Box
  narrow: Box
}
/** Desktop, tablet and phone. */
export type GridSize = 'wide' | 'medium' | 'narrow'
export const COLS: Record<GridSize, number> = { wide: 8, medium: 6, narrow: 2 }
export const MAX_ROWS = 8
/** The smallest [wide, tall] each component still reads properly at. A phone column is wider than the others, so some fit in one there. */
const LEAST: Record<View, { phone: [number, number]; larger: [number, number] }> = {
  number: { phone: [1, 1], larger: [2, 1] },
  loan: { phone: [1, 1], larger: [2, 1] },
  left: { phone: [1, 1], larger: [2, 1] },
  time: { phone: [1, 1], larger: [2, 1] },
  bars: { phone: [1, 2], larger: [2, 2] },
  list: { phone: [1, 2], larger: [2, 2] },
  budgets: { phone: [2, 1], larger: [2, 2] },
  share: { phone: [2, 2], larger: [2, 2] },
  calendar: { phone: [2, 2], larger: [2, 2] },
  renewals: { phone: [2, 2], larger: [2, 2] },
  worth: { phone: [2, 2], larger: [2, 2] },
}
export const minSize = (view: View, grid: GridSize) => LEAST[view][grid === 'narrow' ? 'phone' : 'larger']

export interface Snapshot {
  accounts: AccountData[]
  categories: Category[]
  tags: Tag[]
  rules: Rule[]
  suggestions: Suggestion[]
  renewals: RenewalMark[]
  dismissedAlerts: string[]
  /** The latest change to sorting that can still be undone. */
  lastChange: Change | null
  transactions: Txn[]
  imports: ImportRecord[]
  plan: Plan
  widgets: Widget[]
  /** The folder on the server that bank files import from. Null when there isn't one. */
  inbox: InboxState | null
}

export interface InboxDone {
  filename: string
  at: string
  /** Null when it was skipped. */
  added: number | null
  /** Set when the file came in by itself and nobody has been told yet. */
  news?: number
}
export interface InboxState {
  problem: string | null
  waiting: { id: string; filename: string; reason: string; canReview: boolean }[]
  last: InboxDone | null
  /** Files that came in by themselves since the person last said they'd seen them. */
  news: { files: number; added: number; /** How many of those were changed by hand since. */ touched: number }
}

export type DateOrder = 'mdy' | 'dmy'
export interface ImportOptions {
  text: string
  filename: string
  flip?: boolean
  dateOrder?: DateOrder
  bank?: Bank
  kind?: AccountKind
  accountId?: number
  accountName?: string
}
export interface PreviewRow { date: string; merchant: string; amountCents: number; category: CategoryId; tags: number[]; duplicate: boolean }
export interface ImportPreview {
  bank: Bank
  kind: AccountKind
  /** False when the file has nothing in it that settles debit or credit. */
  kindSure: boolean
  accountId: number | null
  accountName: string
  flip: boolean
  dateOrder: DateOrder | null
  newRows: number
  duplicates: number
  skipped: { line: number; reason: string }[]
  outCents: number
  inCents: number
  from: string
  to: string
  sample: PreviewRow[]
  warnings: string[]
}
