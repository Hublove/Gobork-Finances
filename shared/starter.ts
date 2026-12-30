import { DEFAULT_QUERY } from './query.ts'
import { COLS, MAX_ROWS, minSize, type Box, type GridSize, type Query, type View, type Widget } from './types.ts'

const make = (id: string, view: View, title: string, wide: number[], medium: number[], narrow: number[], query: Partial<Query> = {}): Widget => {
  const box = ([x, y, w, h]: number[]): Box => ({ x: x!, y: y!, w: w!, h: h! })
  return { id, view, title, query: { ...DEFAULT_QUERY, ...query }, wide: box(wide), medium: box(medium), narrow: box(narrow) }
}

/**
 * What the first open shows. Every piece can be moved, changed or removed.
 * It reads in order: can I spend, which budgets need care, where it goes, then the detail.
 */
export const starterWidgets = (): Widget[] => [
  make('left', 'left', '', [0, 0, 5, 2], [0, 0, 6, 2], [0, 0, 2, 2]),
  make('budgets', 'budgets', 'Budgets', [5, 0, 3, 2], [0, 2, 3, 2], [0, 2, 2, 2]),
  make('weeks', 'time', 'Spending by pay week', [0, 2, 5, 2], [0, 4, 6, 2], [0, 8, 2, 2], { range: '12-weeks', bucket: 'week' }),
  make('where', 'bars', 'Where it went this week', [5, 2, 3, 2], [3, 2, 3, 2], [0, 6, 2, 2]),
  make('biggest', 'list', 'Biggest purchases, last 4 weeks', [0, 4, 3, 3], [0, 6, 3, 3], [0, 10, 2, 2], { range: '4-weeks', sort: 'biggest' }),
  make('month', 'calendar', 'This month, day by day', [3, 4, 2, 3], [0, 9, 6, 2], [0, 12, 2, 2], { range: 'this-month' }),
  make('loan', 'loan', 'Student loan', [5, 6, 3, 1], [3, 8, 3, 1], [0, 14, 2, 1]),
  make('renewals', 'renewals', 'Renewing soon', [5, 4, 3, 2], [3, 6, 3, 2], [0, 4, 2, 2]),
  make('worth', 'worth', '', [0, 7, 8, 3], [0, 11, 6, 3], [0, 15, 2, 2], { range: 'all' }),
]

function fitBox(b: Box, view: View, grid: GridSize): Box {
  const cols = COLS[grid]
  const [minW, minH] = minSize(view, grid)
  const int = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(n) || 0)))
  const w = int(b.w, minW, cols)
  return { w, h: int(b.h, minH, MAX_ROWS), x: int(b.x, 0, cols - w), y: int(b.y, 0, 10_000) }
}
export const fitWidget = (w: Widget): Widget => ({ ...w, wide: fitBox(w.wide, w.view, 'wide'), medium: fitBox(w.medium, w.view, 'medium'), narrow: fitBox(w.narrow, w.view, 'narrow') })
