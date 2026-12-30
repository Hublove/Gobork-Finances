/** Everything the site knows about a bank, apart from how its files are laid out (see FORMATS in server/parse.ts). */
export interface BankInfo {
  name: string
  /** What it can hold. With only one, the bank's name is enough to name the account. */
  kinds: readonly ('debit' | 'credit')[]
  /** How paying it, or moving money to it, reads on another account's statement. */
  payee: RegExp
  /** Where to download the file. */
  steps: string
}

export const BANKS = {
  amex: {
    name: 'AMEX', kinds: ['credit'], payee: /amex|american express/i,
    steps: 'On the website, open Statements & Activity, choose Download, then CSV.',
  },
  wealthsimple: {
    name: 'Wealthsimple', kinds: ['debit', 'credit'], payee: /wealthsimple/i,
    steps: 'On the website, open Profile, then Documents, Generate document, Custom activity statement, and Download CSV. For the credit card, open the card and choose Download activities.',
  },
  cibc: {
    name: 'CIBC', kinds: ['debit', 'credit'], payee: /cibc (visa|mastercard|card|credit)/i,
    steps: 'On the website, choose Download Transactions from the menu, pick the account and dates, then CSV. Do it once for each account.',
  },
} as const satisfies Record<string, BankInfo>

export type Bank = keyof typeof BANKS
export const BANK_IDS = Object.keys(BANKS) as Bank[]
export const isBank = (x: unknown): x is Bank => typeof x === 'string' && Object.hasOwn(BANKS, x)
