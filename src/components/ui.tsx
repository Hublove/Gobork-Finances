import { cva, type VariantProps } from 'class-variance-authority'
import { clsx, type ClassValue } from 'clsx'
import { X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import { useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { twMerge } from 'tailwind-merge'
import { colorVar, fromCents, toCents } from '../format.ts'

export const cn = (...c: ClassValue[]) => twMerge(clsx(c))

const button = cva('inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[15px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50', {
  variants: {
    look: {
      solid: 'bg-accent text-on-accent hover:opacity-90',
      soft: 'bg-soft text-accent hover:brightness-95 dark:hover:brightness-125',
      line: 'border border-line bg-surface text-ink hover:bg-sunken',
      ghost: 'text-ink-2 hover:bg-soft hover:text-ink',
      bad: 'text-bad hover:bg-bad/10',
    },
    size: { md: '', sm: 'min-h-9 px-3 text-sm', icon: 'size-10 px-0' },
  },
  defaultVariants: { look: 'line', size: 'md' },
})
export const Button = ({ look, size, className, ...p }: ComponentProps<'button'> & VariantProps<typeof button>) => <button type="button" className={cn(button({ look, size }), className)} {...p} />

const field = 'min-h-10 w-full rounded-xl border border-line bg-surface px-3 text-[15px] text-ink placeholder:text-ink-2/70'
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input className={cn(field, className)} {...p} />
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select className={cn(field, 'pr-8', className)} {...p} />
export const Field = ({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) => (
  <label className={cn('block cursor-default', className)}>
    <span className="mb-1.5 block text-sm font-semibold">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-sm text-ink-2">{hint}</span>}
  </label>
)

/** Keeps what is being typed, and reports cents when the box is left. */
export function MoneyInput({ value, onValue, ...p }: Omit<ComponentProps<'input'>, 'value'> & { value: number | null; onValue: (cents: number | null) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <span className="relative block">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-2">$</span>
      <Input inputMode="decimal" className="pl-7" value={text ?? fromCents(value)} onChange={(e) => { setText(e.target.value); onValue(toCents(e.target.value)) }} onBlur={() => setText(null)} {...p} />
    </span>
  )
}

export const Card = ({ className, ...p }: ComponentProps<'section'>) => <section className={cn('rounded-[18px] bg-surface p-5', className)} {...p} />
export const Dot = ({ color }: { color: number | null | undefined }) => <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: colorVar(color) }} />
export const TagPill = ({ children, className }: { children: ReactNode; className?: string }) => <span className={cn('inline-flex items-center whitespace-nowrap rounded-full bg-soft px-2.5 py-0.5 text-[13px] font-medium text-accent', className)}>{children}</span>

/** Pick any number of options. */
export function Chips<T extends string | number>({ options, value, onChange, empty }: { options: { id: T; name: string; color?: number | null }[]; value: T[]; onChange: (v: T[]) => void; empty?: string }) {
  if (!options.length) return <p className="text-sm text-ink-2">{empty}</p>
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.id)
        return (
          <button key={o.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== o.id) : [...value, o.id])}
            className={cn('inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors', on ? 'border-accent bg-soft text-accent' : 'border-line bg-surface text-ink hover:bg-sunken')}>
            {o.color !== undefined && <Dot color={o.color} />}{o.name}
          </button>
        )
      })}
    </div>
  )
}

export function Sheet({ open, onClose, title, description, children, footer }: { open: boolean; onClose: () => void; title: string; description?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-[#06201a]/45" />
        <Dialog.Content {...(description ? {} : { 'aria-describedby': undefined })} className="fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col rounded-t-3xl bg-page outline-none sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[460px] sm:rounded-none sm:rounded-l-3xl">
          <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
            <div>
              <Dialog.Title className="text-xl font-semibold">{title}</Dialog.Title>
              {description && <Dialog.Description className="mt-1 text-[15px] text-ink-2">{description}</Dialog.Description>}
            </div>
            <Dialog.Close asChild><Button look="ghost" size="icon" aria-label="Close"><X size={20} /></Button></Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">{children}</div>
          {footer && <footer className="flex gap-2 border-t border-line px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{footer}</footer>}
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
export const PageTitle = ({ children, aside }: { children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h1 className="text-[28px] font-semibold leading-tight tracking-tight">{children}</h1>{aside}</div>
)
