import { useEffect, useState } from 'react'
import { animate, motion } from 'framer-motion'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts'
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'

// Chart colours: brand green, a deeper amber (the logo orange is too light for marks on cream),
// and indigo. Checked for colour-blind separation and contrast against the card colour.
export const SERIES = ['#0A7858', '#C97A00', '#5A63C9']
const GRID = '#E7E2D6'
const AXIS = '#6B675E'

export const fmt = (v, d = 0) =>
  v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-GH', { minimumFractionDigits: d, maximumFractionDigits: d })

export function CountUp({ value, decimals = 0 }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    if (value == null) return
    const c = animate(0, value, { duration: 1, ease: [0.22, 1, 0.36, 1], onUpdate: setShown })
    return () => c.stop()
  }, [value])
  return value == null ? '–' : fmt(shown, decimals)
}

export function Change({ pct, goodWhen = 'up', label }) {
  if (pct == null) return <span className="text-xs text-brand-muted">{label ? `No ${label} to compare` : 'Nothing to compare yet'}</span>
  const flat = Math.abs(pct) < 0.5
  const up = pct > 0
  const good = flat ? null : (up && goodWhen === 'up') || (!up && goodWhen === 'down')
  const Icon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${good === null ? 'text-brand-muted' : good ? 'text-brand-green' : 'text-[#B4441B]'}`}>
      <Icon size={14} />
      {flat ? 'No change' : `${fmt(Math.abs(pct), 0)}%`}
      {label && <span className="ml-1 font-normal text-brand-muted">vs {label}</span>}
    </span>
  )
}

export function Kpi({ label, value, decimals = 0, unit, note, change, goodWhen, prevLabel, tag }) {
  return (
    <motion.div variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }} className="card p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand-muted">{label}</p>
        {tag && <span className="badge bg-brand-orange/20 text-[#7a4f00]">{tag}</span>}
      </div>
      <p className="mt-3 text-3xl font-extrabold tracking-tight tabular-nums">
        <CountUp value={value} decimals={decimals} />
        {unit && value != null && <span className="ml-1 text-base font-semibold text-brand-muted">{unit}</span>}
      </p>
      <div className="mt-2 min-h-[18px]">{change !== undefined && value != null ? <Change pct={change} goodWhen={goodWhen} label={prevLabel} /> : null}</div>
      {note && <p className="mt-1 text-xs text-brand-muted">{note}</p>}
    </motion.div>
  )
}

export function ChartCard({ title, subtitle, children, empty, className = '' }) {
  return (
    <motion.div variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }} className={`card p-5 ${className}`}>
      <p className="font-bold">{title}</p>
      {subtitle && <p className="text-xs text-brand-muted">{subtitle}</p>}
      <div className="mt-4">{empty ? <p className="flex h-56 items-center justify-center text-sm text-brand-muted">{empty}</p> : children}</div>
    </motion.div>
  )
}

function TooltipBox({ active, payload, label, unit, decimals }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-xl border border-brand-line bg-brand-paper px-3 py-2 text-xs shadow-card">
      <p className="mb-1 font-bold text-brand-ink">{label}</p>
      {payload.map((p) => (
        <p key={p.dataKey} className="flex items-center gap-2 text-brand-ink">
          <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
          {p.name}: <strong className="tabular-nums">{fmt(p.value, decimals)}</strong> {unit}
        </p>
      ))}
    </div>
  )
}

// Bars over time. stacked=true only when the series add up to a whole (e.g. donated + purchased).
export function BarsOverTime({ data, series, unit, stacked = false, decimals = 0, height = 260 }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 4, right: 4, left: -8, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} width={56} tickFormatter={(v) => fmt(v)} />
          <Tooltip content={<TooltipBox unit={unit} decimals={decimals} />} cursor={{ fill: 'rgba(17,17,17,0.04)' }} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: '#3D3A35' }}>{v}</span>} />}
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              fill={SERIES[i]}
              stackId={stacked ? 'a' : undefined}
              radius={stacked ? (i === series.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]) : [4, 4, 0, 0]}
              stroke={stacked ? '#FAF8F3' : undefined}
              strokeWidth={stacked ? 1 : 0}
              maxBarSize={26}
              animationDuration={900}
              animationBegin={i * 120}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function LineOverTime({ data, dataKey, name, unit, decimals = 1, height = 220 }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} width={48} tickFormatter={(v) => fmt(v)} />
          <Tooltip content={<TooltipBox unit={unit} decimals={decimals} />} cursor={{ stroke: AXIS, strokeDasharray: '3 3' }} />
          <Line type="monotone" dataKey={dataKey} name={name} stroke={SERIES[0]} strokeWidth={2} dot={{ r: 3.5, strokeWidth: 2, stroke: '#FAF8F3', fill: SERIES[0] }} activeDot={{ r: 5 }} connectNulls={false} animationDuration={1000} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// Ranked horizontal bars (one colour; the length carries the value). Folds the tail into "Other".
export function RankedBars({ items, unit, max = 8, decimals = 0, showShare = true }) {
  const top = items.slice(0, max)
  const rest = items.slice(max)
  const rows = rest.length ? [...top, { name: `Other (${rest.length})`, value: rest.reduce((a, b) => a + b.value, 0) }] : top
  const biggest = Math.max(...rows.map((r) => r.value), 1)
  const total = items.reduce((a, b) => a + b.value, 0)
  return (
    <div className="flex flex-col gap-2.5">
      {rows.map((r, i) => (
        <div key={r.name} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{r.name}</span>
            <span className="shrink-0 tabular-nums text-brand-muted">
              <strong className="text-brand-ink">{fmt(r.value, decimals)}</strong> {unit}{showShare ? ` · ${fmt((r.value / total) * 100, 0)}%` : ''}
            </span>
          </div>
          <div className="h-2 rounded-pill bg-brand-line/50">
            <motion.div
              className="h-full rounded-pill"
              style={{ background: SERIES[0] }}
              initial={{ width: 0 }}
              animate={{ width: `${(r.value / biggest) * 100}%` }}
              transition={{ duration: 0.8, delay: i * 0.05, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        </div>
      ))}
    </div>
  )
}

// One dot per item (e.g. per batch): x against y. Hover shows the item's name.
export function ScatterPlot({ points, xLabel, yLabel, xUnit = '', yUnit = '', height = 240, decimals = 1 }) {
  const Tip = ({ active, payload }) => {
    if (!active || !payload?.length) return null
    const p = payload[0].payload
    return (
      <div className="rounded-xl border border-brand-line bg-brand-paper px-3 py-2 text-xs shadow-card">
        <p className="mb-1 font-bold text-brand-ink">{p.name}</p>
        <p>{xLabel}: <strong>{fmt(p.x, decimals)}</strong> {xUnit}</p>
        <p>{yLabel}: <strong>{fmt(p.y, decimals)}</strong> {yUnit}</p>
      </div>
    )
  }
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ top: 8, right: 12, left: -4, bottom: 12 }}>
          <CartesianGrid stroke={GRID} />
          <XAxis type="number" dataKey="x" name={xLabel} domain={['auto', 'auto']} tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} label={{ value: `${xLabel}${xUnit ? ` (${xUnit})` : ''}`, position: 'insideBottom', offset: -6, fill: AXIS, fontSize: 11 }} />
          <YAxis type="number" dataKey="y" name={yLabel} domain={['auto', 'auto']} tickLine={false} axisLine={false} tick={{ fill: AXIS, fontSize: 11 }} width={48} tickFormatter={(v) => fmt(v)} />
          <ZAxis range={[70, 70]} />
          <Tooltip content={<Tip />} cursor={{ strokeDasharray: '3 3' }} />
          <Scatter data={points} fill={SERIES[0]} stroke="#FAF8F3" strokeWidth={1.5} animationDuration={800} />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  )
}

// A progress bar towards a target. dir 'up' = reach at least; 'down' = stay at or below.
export function TargetBar({ label, actual, target, unit = '', decimals = 0, dir = 'up', expected }) {
  const has = target != null && target > 0
  const pct = has && actual != null ? (actual / target) * 100 : null
  const met = has && actual != null && (dir === 'up' ? actual >= target : actual <= target)
  const behind = has && expected != null && actual != null && dir === 'up' && !met && actual < expected
  const tone = !has || actual == null ? 'bg-brand-line' : met ? 'bg-brand-green' : behind || dir === 'down' ? 'bg-[#B4441B]' : 'bg-[#C97A00]'
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
        <span>{label}</span>
        <span className="shrink-0 tabular-nums text-brand-muted">
          <strong className="text-brand-ink">{fmt(actual, decimals)}</strong>
          {has ? ` / ${fmt(target, decimals)}` : ''} {unit}
        </span>
      </div>
      <div className="relative h-2.5 rounded-pill bg-brand-line/50">
        {has && actual != null && (
          <motion.div className={`h-full rounded-pill ${tone}`} initial={{ width: 0 }} animate={{ width: `${Math.min(100, dir === 'up' ? pct : (target / Math.max(actual, 1e-9)) * 100)}%` }} transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }} />
        )}
        {has && expected != null && dir === 'up' && expected < target && (
          <span className="absolute top-[-3px] h-4 w-0.5 rounded bg-brand-ink/50" style={{ left: `${(expected / target) * 100}%` }} title="Where you'd be today on an even pace" />
        )}
      </div>
      <p className="mt-1 text-[11px] text-brand-muted">
        {!has
          ? 'No target set'
          : actual == null
            ? 'Nothing recorded yet'
            : dir === 'down'
              ? met
                ? `At or below the target of ${fmt(target, decimals)}`
                : `Above the target of ${fmt(target, decimals)}: lower is better`
              : met
                ? `Target reached (${fmt(pct, 0)}%)`
                : `${fmt(pct, 0)}% of target${behind ? ' · behind an even pace' : expected != null ? ' · on pace' : ''}`}
      </p>
    </div>
  )
}
