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
    return <div className="rounded-card border border-line bg-surface p-10 text-center"><h1 className="text-[17px] font-semibold">This page didn't load</h1><p className="mt-1 text-ink-2">Check that Tailscale is connected, then reload.</p><Button look="solid" className="mt-5" onClick={() => location.reload()}>Reload</Button></div>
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
    <div className="mx-auto max-w-2xl rounded-card p-7 sm:p-10" style={{ background: 'var(--hero)', color: 'var(--hero-ink)' }}>
      <h1 className="text-[clamp(1.75rem,5vw,2.5rem)] font-semibold leading-[1.1] tracking-[-0.025em]">See where your money goes.</h1>
      <ol className="mt-6 space-y-2 text-[17px]"><li>1. Download a CSV from each bank.</li><li>2. Drop them in here.</li><li>3. Add your pay.</li></ol>
      <div className="mt-8 flex flex-wrap gap-2"><a href="#import" className="inline-flex min-h-11 items-center rounded-control bg-(--hero-ink) px-5 font-semibold text-(--hero)">{waiting ? `Check ${waiting} waiting ${waiting === 1 ? 'file' : 'files'}` : 'Import my files'}</a><button type="button" className="min-h-11 rounded-control px-5 font-semibold hover:bg-white/10" onClick={() => setMode('sample')}>Look around with sample data</button></div>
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
      {mode === 'sample' && <div className="flex min-h-11 flex-wrap items-center justify-center gap-x-4 border-b border-line bg-flag px-4 text-sm font-medium text-flag-ink">Sample data. None of this is yours.<Button size="sm" look="ghost" className="text-flag-ink underline underline-offset-4 hover:bg-transparent hover:text-flag-ink" onClick={() => setMode('real')}>Go to my data</Button></div>}
      <div className="lg:flex">
        {/* A bar along the bottom on a phone, across the top on a tablet, down the side on a computer. */}
        <nav aria-label="Pages" className="z-30 border-line bg-surface max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:border-t max-md:pb-[env(safe-area-inset-bottom)] md:max-lg:border-b md:max-lg:px-5 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:border-r lg:p-3">
          <p className="px-3 pb-5 pt-3 text-[17px] font-semibold tracking-tight max-lg:hidden">Finances</p>
          <ul className="flex max-md:justify-around lg:flex-col lg:gap-0.5">
            {PAGES.map(({ id, name, short, icon: Icon }) => (
              <li key={id} className={cn('max-md:flex-1', id === 'import' && 'md:max-lg:ml-auto lg:mt-3 lg:border-t lg:border-line lg:pt-3')}>
                <a href={`#${id}`} aria-current={page === id ? 'page' : undefined} className={cn('relative flex items-center gap-2 font-medium transition-colors max-md:min-h-14 max-md:flex-col max-md:justify-center max-md:gap-1 max-md:text-[11px] md:max-lg:min-h-12 md:max-lg:border-b-2 md:px-3 md:text-[15px] lg:min-h-10 lg:gap-3 lg:rounded-control', page === id ? 'text-accent md:max-lg:border-accent lg:bg-soft' : 'text-ink-2 hover:text-ink md:max-lg:border-transparent lg:hover:bg-sunken')}>
                  <Icon size={19} /><span className="lg:hidden">{short}</span><span className="whitespace-nowrap max-lg:hidden">{name}</span>
                  {!!badges[id] && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-control bg-accent px-1 text-[11px] font-semibold text-on-accent max-md:absolute max-md:left-1/2 max-md:top-1 max-md:ml-2.5 lg:ml-auto" aria-label={`${badges[id]} waiting`}>{badges[id]}</span>}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main className="mx-auto w-full min-w-0 max-w-[1280px] px-4 pb-28 pt-5 md:px-7 md:pb-12 md:pt-6"><LoadCheck key={page}><Suspense fallback={<p className="p-10 text-center text-ink-2">Loading…</p>}>{empty ? <Welcome /> : <Page />}</Suspense></LoadCheck></main>
      </div>
    </>
  )
}

export const App = () => <Provider loading={<p className="p-10 text-center text-ink-2">Opening your finances…</p>}><Shell /></Provider>
