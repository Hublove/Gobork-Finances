import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { toast } from 'sonner'
import { toAccount, type Account } from '../shared/accounts.ts'
import { localToday } from '../shared/dates.ts'
import { findRenewals } from '../shared/renewals.ts'
import type { Category, Change, ImportOptions, ImportPreview, Plan, Renewal, RenewalMark, Rule, RuleResult, Snapshot, Tag, Widget } from '../shared/types.ts'

type Mode = 'real' | 'sample'
/** A bank file someone is looking over. It lives here so that opening another page doesn't lose it. */
export interface PendingFile { inboxId?: string; options: ImportOptions; preview: ImportPreview | null; error: string }
/** The snapshot, with its accounts turned back into debit and credit accounts. */
export type AppData = Omit<Snapshot, 'accounts'> & { accounts: Account[] }
/** Things that save by themselves as they are edited. */
interface Drafts { widgets: Widget[]; plan: Plan }
type Next<T> = T | ((now: T) => T)
interface AppState {
  data: AppData
  today: string
  renewals: Renewal[]
  mode: Mode
  setMode: (m: Mode) => void
  category: (id: string) => Category | undefined
  tag: (id: number) => Tag | undefined
  call: <T>(method: string, path: string, body?: unknown) => Promise<T>
  /** Sends a change, then reloads. Shows what went wrong and returns null if it wasn't saved. */
  change: <T>(method: string, path: string, body?: unknown) => Promise<T | null>
  /** Reloads quietly, and keeps what is on screen if the server can't be reached. */
  refresh: () => Promise<void>
  setWidgets: (next: Next<Widget[]>) => void
  setPlan: (next: Next<Plan>) => void
  planSaving: 'saved' | 'saving' | 'failed'
  files: PendingFile[]
  setFiles: Dispatch<SetStateAction<PendingFile[]>>
  saveRule: (rule: Omit<Rule, 'id'> & { id?: number }) => Promise<boolean>
  deleteRule: (id: number) => Promise<void>
  undo: (id: number) => Promise<void>
  /** Says what a change did, with a way back. */
  offerUndo: (c: Change | null | undefined) => void
  markRenewal: (r: { key: string; name: string }, status: RenewalMark['status'] | null, cadence?: RenewalMark['cadence']) => Promise<boolean>
}
const Ctx = createContext<AppState | null>(null)
export const useApp = () => useContext(Ctx)!
const UNDO = 10_000

