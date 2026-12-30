import { DEFAULT_QUERY } from '../shared/query.ts'
import { COLS, type Box, type Category, type GridSize, type Query, type Snapshot, type View, type Widget } from '../shared/types.ts'
import { RANGE_NAMES } from './components/views.tsx'

export interface Kind {
  view: View
  name: string
  about: string
  size: [number, number]
  query?: Partial<Query>
  /** Which questions make sense for this component. */
  asks: ('measure' | 'range' | 'filters' | 'group' | 'bucket' | 'sort' | 'accounts' | 'categories')[]
}
export const KINDS: Kind[] = [
  { view: 'number', name: 'One number', about: 'A total, big and clear', size: [2, 1], asks: ['measure', 'range', 'filters'] },
  { view: 'bars', name: 'Ranked bars', about: 'Biggest to smallest', size: [3, 3], asks: ['measure', 'range', 'group', 'filters'] },
  { view: 'share', name: 'Split', about: 'How a total divides up', size: [4, 2], query: { range: 'this-month' }, asks: ['measure', 'range', 'group', 'filters'] },
  { view: 'time', name: 'Over time', about: 'By day, pay week or month', size: [4, 2], query: { range: '12-weeks' }, asks: ['measure', 'range', 'bucket', 'filters'] },
  { view: 'calendar', name: 'Calendar', about: 'Darker days cost more', size: [3, 3], query: { range: 'this-month' }, asks: ['measure', 'range', 'filters'] },
  { view: 'list', name: 'Purchases', about: 'Newest or biggest', size: [3, 3], query: { range: '4-weeks' }, asks: ['measure', 'range', 'sort', 'filters'] },
  { view: 'budgets', name: 'Budgets', about: "What's left in each one", size: [2, 3], asks: ['categories'] },
  { view: 'renewals', name: 'Renewing soon', about: 'Subscriptions and dates', size: [3, 2], asks: ['accounts'] },
  { view: 'left', name: 'Left to spend', about: 'Until your next pay', size: [5, 3], asks: [] },
  { view: 'worth', name: 'Net worth', about: 'What you own minus what you owe', size: [5, 3], query: { range: 'all' }, asks: ['range'] },
  { view: 'loan', name: 'Student loan', about: 'Balance and finish date', size: [2, 1], asks: [] },
]
export const kindOf = (v: View) => KINDS.find((k) => k.view === v)!
export const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** Goes by the space the grid has, not the device. */
export const gridFor = (width: number): GridSize => (width >= 1040 ? 'wide' : width >= 680 ? 'medium' : 'narrow')
export const bottom = (ws: Widget[], grid: GridSize) => ws.reduce((m, w) => Math.max(m, w[grid].y + w[grid].h), 0)
export function fromKind(k: Kind, ws: Widget[]): Widget {
  const [w, h] = k.size
  const at = (g: GridSize): Box => ({ x: 0, y: bottom(ws, g), w: Math.min(w, COLS[g]), h })
  return { id: newId(), title: '', view: k.view, query: { ...DEFAULT_QUERY, ...k.query }, wide: at('wide'), medium: at('medium'), narrow: at('narrow') }
}
/** Beside the original when there is room, otherwise underneath. */
export function copyOf(w: Widget): Widget {
  const next = (g: GridSize, b = w[g]): Box => (b.x + b.w * 2 <= COLS[g] ? { ...b, x: b.x + b.w } : { ...b, y: b.y + b.h })
  return { ...structuredClone(w), id: newId(), wide: next('wide'), medium: next('medium'), narrow: next('narrow') }
}

const names = (ids: (string | number)[], from: { id: string | number; name: string }[]) => ids.map((id) => from.find((x) => x.id === id)?.name).filter(Boolean).join(', ')
export function titleOf(w: Widget, data: Pick<Snapshot, 'accounts' | 'tags'> & { categories: Category[] }): string {
  if (w.title) return w.title
  const kind = kindOf(w.view)
  if (['left', 'loan', 'budgets', 'renewals'].includes(w.view)) return kind.name
  const q = w.query
  if (w.view === 'worth') return q.range === 'all' ? kind.name : `${kind.name}, ${RANGE_NAMES[q.range].toLowerCase()}`
  const what = names(q.categories, data.categories) || names(q.tags, data.tags) || (q.search && `“${q.search}”`) || { spent: 'Spent', income: 'Money in', net: 'In minus out', count: 'Purchases' }[q.measure]
  const by = w.view === 'bars' || w.view === 'share' ? ` by ${{ category: 'category', merchant: 'place', account: 'account', tag: 'tag' }[q.groupBy]}` : ''
  const range = RANGE_NAMES[q.range]
  return `${what}${by}, ${range[0]!.toLowerCase()}${range.slice(1)}`
}
