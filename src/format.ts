const cents = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' })
const dollars = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 })
/** Exact, for lists. */
export const money = (c: number) => cents.format(c / 100)
/** Whole dollars, for big figures and charts. */
export const round = (c: number) => dollars.format(Math.round(c / 100) || 0)
const compact = (digits: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol', notation: 'compact', maximumFractionDigits: digits })
/** For the side of a chart, with just enough digits to tell steps of this size apart. */
export const shortMoney = (c: number, step: number) => (Math.abs(c) < 100_000 ? round(c) : compact(Math.abs(c) >= 100_000_000 ? 2 : step % 100_000 === 0 ? 0 : step % 10_000 === 0 ? 1 : 2).format(c / 100))
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`
/** What someone typed, as cents. Null when empty or not a number. */
export function toCents(s: string): number | null {
  const v = s.replace(/[$,\s]/g, '')
  return v === '' || Number.isNaN(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v) * 100)
}
export const fromCents = (c: number | null) => (c === null ? '' : c % 100 ? (c / 100).toFixed(2) : String(c / 100))
export const colorVar = (n: number | null | undefined) => `var(--c${n ?? 0})`
