import { Copy, GripVertical, Settings2, X } from 'lucide-react'
import { useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import GridLayout, { useContainerWidth, verticalCompactor, type Layout } from 'react-grid-layout'
import { moveElement } from 'react-grid-layout/core'
import { COLS, MAX_ROWS, minSize, type Box, type Widget } from '../../shared/types.ts'
import { useApp } from '../state.tsx'
import { gridFor, titleOf } from '../widgets.ts'
import { cn } from './ui.tsx'
import { ViewBody, type Act } from './views.tsx'

// Panels share one hairline: each draws a 1px outline into the 1px gap, so neighbours' lines land on top of each other.
const GAP = 1
const coarse = window.matchMedia('(pointer: coarse)')
const watchPointer = (f: () => void) => { coarse.addEventListener('change', f); return () => coarse.removeEventListener('change', f) }
interface Props { editing: boolean; onPick: (w: Widget, ...args: Parameters<Act['pick']>) => void; onOpen: (w: Widget) => void; onConfigure: (w: Widget) => void; onCopy: (w: Widget) => void; onRemove: (w: Widget) => void }

export function Grid({ editing, onOpen, onPick, onConfigure, onCopy, onRemove }: Props) {
  const { data, setWidgets } = useApp()
  const { width, containerRef, mounted } = useContainerWidth()
  // On a touch screen only the grip drags, so a finger anywhere else still scrolls the page.
  const touch = useSyncExternalStore(watchPointer, () => coarse.matches)
  const grid = gridFor(width)
  const cols = COLS[grid]
  const cell = (width - GAP * (cols - 1)) / cols
  const rowHeight = Math.round(Math.min(168, Math.max(112, cell)))
  const layout = useMemo<Layout>(() => data.widgets.map((w) => { const [minW, minH] = minSize(w.view, grid); return { i: w.id, ...w[grid], minW, minH, maxH: MAX_ROWS } }), [data.widgets, grid])
  const dragged = useRef(false)
  const [said, setSaid] = useState('')
  const help = useId()

  const saveAndSay = (next: Layout, id: string) => {
    save(next)
    const l = next.find((x) => x.i === id)
    if (l) setSaid(`Column ${l.x + 1}, row ${l.y + 1}. ${l.w} wide, ${l.h} tall.`)
  }
  const removeAndMove = (w: Widget, card: Element) => {
    const cards = [...containerRef.current!.querySelectorAll<HTMLElement>('[data-id]')]
    const next = cards[cards.indexOf(card as HTMLElement) + 1] ?? cards[cards.indexOf(card as HTMLElement) - 1]
    onRemove(w)
    setSaid(`${titleOf(w, data)} removed.`)
    next?.focus()
  }
  const save = (next: Layout) => {
    const boxes = new Map(next.map((l) => [l.i, { x: l.x, y: l.y, w: l.w, h: l.h } satisfies Box]))
    setWidgets((ws) => ws.map((w) => (boxes.has(w.id) ? { ...w, [grid]: boxes.get(w.id)! } : w)))
  }
  const onKey = (e: KeyboardEvent, w: Widget) => {
    if (!editing || e.target !== e.currentTarget) return
    const step = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (e.key === 'Delete') return removeAndMove(w, e.currentTarget)
    if (!step) return
    e.preventDefault()
    const items = verticalCompactor.compact(layout, cols).map((l) => ({ ...l }))
    const item = items.find((l) => l.i === w.id)!
    if (e.shiftKey) {
      const [minW, minH] = minSize(w.view, grid)
      if (item.w + step[0] < minW || item.h + step[1] < minH) return setSaid(`${step[0] ? `${item.w} wide` : `${item.h} tall`} is as small as it goes.`)
      item.w = Math.min(cols - item.x, item.w + step[0])
      item.h = Math.min(MAX_ROWS, item.h + step[1])
      return saveAndSay(verticalCompactor.compact(moveElement(items, item, item.x, item.y, true, false, 'vertical', cols), cols), w.id)
    }
    // Moving down has to clear whatever sits below, or it would float straight back up.
    const below = items.filter((l) => l.i !== item.i && l.y >= item.y + item.h && l.x < item.x + item.w && l.x + l.w > item.x).sort((a, b) => a.y - b.y)[0]
    const above = items.filter((l) => l.i !== item.i && l.y + l.h <= item.y && l.x < item.x + item.w && l.x + l.w > item.x).sort((a, b) => b.y - a.y)[0]
    const y = step[1] > 0 ? item.y + (below?.h ?? 1) : step[1] < 0 ? (above?.y ?? 0) : item.y
    saveAndSay(verticalCompactor.compact(moveElement(items, item, Math.min(cols - item.w, Math.max(0, item.x + step[0])), y, true, false, 'vertical', cols), cols), w.id)
  }

  return (
    <div className="p-px"><div ref={containerRef} className={cn(editing && 'editing', touch && 'touch')}>
      <p className="sr-only" role="status">{said}</p>
      <p id={help} hidden>Arrow keys move it. Hold Shift to resize. Delete removes it.</p>
      {mounted && (
        <GridLayout
          width={width} layout={layout} compactor={verticalCompactor}
          gridConfig={{ cols, rowHeight, margin: [GAP, GAP], containerPadding: [0, 0] }}
          dragConfig={{ enabled: editing, cancel: 'button:not(.grip), a', handle: touch ? '.grip' : undefined, threshold: 4 }}
          resizeConfig={{ enabled: editing, handles: ['se'] }}
          onDragStart={() => { dragged.current = true }}
          onDragStop={(l) => { save(l); setTimeout(() => { dragged.current = false }) }}
          onResizeStop={(l) => save(l)}
        >
          {data.widgets.map((w) => {
            const hero = w.view === 'left'
            const title = titleOf(w, data)
            const small = w[grid].w === 1 || w[grid].h === 1
            return (
              <article key={w.id} data-widget={w.view} data-id={w.id} aria-label={title} tabIndex={editing ? 0 : undefined} role={editing ? 'group' : undefined} aria-describedby={editing ? help : undefined} onKeyDown={(e) => onKey(e, w)}
                onClick={(e) => { if (!editing && !dragged.current && !(e.target as HTMLElement).closest('a, button')) onOpen(w) }}
                className={cn('group flex flex-col shadow-[0_0_0_1px_var(--line)]', hero && 'hero-handle', w[grid].w === 1 ? 'p-4' : 'p-5', !editing && 'cursor-pointer', editing && 'ring-2 ring-inset ring-accent/25')}
                style={hero ? { background: 'var(--hero)', color: 'var(--hero-ink)' } : { background: 'var(--surface)' }}>
                {!editing && !hero && <h2 className={cn('mb-3 shrink-0 text-sm font-semibold leading-tight', w[grid].h === 1 && 'mb-1')}><button type="button" onClick={() => onOpen(w)} className={cn('max-w-full text-left', small ? 'line-clamp-2' : 'truncate')}>{title}</button></h2>}
                {editing && (
                  <div className="z-10 -mr-1.5 -mt-1.5 mb-1 flex shrink-0 items-center justify-end">
                    {touch && <button type="button" tabIndex={-1} aria-hidden className={cn('grip grid size-11 touch-none place-items-center rounded-control', w[grid].w === 1 ? 'mr-auto' : '', hero ? 'bg-white/10' : 'bg-soft text-accent')}><GripVertical size={20} /></button>}
                    {w[grid].w > 1 && <span className="mr-auto min-w-0 truncate pl-1.5 pr-2 text-[13px] font-semibold">{title} <span className={cn('font-normal', hero ? 'opacity-75' : 'text-ink-2')}>{w[grid].w} by {w[grid].h}</span></span>}
                    {([['Customize', Settings2, onConfigure], ['Duplicate', Copy, onCopy], ['Remove', X, onRemove]] as const).filter(([name]) => !touch || w[grid].w > 1 || name === 'Customize').map(([name, Icon, run]) => (
                      <button key={name} type="button" aria-label={`${name} ${title}`} title={name} onClick={(e) => (name === 'Remove' ? removeAndMove(w, e.currentTarget.closest('[data-id]')!) : run(w))} className={cn('grid place-items-center rounded-control', touch ? 'size-11' : 'size-9', hero ? 'hover:bg-white/15' : 'text-ink-2 hover:bg-soft hover:text-ink')}><Icon size={17} /></button>
                    ))}
                  </div>
                )}
                {editing && w[grid].w === 1 && <p className={cn('mb-1 truncate text-xs font-semibold', !hero && 'text-ink-2')}>{title}</p>}
                <div className={cn('min-h-0 flex-1 overflow-clip [overflow-clip-margin:6px]', editing && 'pointer-events-none [&_h2]:hidden')}><ViewBody w={w} act={editing ? undefined : { open: () => onOpen(w), pick: (label, txns) => onPick(w, label, txns) }} /></div>
              </article>
            )
          })}
        </GridLayout>
      )}
    </div></div>
  )
}