export function Provider({ children, loading }: { children: ReactNode; loading: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(() => (sessionStorage.getItem('mode') === 'sample' ? 'sample' : 'real'))
  const [data, setData] = useState<AppData | null>(null)
  const [error, setError] = useState('')
  const [trying, setTrying] = useState(false)
  const [today, setToday] = useState(localToday)
  const [files, setFiles] = useState<PendingFile[]>([])
  const [planSaving, setPlanSaving] = useState<AppState['planSaving']>('saved')
  const queue = useRef(Promise.resolve())
  const now = useRef<Drafts | null>(null)
  /** Edits the server doesn't have yet. */
  const unsaved = useRef<Partial<Drafts>>({})
  const planTimer = useRef(0)
  const edits = useRef(0)

  const call = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
    let res: Response
    const text = body === undefined ? undefined : JSON.stringify(body)
    try {
      res = await fetch(`/api${path}`, {
        method, headers: { 'x-finances': mode, ...(text === undefined ? {} : { 'content-type': 'application/json' }) }, body: text,
        // Lets the last edit finish saving while the tab is being closed.
        keepalive: document.visibilityState === 'hidden' && !!text && text.length < 60_000,
      })
    } catch {
      throw new Error("Can't reach your server. Check that it's on and that Tailscale is connected.")
    }
    const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null
    if (!res.ok || json === null) throw new Error(json?.error ?? 'The server had a problem. Try again.')
    return json
  }, [mode])

  const load = useCallback(async () => {
    const at = edits.current
    const fresh = await call<Snapshot>('GET', '/snapshot')
    const next = { ...fresh, accounts: fresh.accounts.map(toAccount), ...unsaved.current }
    // An edit made while this was on its way is newer than what came back.
    if (edits.current !== at && now.current) Object.assign(next, now.current)
    now.current = { widgets: next.widgets, plan: next.plan }
    setData(next)
    setError('')
  }, [call])
  const refresh = useCallback(() => queue.current.then(load).catch(() => {}), [load])
  useEffect(() => { load().catch((e: Error) => setError(e.message)) }, [load])

  const send = useCallback((key: keyof Drafts) => {
    // One at a time, so a slow save can't land on top of a newer one.
    queue.current = queue.current.then(async () => {
      const value = unsaved.current[key]
      if (value === undefined) return
      try {
        await call('PUT', `/${key}`, value)
        if (unsaved.current[key] === value) { delete unsaved.current[key]; if (key === 'plan') setPlanSaving('saved') }
      } catch (e) {
        if (key === 'plan') setPlanSaving('failed')
        toast.error(`${key === 'plan' ? 'Your plan' : 'Your layout'} isn't saved yet. ${(e as Error).message}`, { id: `unsaved-${key}`, duration: Infinity, action: { label: 'Try again', onClick: () => send(key) } })
      }
    })
  }, [call])
  const draft = useCallback(<K extends keyof Drafts>(key: K, next: Next<Drafts[K]>) => {
    const value = typeof next === 'function' ? next(now.current![key]) : next
    now.current = { ...now.current!, [key]: value }
    edits.current++
    unsaved.current = { ...unsaved.current, [key]: value }
    setData((d) => d && { ...d, [key]: value })
  }, [])
  const setWidgets = useCallback((next: Next<Widget[]>) => { draft('widgets', next); send('widgets') }, [draft, send])
  const sendPlanNow = useCallback(() => { clearTimeout(planTimer.current); if (unsaved.current.plan) send('plan') }, [send])
  const setPlan = useCallback((next: Next<Plan>) => {
    draft('plan', next)
    setPlanSaving('saving')
    clearTimeout(planTimer.current)
    planTimer.current = window.setTimeout(sendPlanNow, 600)
  }, [draft, sendPlanNow])

  // A tab left open overnight should wake up on the right day.
  useEffect(() => {
    const wake = () => { if (document.visibilityState === 'visible') setToday(localToday()) }
    // Files from the folder arrive without anyone touching this page.
    const back = () => { wake(); if (document.visibilityState === 'visible') void refresh(); else sendPlanNow() }
    document.addEventListener('visibilitychange', back)
    const timer = setInterval(wake, 60_000)
    return () => { document.removeEventListener('visibilitychange', back); clearInterval(timer) }
  }, [refresh, sendPlanNow])

  const change = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T | null> => {
    let result: T
    try { result = await call<T>(method, path, body) } catch (e) { toast.error((e as Error).message); return null }
    await queue.current
    // The change is saved by now, so a failed reload must not look like a failed save.
    try { await load() } catch { toast.warning("Saved, but this page couldn't update. Check that Tailscale is connected.", { id: 'stale', duration: UNDO, action: { label: 'Update', onClick: () => void load().catch((e: Error) => toast.error(e.message)) } }) }
    return result
  }, [call, load])

  const undo = useCallback(async (id: number) => {
    const r = await change<{ message: string }>('POST', `/undo/${id}`)
    if (r) toast.success(r.message)
  }, [change])
  const offerUndo = useCallback((c: Change | null | undefined) => { if (c) toast.success(`${c.summary}.`, { duration: UNDO, action: { label: 'Undo', onClick: () => void undo(c.id) } }) }, [undo])

  const report = (r: RuleResult | null, what: string) => {
    if (!r) return false
    const parts = [`${r.updated} updated`, ...(r.toCheck ? [`${r.toCheck} to check`] : [])]
    toast.success(`${what} ${parts.join(', ')}.`, { duration: UNDO, action: { label: 'Undo', onClick: () => void undo(r.change.id) } })
    return true
  }

  const setMode = (m: Mode) => {
    if (m === mode) return
    sendPlanNow()
    sessionStorage.setItem('mode', m)
    setData(null)
    setFiles([])
    // Anything still on its way belongs to the data being left, so let it land first.
    void queue.current.then(() => { unsaved.current = {}; setPlanSaving('saved'); setModeState(m) })
  }
  const renewals = useMemo(() => (data ? findRenewals(data.transactions, data.renewals, today, data.plan) : []), [data, today])

  const markRenewal: AppState['markRenewal'] = async ({ key, name }, status, cadence = null) => {
    const before = data?.renewals.find((m) => m.key === key)
    if (!(await change('PUT', '/renewals', { key, status, cadence, at: today }))) return false
    const did = status === 'cancelled' ? `${name} marked as cancelled` : status === 'ignored' ? `${name} is no longer tracked` : status === 'keep' ? `Tracking ${name}` : `${name} is back`
    toast.success(`${did}.`, { duration: UNDO, action: { label: 'Undo', onClick: () => void change('PUT', '/renewals', before ?? { key, status: null }) } })
    return true
  }

  const again = async () => { setTrying(true); await load().catch((e: Error) => setError(e.message)); setTrying(false) }
  if (error && !data) return <main className="mx-auto max-w-md p-8 pt-24"><h1 className="text-2xl font-semibold">Your server isn't answering</h1><p className="mt-2 text-ink-2" role="status">{trying ? 'Trying again…' : error}</p><button type="button" disabled={trying} className="mt-5 min-h-11  bg-accent px-5 font-semibold text-on-accent disabled:opacity-60" onClick={() => void again()}>{trying ? 'Trying…' : 'Try again'}</button></main>
  if (!data) return loading
  return (
    <Ctx.Provider value={{
      data, today, renewals, mode, setMode, call, change, refresh, setWidgets, setPlan, planSaving, files, setFiles, undo, offerUndo, markRenewal,
      category: (id) => data.categories.find((c) => c.id === id),
      tag: (id) => data.tags.find((t) => t.id === id),
      saveRule: async (rule) => report(await change<RuleResult>(rule.id ? 'PUT' : 'POST', rule.id ? `/rules/${rule.id}` : '/rules', rule), 'Rule saved.'),
      deleteRule: async (id) => { report(await change<RuleResult>('DELETE', `/rules/${id}`), 'Rule deleted.') },
    }}>
      {children}
    </Ctx.Provider>
  )
}
