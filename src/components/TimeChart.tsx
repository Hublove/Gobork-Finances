import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, XAxis, YAxis } from 'recharts'

export const AXIS = { left: 48, bottom: 22 }
/** Only draws. The parts you can tap, and what a screen reader hears, sit on top in TimeView. */
export default function TimeChart({ rows, tiny, side, label, value, latest }: { rows: { start: string; value: number }[]; tiny: boolean; side: boolean; label: (d: string) => string; value: (v: number) => string; latest: boolean }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={rows} margin={{ top: 6, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
        {!tiny && <CartesianGrid vertical={false} stroke="var(--line)" />}
        <XAxis dataKey="start" hide={tiny} tickFormatter={label} tick={{ fill: 'var(--ink-2)', fontSize: 12 }} tickLine={false} axisLine={{ stroke: 'var(--line)' }} minTickGap={14} height={AXIS.bottom} />
        <YAxis hide={!side} width={AXIS.left} tickCount={4} tickFormatter={value} tick={{ fill: 'var(--ink-2)', fontSize: 12 }} tickLine={false} axisLine={false} />
        <Bar dataKey="value" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
          {rows.map((r, i) => <Cell key={r.start} fill={i === rows.length - 1 && latest ? 'var(--accent)' : 'color-mix(in oklab, var(--accent) 45%, var(--surface))'} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  )
}
