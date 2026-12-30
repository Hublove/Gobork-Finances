import { useEffect, useRef } from 'react'

/**
 * Lets the phone's Back button close what is open instead of leaving the page.
 * Each open panel gets one step in the browser's history. The steps are matched up a moment later,
 * so one panel replacing another doesn't bounce back and forth.
 */
const open: { close: () => void }[] = []
const depth = () => (history.state as { panels?: number } | null)?.panels ?? 0
let timer = 0
let stepping = false

function match() {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (stepping) return
    const extra = depth() - open.length
    if (extra > 0) { stepping = true; history.go(-extra); return }
    for (let n = depth() + 1; n <= open.length; n++) history.pushState({ panels: n }, '')
  }, 60)
}
// After a reload nothing is open yet.
if (depth()) history.replaceState(null, '')
window.addEventListener('popstate', () => {
  if (stepping) { stepping = false; match(); return }
  // Coming back to a page that had a panel open when it was left. The panel is gone, so this is just the page.
  if (depth() > open.length) { history.replaceState(null, ''); return }
  for (const p of open.slice(depth()).reverse()) p.close()
  // A panel may refuse, to ask about unsaved edits. Then it needs its step back.
  match()
})

export function useBackCloses(isOpen: boolean, close: () => void) {
  const latest = useRef(close)
  useEffect(() => { latest.current = close })
  useEffect(() => {
    if (!isOpen) return
    const me = { close: () => latest.current() }
    open.push(me)
    match()
    return () => { open.splice(open.indexOf(me), 1); match() }
  }, [isOpen])
}
