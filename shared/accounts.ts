import { BANKS, BANK_IDS, type Bank, type BankInfo } from './banks.ts'

export type AccountKind = 'debit' | 'credit'

/** What is saved for an account, and what is sent to the page. */
export interface AccountData {
  id: number
  /** Identifies the account across exports, for example cibc:credit:1234. */
  key: string
  name: string
  bank: Bank
  kind: AccountKind
  flip: boolean
  lastImportAt: string | null
  latestTxn: string | null
}

const OWN_TRANSFER = /credit card.{0,12}payment|payment.{0,20}(visa|mastercard|credit card)|internal.?transfer|transfer (to|from) (my |own )?(savings|chequing|tfsa|rrsp|fhsa)|\b(tfsa|rrsp|fhsa)\b/i
const EARNED = /\binterest\b|cash ?back|dividend|reward/i
const CARD_PAYMENT_IN = /payment|thank you|paiement|merci/i
const REFUND = /refund|return|reversal|credit adjustment/i

/** Whether the words describe paying a card or moving money between your own accounts. */
export const isOwnTransfer = (text: string) => OWN_TRANSFER.test(text) || BANK_IDS.some((b) => BANKS[b].payee.test(text))

/** Any account. What differs between money you have and money you owe lives in the two classes below. */
export abstract class Account implements AccountData {
  readonly id: number
  readonly key: string
  readonly name: string
  readonly bank: Bank
  readonly flip: boolean
  readonly lastImportAt: string | null
  readonly latestTxn: string | null
  abstract readonly kind: AccountKind

  constructor(d: AccountData) {
    this.id = d.id
    this.key = d.key
    this.name = d.name
    this.bank = d.bank
    this.flip = d.flip
    this.lastImportAt = d.lastImportAt
    this.latestTxn = d.latestTxn
  }

  /** Which side of net worth it belongs on. */
  abstract readonly side: 'own' | 'owe'
  abstract readonly balanceLabel: string
  /** 1 or -1. Turns a saved balance, where negative is owed, into the number a person types, and back. */
  abstract readonly balanceSign: 1 | -1
  /** Money in or out, from a file with one amount column. Negative is money out. */
  abstract signed(amount: number): number
  /** Money that isn't spending: pay coming in, or a move between accounts. Null for everything else. */
  abstract movement(description: string, amountCents: number): 'transfer' | 'income' | null

  /** The last four digits, when the bank's files include them. */
  get number(): string | null { return this.key.split('#')[0]!.split(':')[2] ?? null }
  /** True when a file for one could be mistaken for a file for the other. */
  looksLike(other: Account, kindSure: boolean): boolean {
    return other.id !== this.id && other.bank === this.bank && other.number === this.number && (other.kind === this.kind || !kindSure)
  }
}

/** Money you have: chequing, savings or cash. */
export class DebitAccount extends Account {
  readonly kind = 'debit'
  get side() { return 'own' as const }
  get balanceLabel() { return 'Balance' }
  get balanceSign() { return 1 as const }
  signed(amount: number) { return amount }
  movement(description: string, amountCents: number) {
    if (amountCents > 0 && EARNED.test(description)) return 'income'
    if (isOwnTransfer(description)) return 'transfer'
    return amountCents > 0 ? 'income' : null
  }
}

/** Money you owe. Its files list purchases as positive, and the money coming in is you paying it off. */
export class CreditAccount extends Account {
  readonly kind = 'credit'
  get side() { return 'owe' as const }
  get balanceLabel() { return 'You owe' }
  get balanceSign() { return -1 as const }
  signed(amount: number) { return -amount }
  movement(description: string, amountCents: number) {
    return amountCents > 0 && CARD_PAYMENT_IN.test(description) && !REFUND.test(description) ? 'transfer' : null
  }
}

const TYPES = { debit: DebitAccount, credit: CreditAccount } satisfies Record<AccountKind, new (d: AccountData) => Account>
export const KIND_NAMES: Record<AccountKind, string> = { debit: 'Debit', credit: 'Credit card' }
export const KINDS = Object.keys(TYPES) as AccountKind[]
export const isKind = (x: unknown): x is AccountKind => typeof x === 'string' && Object.hasOwn(TYPES, x)

export const toAccount = (d: AccountData): Account => new TYPES[d.kind](d)

/** An account that isn't saved yet, as read from a file. */
export function draftAccount(bank: Bank, kind: AccountKind, last4: string | null = null): Account {
  const { name, kinds }: BankInfo = BANKS[bank]
  return toAccount({
    id: 0, bank, kind, key: [bank, kind, last4].filter(Boolean).join(':'),
    name: [name, kinds.length > 1 || !kinds.includes(kind) ? kind : null, last4].filter(Boolean).join(' '),
    flip: false, lastImportAt: null, latestTxn: null,
  })
}
