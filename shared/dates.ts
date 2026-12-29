// Dates are plain YYYY-MM-DD strings, so time zones and daylight saving can't shift them.
const DAY = 86_400_000
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`)
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export const addDays = (d: string, n: number) => toDate(toMs(d) + n * DAY)
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY)
export const weekday = (d: string) => new Date(toMs(d)).getUTCDay()
export const weekStart = (d: string, payday: number) => addDays(d, -((weekday(d) - payday + 7) % 7))
export const monthStart = (d: string) => `${d.slice(0, 7)}-01`
export function addMonths(d: string, n: number) {
  const date = new Date(toMs(monthStart(d)))
  date.setUTCMonth(date.getUTCMonth() + n)
  return date.toISOString().slice(0, 10)
}
/** The calendar day of a moment, where this is running. */
export const localDate = (at: string | Date) => {
  const n = new Date(at)
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`
}
export const localToday = () => localDate(new Date())
export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toMs(v)) && toDate(toMs(v)) === v

export const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat('en-CA', { ...opts, timeZone: 'UTC' }).format(toMs(d))
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
