import { describe, expect, it } from 'vitest'
import { activeRenewals, findRenewals, renewalAlerts, subscriptions } from '../shared/renewals.ts'
import { EMPTY_PLAN, type Txn } from '../shared/types.ts'

let id = 0
const t = (date: string, cents: number, merchant: string): Txn => ({ id: ++id, accountId: 1, importId: 1, date, description: merchant, merchant, amountCents: -cents, category: 'fun', categorySource: 'guess', categoryRuleId: null, tags: [], locked: false })
const today = '2026-12-29'
const monthly = (name: string, ...cents: number[]) => cents.map((c, i) => t(`2026-${String(13 - cents.length + i).padStart(2, '0')}-08`, c, name))

describe('renewing expenses', () => {
  it('finds a monthly charge and when it comes next', () => {
    expect(findRenewals(monthly('Pixelpad', 999, 999, 999), [], today)).toMatchObject([{ cadence: 'monthly', nextDate: '2027-01-08', monthlyCents: 999, wasCents: null, ended: false }])
  })
  it('needs three charges, or two from a well known name', () => {
    expect(findRenewals(monthly('Corner Shop', 999, 999), [], today)).toHaveLength(0)
    expect(findRenewals(monthly('Netflix.com', 999, 999), [], today)).toHaveLength(1)
  })
  it('keeps planned bills apart from subscriptions, and out of the alerts', () => {
    const plan = { ...EMPTY_PLAN, bills: [{ id: 'r', name: 'Rent', amountCents: 100000, cadence: 'monthly' as const, match: 'landlord' }] }
    const all = findRenewals([...monthly('Landlord', 100000, 100000, 100000), ...monthly('Pixelpad', 999, 999, 999)], [], today, plan)
    expect(all.map((r) => [r.name, r.bill]).sort()).toEqual([['Landlord', true], ['Pixelpad', false]])
    expect(subscriptions(all).map((r) => r.name)).toEqual(['Pixelpad'])
    expect(renewalAlerts(all, [], '2027-01-07').every((a) => a.key.startsWith('pixelpad'))).toBe(true)
  })
  it('ignores ordinary shopping', () => {
    expect(findRenewals([t('2026-12-01', 5000, 'Loblaws'), t('2026-12-05', 2000, 'Loblaws'), t('2026-12-19', 9000, 'Loblaws')], [], today)).toHaveLength(0)
  })
  it('flags a price rise only when the price was steady', () => {
    expect(findRenewals(monthly('Netflix.com', 2099, 2099, 2399), [], today)[0]!.wasCents).toBe(2099)
    expect(findRenewals(monthly('Hydro', 5000, 5600, 6100), [], today)[0]!.wasCents).toBeNull()
  })
  it('separates two subscriptions billed by one shop', () => {
    const both = [...monthly('Apple.com/bill', 399, 399, 399), ...['10', '11', '12'].map((m) => t(`2026-${m}-20`, 1499, 'Apple.com/bill'))]
    expect(findRenewals(both, [], today).map((r) => r.amountCents).sort()).toEqual([1499, 399])
  })
  it('notices one that stopped, and one charged after it was cancelled', () => {
    const old = [t('2026-06-08', 999, 'Pixelpad'), t('2026-07-08', 999, 'Pixelpad'), t('2026-08-08', 999, 'Pixelpad')]
    expect(activeRenewals(findRenewals(old, [], today))).toHaveLength(0)
    const live = monthly('Pixelpad', 999, 999, 999)
    const cancelled = (at: string) => findRenewals(live, [{ key: 'pixelpad', status: 'cancelled', cadence: null, at }], today)[0]!.chargedAfterCancel
    expect([cancelled('2026-12-01'), cancelled('2026-12-20')]).toEqual([true, false])
  })
  it('adds up what was paid, by year, and what a year costs now', () => {
    const list = ['2025-11-08', '2025-12-08', '2026-01-08'].map((d, i) => t(d, i === 2 ? 1200 : 1000, 'Pixelpad'))
    expect(findRenewals(list, [], '2026-01-10')[0]).toMatchObject({ totalCents: 3200, yearlyCents: 14400, since: '2025-11-08', byYear: [{ year: '2026', cents: 1200 }, { year: '2025', cents: 2000 }] })
  })
  it('alerts three days ahead, on price rises and on charges after cancelling, until dismissed', () => {
    const rs = findRenewals(monthly('Netflix.com', 2099, 2099, 2399), [], '2027-01-05')
    expect(renewalAlerts(rs, [], '2027-01-05').map((a) => a.kind)).toEqual(['price', 'soon'])
    expect(renewalAlerts(rs, ['soon:netflix.com:2027-01-08'], '2027-01-05').map((a) => a.kind)).toEqual(['price'])
    expect(renewalAlerts(rs, [], '2027-01-04').map((a) => a.kind)).toEqual(['price'])
    const gone = findRenewals(monthly('Pixelpad', 999, 999, 999), [{ key: 'pixelpad', status: 'cancelled', cadence: null, at: '2026-12-01' }], today)
    expect(renewalAlerts(gone, [], today).map((a) => a.kind)).toEqual(['back'])
  })
  it('hides ignored ones, tracks one added by hand, and copes with the 31st', () => {
    expect(findRenewals(monthly('Gym', 5000, 5000, 5000), [{ key: 'gym', status: 'ignored', cadence: null, at: today }], today)).toHaveLength(0)
    expect(findRenewals([t('2026-03-02', 9900, 'Domain Co')], [{ key: 'domain co', status: 'keep', cadence: 'yearly', at: today }], today)).toMatchObject([{ nextDate: '2027-03-02', monthlyCents: 825 }])
    const end = ['2026-10-31', '2026-11-30', '2026-12-31'].map((d) => t(d, 999, 'Netflix.com'))
    expect(findRenewals(end.slice(0, 2), [], '2026-12-05')[0]!.nextDate).toBe('2026-12-30')
  })
})
