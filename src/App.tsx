import { ChartNoAxesColumn, FileUp, Receipt, RefreshCw, Target, Wallet } from 'lucide-react'
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { renewalAlerts } from '../shared/renewals.ts'
import { Button, cn, moved } from './components/ui.tsx'
import { Dashboard } from './pages/Dashboard.tsx'
import { Provider, useApp } from './state.tsx'

// The dashboard loads first. The other pages follow once it is on screen, so opening them is still instant.
const files = {
  purchases: () => import('./pages/Purchases.tsx'), renewals: () => import('./pages/Renewals.tsx'), sorting: () => import('./pages/Sorting.tsx'),
  plan: () => import('./pages/Plan.tsx'), import: () => import('./pages/Import.tsx'),
}
const Purchases = lazy(() => files.purchases().then((m) => ({ default: m.Purchases })))
const Renewals = lazy(() => files.renewals().then((m) => ({ default: m.Renewals })))
const Sorting = lazy(() => files.sorting().then((m) => ({ default: m.Sorting })))
const Plan = lazy(() => files.plan().then((m) => ({ default: m.Plan })))
const Import = lazy(() => files.import().then((m) => ({ default: m.Import })))

/** A page can fail to load when the connection drops, or when the app was updated while this tab was open. */
class LoadCheck extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError = () => ({ failed: true })
  override render() {
    if (!this.state.failed) return this.props.children
    return <div className="rounded-[18px] bg-surface p-10 text-center"><h1 className="text-xl font-semibold">This page didn't load</h1><p className="mt-1 text-ink-2">Check that Tailscale is connected, then reload.</p><Button look="solid" className="mt-5" onClick={() => location.reload()}>Reload</Button></div>
  }
}

const PAGES = [
  { id: 'dashboard', name: 'Dashboard', short: 'Home', icon: ChartNoAxesColumn, page: Dashboard },
  { id: 'purchases', name: 'Purchases', short: 'Purchases', icon: Receipt, page: Purchases },
  { id: 'renewals', name: 'Renewals', short: 'Renewals', icon: RefreshCw, page: Renewals },
  { id: 'sorting', name: 'Budgets and rules', short: 'Budgets', icon: Target, page: Sorting },
  { id: 'plan', name: 'Plan', short: 'Plan', icon: Wallet, page: Plan },
  { id: 'import', name: 'Import', short: 'Import', icon: FileUp, page: Import },
] as const
type PageId = (typeof PAGES)[number]['id']
/** Anything after a slash is a place on that page, such as #plan/worth. */
const fromHash = (): PageId => PAGES.find((p) => p.id === location.hash.slice(1).split('/')[0])?.id ?? 'dashboard'

function Welcome() {
  const { data, setMode } = useApp()
  const waiting = data.inbox?.waiting.length ?? 0
  return (
    <div className="mx-auto max-w-2xl rounded-[28px] p-8 sm:p-12" style={{ background: 'var(--hero)', color: 'var(--hero-ink)' }}>
      <h1 className="text-[clamp(2.2rem,7vw,3.6rem)] font-semibold leading-[1.02] tracking-[-0.035em]" style={{ color: 'var(--mint)' }}>See where your money goes.</h1>
      <ol className="mt-7 space-y-3 text-lg font-medium"><li>1. Download a CSV from each bank.</li><li>2. Drop them in here.</li><li>3. Add your pay.</li></ol>
      <div className="mt-8 flex flex-wrap gap-2"><a href="#import" className="inline-flex min-h-11 items-center rounded-full bg-(--mint) px-5 font-semibold text-(--mint-ink)">{waiting ? `Check ${waiting} waiting ${waiting === 1 ? 'file' : 'files'}` : 'Import my files'}</a><button type="button" className="min-h-11 rounded-full px-5 font-semibold hover:bg-white/10" onClick={() => setMode('sample')}>Look around with sample data</button></div>
    </div>
  )
}

function Shell() {
  const { data, mode, setMode, renewals, today } = useApp()
  const [page, setPage] = useState(fromHash)
  useEffect(() => { const go = () => { setPage(fromHash()); window.scrollTo(0, 0); moved.yet = true }; window.addEventListener('hashchange', go); return () => window.removeEventListener('hashchange', go) }, [])
  useEffect(() => { document.title = `${PAGES.find((p) => p.id === page)!.name} · Finances` }, [page])
  useEffect(() => { const t = setTimeout(() => { for (const get of Object.values(files)) get().catch(() => {}) }, 1500); return () => clearTimeout(t) }, [])
  const badges: Partial<Record<PageId, number>> = { renewals: renewalAlerts(renewals, data.dismissedAlerts, today).length, sorting: data.suggestions.length, import: data.inbox?.waiting.length }
  const Page = PAGES.find((p) => p.id === page)!.page
  const empty = page === 'dashboard' && !data.transactions.length
  return (
    <>
      {mode === 'sample' && <div className="flex min-h-11 flex-wrap items-center justify-center gap-x-4 bg-soft px-4 py-1 text-[15px] font-medium text-accent">Sample data. None of this is yours.<Button size="sm" look="ghost" className="text-accent underline underline-offset-4" onClick={() => setMode('real')}>Go to my data</Button></div>}
      <div className="mx-auto max-w-[1440px] px-4 pb-28 pt-4 md:px-7 md:pb-12">
        <nav aria-label="Pages" className="z-30 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:border-t max-md:border-line max-md:bg-surface max-md:pb-[env(safe-area-inset-bottom)] md:mb-7">
          <ul className="flex max-md:justify-around md:gap-1">
            {PAGES.map(({ id, name, short, icon: Icon }) => (
              <li key={id} className={cn('max-md:flex-1', id === 'import' && 'md:ml-auto')}>
                <a href={`#${id}`} aria-current={page === id ? 'page' : undefined} className={cn('relative flex items-center gap-2 font-medium transition-colors max-md:min-h-14 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:text-[11px] md:min-h-10 md:rounded-full md:px-3 lg:px-4 md:text-[15px]', page === id ? 'text-accent md:bg-soft' : 'text-ink-2 hover:text-ink')}>
                  <Icon size={19} /><span className="lg:hidden">{short}</span><span className="max-lg:hidden">{name}</span>
                  {!!badges[id] && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-xs font-semibold text-on-accent max-md:absolute max-md:left-1/2 max-md:top-0.5 max-md:ml-2" aria-label={`${badges[id]} waiting`}>{badges[id]}</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main><LoadCheck key={page}><Suspense fallback={<p className="p-10 text-center text-ink-2">Loading…</p>}>{empty ? <Welcome /> : <Page />}</Suspense></LoadCheck></main>
      </div>
    </>
  )
}

export const App = () => <Provider loading={<p className="p-10 text-center text-ink-2">Opening your finances…</p>}><Shell /></Provider>
