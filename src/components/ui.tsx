import { cva, type VariantProps } from 'class-variance-authority'
import { clsx, type ClassValue } from 'clsx'
import { Check, Sparkles, X, type LucideIcon } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { twMerge } from 'tailwind-merge'
import { colorVar, fromCents, toCents } from '../format.ts'
import { useBackCloses } from '../history.ts'

export const cn = (...c: ClassValue[]) => twMerge(clsx(c))

const button = cva('inline-flex min-h-10 pointer-coarse:min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-control px-3.5 text-[15px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50', {
  variants: {
    look: {
      solid: 'bg-accent text-on-accent hover:opacity-90',
      soft: 'border border-accent/35 bg-surface text-accent hover:bg-soft',
      line: 'border border-edge bg-surface text-ink hover:bg-sunken',
      ghost: 'text-ink-2 hover:bg-sunken hover:text-ink',
      bad: 'text-bad hover:bg-bad/10',
    },
    size: { md: '', sm: 'min-h-9 min-w-9 px-3 text-sm pointer-coarse:min-w-11', icon: 'size-10 px-0 pointer-coarse:size-11' },
  },
  defaultVariants: { look: 'line', size: 'md' },
})
export const Button = ({ look, size, className, ...p }: ComponentProps<'button'> & VariantProps<typeof button>) => <button type="button" className={cn(button({ look, size }), className)} {...p} />

// 16px on touch screens, because an iPhone zooms the page in on anything smaller.
const field = 'min-h-10 w-full rounded-control border border-edge bg-surface px-3 text-[15px] text-ink placeholder:text-ink-2 aria-invalid:border-bad pointer-coarse:min-h-11 pointer-coarse:text-base'
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(field, className)} {...p} />
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select className={cn(field, 'pr-8', className)} {...p} />
export const Field = ({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) => (
  <label className={cn('block cursor-default', className)}>
    <span className="mb-1.5 block text-sm font-semibold">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-sm text-ink-2">{hint}</span>}
  </label>
)

/** A box that keeps what was typed when it isn't a number, says so, and reports only real values. */
export function NumberInput({ value, format, parse, onValue, wrong, prefix, className, ...p }: Omit<ComponentProps<'input'>, 'value' | 'prefix'> & {
  value: number | null; format: (n: number | null) => string; parse: (s: string) => number | null; onValue: (n: number | null) => void; wrong: string; prefix?: string
}) {
  const [text, setText] = useState<string | null>(null)
  const [left, setLeft] = useState(false)
  const id = useId()
  const bad = text !== null && text.trim() !== '' && parse(text) === null
  return (
    <span className="block">
      <span className="relative block">
        {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2">{prefix}</span>}
        <Input inputMode="decimal" className={cn(prefix && 'pl-7', className)} value={text ?? format(value)} aria-invalid={bad} aria-describedby={bad && left ? id : undefined}
          onChange={(e) => { const t = e.target.value; setText(t); setLeft(false); const n = parse(t); if (n !== null || t.trim() === '') onValue(n) }}
          onBlur={() => { setLeft(true); if (!bad) setText(null) }} {...p} />
      </span>
      {bad && left && <span id={id} role="alert" className="mt-1 block text-sm font-medium text-bad">{wrong}</span>}
    </span>
  )
}
export const MoneyInput = (p: Omit<ComponentProps<typeof NumberInput>, 'format' | 'parse' | 'wrong' | 'prefix'>) => <NumberInput prefix="$" format={fromCents} parse={toCents} wrong="Not saved. Use numbers only, like 900 or 12.50." {...p} />
/** Before saving a panel: takes you to a box that still has a mistake in it, if there is one. */
export function hasMistake(button: HTMLElement): boolean {
  const box = button.closest('[role=dialog]')?.querySelector<HTMLElement>('[aria-invalid=true]')
  box?.focus()
  return !!box
}

export const Card = ({ className, ...p }: ComponentProps<'section'>) => <section className={cn('rounded-card border border-line bg-surface p-5', className)} {...p} />
export const Dot = ({ color }: { color: number | null | undefined }) => <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-[1px]" style={{ background: colorVar(color) }} />
/** What a colour means. See the list in index.css. */
export const TONES = { note: 'bg-sunken text-ink-2', good: 'bg-good-soft text-good', ask: 'bg-accent text-on-accent', auto: 'bg-sage text-sage-ink', caution: 'bg-flag text-flag-ink', stop: 'bg-bad-soft text-bad' }
export type Tone = keyof typeof TONES
export const Flag = ({ children, tone = 'note' }: { children: ReactNode; tone?: Tone }) => <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-control px-1.5 py-0.5 text-xs font-semibold', TONES[tone])}>{children}</span>
export const Sign = ({ icon: Icon, tone }: { icon: LucideIcon; tone: Tone }) => <span aria-hidden className={cn('grid size-7 shrink-0 place-items-center rounded-control', TONES[tone])}><Icon size={16} /></span>
/** A tag. `auto` marks one that a rule added. */
export const TagPill = ({ children, auto }: { children: ReactNode; auto?: boolean }) => <span title={auto ? 'Added by a rule' : undefined} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-control border px-1.5 text-[13px] leading-5', auto ? 'border-transparent bg-sage text-sage-ink' : 'border-edge bg-surface text-ink-2')}>{auto && <Sparkles size={11} aria-label="Added by a rule" />}{children}</span>

/** Pick any number of options, or just one with `single`. */
export function Chips<T extends string | number>({ options, value, onChange, empty, single, label }: { single?: boolean; label?: string; options: { id: T; name: string; color?: number | null }[]; value: T[]; onChange: (v: T[]) => void; empty?: string }) {
  if (!options.length) return <p className="text-sm text-ink-2">{empty}</p>
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((o) => {
        const on = value.includes(o.id)
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => onChange(single ? [o.id] : on ? value.filter((v) => v !== o.id) : [...value, o.id])}
            className={cn('inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-2 rounded-control border px-3 text-sm font-medium transition-colors', on ? (single ? 'border-accent bg-accent text-on-accent' : 'border-accent bg-soft text-accent') : 'border-edge bg-surface text-ink hover:bg-sunken')}>
            {on && single && <Check size={16} />}{o.name}
          </button>
        )
      })}
    </div>
  )
}

