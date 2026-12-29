import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { localToday } from '../shared/dates.ts'
import { findRenewals } from '../shared/renewals.ts'
import type { Category, Renewal, RenewalMark, Rule, RuleResult, Snapshot, Tag, Widget } from '../shared/types.ts'

type Mode = 'real' | 'sample'
interface AppState {
  data: Snapshot
  today: string
  renewals: Renewal[]
  mode: Mode
  setMode: (m: Mode) => void
  category: (id: string) => Category | undefined
  tag: (id: number) => Tag | undefined
  call: <T>(method: string, path: string, body?: unknown) => Promise<T>
  /** Sends a change, then reloads. Shows what went wrong and returns null if it failed. */
  change: <T>(method: string, path: string, body?: unknown) => Promise<T | null>
  refresh: () => Promise<void>
  setWidgets: (next: Widget[] | ((w: Widget[]) => Widget[])) => void
  saveRule: (rule: Omit<Rule, 'id'> & { id?: number }) => Promise<boolean>
  deleteRule: (id: number) => Promise<void>
  undo: (id: number) => Promise<void>
  markRenewal: (key: string, status: RenewalMark['status'] | null, cadence?: RenewalMark['cadence']) => Promise<unknown>
}
const Ctx = createContext<AppState | null>(null)
export const useApp = () => useContext(Ctx)!

export function Provider({ children, loading }: { children: ReactNode; loading: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(() => (sessionStorage.getItem('mode') === 'sample' ? 'sample' : 'real'))
  const [data, setData] = useState<Snapshot | null>(null)
  const [error, setError] = useState('')
  const [today, setToday] = useState(localToday)
  const queue = useRef(Promise.resolve())
  const widgets = useRef<Widget[]>([])

  const call = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
    let res: Response
    try {
      res = await fetch(`/api${path}`, { method, headers: { 'x-finances': mode, ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) })
    } catch {
      throw new Error("Can't reach your server. Check that it's on and that Tailscale is connected.")
    }
    const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null
    if (!res.ok || json === null) throw new Error(json?.error ?? 'The server had a problem. Try again.')
    return json
  }, [mode])

  const load = useCallback(async () => {
    const next = await call<Snapshot>('GET', '/snapshot')
    widgets.current = next.widgets
    setData(next)
    setError('')
  }, [call])
  /** A quiet reload. If the server is out of reach, what is on screen stays. */
  const refresh = useCallback(() => queue.current.then(load).catch(() => {}), [load])
  useEffect(() => { load().catch((e: Error) => setError(e.message)) }, [load])
  // A tab left open overnight should wake up on the right day.
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') setToday(localToday()) }
    // Files from the folder arrive without anyone touching this page.
    const back = () => { wake(); if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', back)
    const timer = setInterval(wake, 60_000)
    return () => { document.removeEventListener('visibilitychange', back); clearInterval(timer) }
  }, [refresh])

  const change = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T | null> => {
    try {
      const result = await call<T>(method, path, body)
      await queue.current
      await load()
      return result
    } catch (e) {
      toast.error((e as Error).message)
      return null
    }
  }, [call, load])

  const setWidgets = useCallback((next: Widget[] | ((w: Widget[]) => Widget[])) => {
    const value = typeof next === 'function' ? next(widgets.current) : next
    widgets.current = value
    setData((d) => d && { ...d, widgets: value })
    // One at a time, so a slow save can't land on top of a newer one.
    queue.current = queue.current.then(() => call('PUT', '/widgets', value)).then(() => {}, (e: Error) => { toast.error(`Your layout wasn't saved. ${e.message}`) })
  }, [call])

  const undo = useCallback(async (id: number) => {
    const r = await change<{ message: string }>('POST', `/undo/${id}`)
    if (r) toast.success(r.message)
  }, [change])

  const report = useCallback(async (r: RuleResult | null, what: string) => {
    if (!r) return false
    const { lastChange } = await call<Snapshot>('GET', '/snapshot')
    const parts = [`${r.updated} updated`, ...(r.toCheck ? [`${r.toCheck} to check`] : [])]
    toast.success(`${what} ${parts.join(', ')}.`, { duration: 10_000, action: lastChange ? { label: 'Undo', onClick: () => void undo(lastChange.id) } : undefined })
    return true
  }, [call, undo])

  const setMode = (m: Mode) => { sessionStorage.setItem('mode', m); setData(null); setModeState(m) }
  const renewals = useMemo(() => (data ? findRenewals(data.transactions, data.renewals, today) : []), [data, today])

  if (error && !data) return <main className="mx-auto max-w-md p-8 pt-24"><h1 className="text-2xl font-semibold">Your server isn't answering</h1><p className="mt-2 text-ink-2">{error}</p><button className="mt-5 rounded-full bg-accent px-5 py-2.5 font-semibold text-on-accent" onClick={() => void load().catch((e: Error) => setError(e.message))}>Try again</button></main>
  if (!data) return loading
  return (
    <Ctx.Provider value={{
      data, today, renewals, mode, setMode, call, change, refresh, setWidgets, undo,
      category: (id) => data.categories.find((c) => c.id === id),
      tag: (id) => data.tags.find((t) => t.id === id),
      saveRule: async (rule) => report(await change<RuleResult>(rule.id ? 'PUT' : 'POST', rule.id ? `/rules/${rule.id}` : '/rules', rule), 'Rule saved.'),
      deleteRule: async (id) => { await report(await change<RuleResult>('DELETE', `/rules/${id}`), 'Rule deleted.') },
      markRenewal: (key, status, cadence = null) => change('PUT', '/renewals', { key, status, cadence, at: today }),
    }}>
      {children}
    </Ctx.Provider>
  )
}
