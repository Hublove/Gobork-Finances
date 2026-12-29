import { DEFAULT_QUERY } from './query.ts'
import { COLS, MAX_ROWS, type Box, type Query, type View, type Widget } from './types.ts'

const make = (id: string, view: View, title: string, wide: number[], medium: number[], narrow: number[], query: Partial<Query> = {}): Widget => {
  const box = ([x, y, w, h]: number[]): Box => ({ x: x!, y: y!, w: w!, h: h! })
  return { id, view, title, query: { ...DEFAULT_QUERY, ...query }, wide: box(wide), medium: box(medium), narrow: box(narrow) }
}

/** What the first open shows. Every piece can be moved, changed or removed. */
export const starterWidgets = (): Widget[] => [
  make('left', 'left', '', [0, 0, 5, 3], [0, 0, 6, 3], [0, 0, 2, 2]),
  make('where', 'bars', 'Where it went this week', [5, 0, 3, 3], [0, 3, 3, 2], [0, 2, 2, 2]),
  make('eating', 'number', 'Eating out', [0, 3, 2, 1], [3, 3, 2, 1], [0, 4, 1, 1], { categories: ['eating-out'] }),
  make('count', 'number', 'Purchases', [0, 4, 1, 1], [5, 3, 1, 1], [1, 4, 1, 1], { measure: 'count' }),
  make('unsorted', 'number', 'Not sorted', [1, 4, 1, 1], [5, 4, 1, 1], [0, 5, 1, 1], { categories: ['other'], range: '4-weeks', measure: 'count' }),
  make('weeks', 'time', 'Spending by pay week', [2, 3, 3, 2], [0, 5, 6, 2], [0, 6, 2, 2], { range: '12-weeks', bucket: 'week' }),
  make('biggest', 'list', 'Biggest purchases, last 4 weeks', [5, 3, 3, 3], [0, 10, 3, 2], [0, 12, 2, 2], { range: '4-weeks', sort: 'biggest' }),
  make('budgets', 'budgets', 'Budgets', [0, 5, 2, 2], [3, 7, 3, 2], [0, 8, 2, 2]),
  make('month', 'calendar', 'This month, day by day', [2, 5, 3, 3], [0, 7, 3, 3], [0, 14, 2, 2], { range: 'this-month' }),
  make('renewals', 'renewals', 'Renewing soon', [5, 6, 3, 2], [3, 9, 3, 3], [0, 10, 2, 2]),
  make('loan', 'loan', 'Student loan', [0, 7, 2, 1], [3, 4, 2, 1], [1, 5, 1, 1]),
]

export function fitBox(b: Box, cols: number): Box {
  const int = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(n) || 0)))
  const w = int(b.w, 1, cols)
  return { w, h: int(b.h, 1, MAX_ROWS), x: int(b.x, 0, cols - w), y: int(b.y, 0, 10_000) }
}
export const fitWidget = (w: Widget): Widget => ({ ...w, wide: fitBox(w.wide, COLS.wide), medium: fitBox(w.medium, COLS.medium), narrow: fitBox(w.narrow, COLS.narrow) })
