const cents = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol' })
const dollars = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 })
/** Exact, for lists. */
export const money = (c: number) => cents.format(c / 100)
/** Whole dollars, for big figures and charts. */
export const round = (c: number) => dollars.format(Math.round(c / 100) || 0)
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`
/** What someone typed, as cents. Null when empty or not a number. */
export function toCents(s: string): number | null {
  const v = s.replace(/[$,\s]/g, '')
  return v === '' || Number.isNaN(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v) * 100)
}
export const fromCents = (c: number | null) => (c === null ? '' : c % 100 ? (c / 100).toFixed(2) : String(c / 100))
export const colorVar = (n: number | null | undefined) => `var(--c${n ?? 0})`