/** `edited` makes closing it any way but Save or Cancel ask first. */
export function Sheet({ open, onClose, title, description, children, footer, edited = false }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; footer?: ReactNode; edited?: boolean }) {
  const [asking, setAsking] = useState(false)
  const leave = () => { if (edited) setAsking(true); else onClose() }
  useBackCloses(open, leave)
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && leave()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-(--scrim)" />
        <Dialog.Content onInteractOutside={(e) => { if ((e.detail.originalEvent.target as Element | null)?.closest?.('[data-sonner-toaster]')) e.preventDefault() }} {...(description ? {} : { 'aria-describedby': undefined })} className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col border-t border-line bg-page outline-none sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[460px] sm:rounded-none sm:border-l sm:border-line">
          <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
            <div className="min-w-0">
              <Dialog.Title className="text-[17px] font-semibold">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-[15px] text-ink-2">{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><Button look="ghost" size="icon" aria-label="Close"><X size={20} /></Button></Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">{children}</div>
          {(footer || asking) && <footer className="border-t border-line px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {asking && edited ? <div role="alert"><p className="mb-3 font-semibold">Leave without saving your changes?</p><div className="flex gap-2"><Button autoFocus look="solid" className="flex-1" onClick={() => setAsking(false)}>Keep editing</Button><Button look="bad" onClick={onClose}>Discard</Button></div></div>
              : <div className="flex gap-2">{footer}</div>}
          </footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** The space a component actually has, so it can show as much as fits. */
export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}
/** True once someone has moved between pages. The first page shouldn't grab the focus. */
export const moved = { yet: false }
/** The name of the page. Moving to it lands here, so a screen reader says where you are. */
export function PageTitle({ children, aside, sub }: { children: ReactNode; aside?: ReactNode; sub?: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (moved.yet) ref.current?.focus({ preventScroll: true }) }, [])
  return <div className="rule-b mb-5 flex min-h-10 flex-wrap items-center justify-between gap-3 pb-4"><div><h1 ref={ref} tabIndex={-1} className="text-2xl font-semibold leading-tight tracking-tight outline-none">{children}</h1>{sub && <p className="text-[15px] text-ink-2">{sub}</p>}</div>{aside}</div>
}
/** The main figure of a page, in a plain strip with whatever explains it beside it. */
export const Summary = ({ value, label, bad, more }: { value: ReactNode; label: ReactNode; bad?: boolean; more?: { value: ReactNode; label: ReactNode }[] }) => (
  <dl className="mb-6 rounded-card border border-line bg-surface py-4 max-sm:grid max-sm:grid-cols-2 max-sm:gap-y-3 sm:flex sm:flex-wrap sm:rules-x">
    <div className="flex flex-col-reverse justify-end px-5 max-sm:col-span-2 sm:pr-10"><dt className="mt-1 text-[15px] text-ink-2">{label}</dt><dd className={cn('text-[34px] font-semibold leading-none tracking-tight', bad && 'text-bad')}>{value}</dd></div>
    {more?.map((m, i) => <div key={i} className="flex flex-col-reverse justify-end px-5 max-sm:border-t max-sm:border-line max-sm:pt-3 sm:pr-10"><dt className="mt-1 text-[15px] text-ink-2">{m.label}</dt><dd className="text-xl font-semibold leading-[34px] tracking-tight">{m.value}</dd></div>)}
  </dl>
)
