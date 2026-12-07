import { useMemo } from 'react'
import { motion } from 'framer-motion'
import { Link, useParams } from 'react-router-dom'
import { AlertTriangle, ArrowLeft, Egg, Leaf, Loader2, Package, Scale, Sprout, Truck, Utensils } from 'lucide-react'
import { useBatches } from '../lib/useBatches'
import { batchAverages } from '../lib/batches'
import { formatDate } from '../lib/dates'
import { addDays } from '../lib/periods'
import { PageHeader } from '../components/ui'
import { ChartCard, LineOverTime, fmt } from '../components/charts'
import { StatusTag } from './Batches'

// One number with how it compares with the average harvested batch.
function Stat({ label, value, unit, decimals = 1, avg, better = 'up' }) {
  let cmp = null
  if (value != null && avg != null && avg !== 0) {
    const d = ((value - avg) / avg) * 100
    const good = Math.abs(d) < 3 || better === 'none' ? null : (d > 0) === (better === 'up')
    cmp = (
      <span className={`text-xs font-semibold ${good == null ? 'text-brand-muted' : good ? 'text-brand-green' : 'text-[#B4441B]'}`}>
        {Math.abs(d) < 3 ? 'About average' : `${fmt(Math.abs(d), 0)}% ${d > 0 ? 'above' : 'below'} average`}
        <span className="font-normal text-brand-muted"> ({fmt(avg, decimals)})</span>
      </span>
    )
  }
  return (
    <div className="card p-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-brand-muted">{label}</p>
      <p className="mt-2 text-2xl font-extrabold tabular-nums">
        {value == null ? '–' : fmt(value, decimals)}
        {value != null && unit && <span className="ml-1 text-sm font-semibold text-brand-muted">{unit}</span>}
      </p>
      <div className="mt-1 min-h-[16px]">{cmp}</div>
    </div>
  )
}

const EVENT_STYLE = {
  start: { icon: Egg, cls: 'bg-brand-orange text-brand-ink' },
  hatch: { icon: Sprout, cls: 'bg-brand-orange/60 text-brand-ink' },
  feed: { icon: Utensils, cls: 'bg-[#5A63C9] text-white' },
  harvest: { icon: Scale, cls: 'bg-brand-green text-white' },
  alloc: { icon: Truck, cls: 'bg-brand-ink text-white' },
  frass: { icon: Package, cls: 'bg-[#C97A00] text-white' },
}

export default function BatchDetail() {
  const { id } = useParams()
  const { loading, error, batches, env, usualDays } = useBatches()
  const b = batches?.find((x) => x.id === id)
  const avgs = useMemo(() => (batches ? batchAverages(batches) : null), [batches])

  const events = useMemo(() => {
    if (!b) return []
    const ev = [
      {
        date: b.start_date,
        kind: 'start',
        title: 'Incubation started',
        text: [b.initial_weight_g != null && `${fmt(b.initial_weight_g)} g of eggs`, b.egg_source && `from ${b.egg_source}`, b.temp_c != null && `${b.temp_c} °C`, b.humidity_pct != null && `${b.humidity_pct}% humidity`].filter(Boolean).join(' · ') || 'No incubation details recorded',
      },
    ]
    if (b.hatch_date || b.hatch_rate_pct != null)
      ev.push({ date: b.hatch_date || b.start_date, kind: 'hatch', title: 'Hatched', text: b.hatch_rate_pct != null ? `${b.hatch_rate_pct}% hatch rate (${b.hatch_rate_measured ? 'measured' : 'estimated'})` : '' })
    for (const f of b.feedings)
      ev.push({ date: f.fed_on, kind: 'feed', title: `Fed ${fmt(f.feed_qty_kg, 1)} kg`, text: [f.feed_type, f.tray_id && `trays ${f.tray_id}`, f.day_of_rearing != null && `day ${f.day_of_rearing}`, f.larvae_condition].filter(Boolean).join(' · ') })
    for (const h of b.harvests)
      ev.push({ date: h.harvested_on, kind: 'harvest', title: `Harvested ${fmt(h.larvae_kg, 1)} kg larvae`, text: [`${fmt(h.frass_kg, 1)} kg frass`, h.residue_kg ? `${fmt(h.residue_kg, 1)} kg residue` : null, h.larvae_quality].filter(Boolean).join(' · ') })
    for (const a of b.allocations) ev.push({ date: a.allocated_on, kind: 'alloc', title: `${fmt(a.quantity_kg, 1)} kg larvae allocated`, text: a.destination })
    for (const f of b.frass) ev.push({ date: f.processed_on, kind: 'frass', title: 'Frass processed', text: [f.dried_frass_kg && `${fmt(f.dried_frass_kg, 1)} kg dried`, f.packaged_kg && `${fmt(f.packaged_kg, 1)} kg packaged`].filter(Boolean).join(' · ') })
    return ev.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))
  }, [b])

  const temps = useMemo(() => {
    if (!b || !env) return []
    const end = b.harvests.at(-1)?.harvested_on || addDays(b.start_date, Math.max(b.age, 1))
    const byDay = new Map()
    for (const r of env) {
      if (r.read_on < b.start_date || r.read_on > end || r.temp_c == null) continue
      const d = byDay.get(r.read_on) || { label: formatDate(r.read_on).slice(0, -5), sum: 0, n: 0 }
      d.sum += Number(r.temp_c)
      d.n++
      byDay.set(r.read_on, d)
    }
    return [...byDay.entries()].sort().map(([, d]) => ({ label: d.label, temp: d.sum / d.n }))
  }, [b, env])

  if (loading) return <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading batch…</div>
  if (error) return <div className="rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</div>
  if (!b)
    return (
      <div className="card mx-auto mt-10 max-w-md p-8 text-center">
        <p className="font-bold">Batch not found</p>
        <p className="mt-1 text-sm text-brand-muted">It may have been merged into another batch.</p>
        <Link to="/bsf/batches" className="btn-ghost mt-4">Back to batches</Link>
      </div>
    )

  return (
    <div>
      <Link to="/bsf/batches" className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-brand-muted hover:text-brand-ink"><ArrowLeft size={15} /> All batches</Link>
      <PageHeader
        eyebrow="Batch"
        title={<span className="flex flex-wrap items-center gap-3">{b.batch_code} <StatusTag status={b.status} /></span>}
        subtitle={`Started ${formatDate(b.start_date)} · ${b.firstHarvest ? `first harvest after ${b.daysToHarvest} days (usual: about ${Math.round(usualDays)})` : `${b.age} days old, not harvested yet`}${b.remarks ? ` · ${b.remarks}` : ''}`}
      />

      {b.flags.length > 0 && (
        <div className="mb-4 rounded-2xl bg-[#B4441B]/10 px-4 py-3 text-sm text-[#8a3413]">
          {b.flags.map((f) => <p key={f} className="flex items-start gap-2"><AlertTriangle size={15} className="mt-0.5 shrink-0" /> {f}</p>)}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Feed given" value={b.feedKg || null} unit="kg" avg={avgs.feedKg} better="none" />
        <Stat label="Larvae harvested" value={b.larvaeKg || null} unit="kg" avg={avgs.larvaeKg} />
        <Stat label="Feed conversion" value={b.fcr} unit=": 1" avg={avgs.fcr} better="down" />
        <Stat label="Larvae yield" value={b.yieldPct} unit="%" avg={avgs.yieldPct} />
        <Stat label="Hatch rate" value={b.hatchRate} unit="%" decimals={0} avg={avgs.hatchRate} />
        <Stat label="Larvae per 100 g eggs" value={b.larvaePer100g} unit="kg" avg={avgs.larvaePer100g} />
        <Stat label="Days to harvest" value={b.daysToHarvest} decimals={0} avg={avgs.daysToHarvest} better="down" />
        <Stat label="Frass at harvest" value={b.frassKg || null} unit="kg" avg={avgs.frassKg} />
      </div>
      <p className="mt-2 text-xs text-brand-muted">Averages are over {avgs.count} harvested batch{avgs.count === 1 ? '' : 'es'}.</p>

      <div className="mt-5 grid grid-cols-1 gap-4 xl:grid-cols-[1.1fr_1fr]">
        <div className="card p-5">
          <p className="font-bold">Timeline</p>
          <ol className="relative mt-4 ml-3 border-l-2 border-brand-line">
            {events.map((e, i) => {
              const s = EVENT_STYLE[e.kind]
              const Icon = s.icon
              return (
                <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }} className="mb-5 ml-6 last:mb-0">
                  <span className={`absolute -left-[13px] flex h-6 w-6 items-center justify-center rounded-full ring-4 ring-brand-paper ${s.cls}`}><Icon size={12} /></span>
                  <p className="text-xs font-semibold text-brand-muted">{formatDate(e.date)} · day {Math.max(0, Math.round((Date.parse(e.date) - Date.parse(b.start_date)) / 86400000))}</p>
                  <p className="font-semibold">{e.title}</p>
                  {e.text && <p className="text-sm text-brand-muted">{e.text}</p>}
                </motion.li>
              )
            })}
            {b.status !== 'harvested' && (
              <li className="ml-6">
                <span className="absolute -left-[13px] flex h-6 w-6 items-center justify-center rounded-full bg-brand-line ring-4 ring-brand-paper"><Leaf size={12} /></span>
                <p className="text-xs font-semibold text-brand-muted">Expected around {formatDate(addDays(b.start_date, Math.round(usualDays)))}</p>
                <p className="font-semibold text-brand-muted">Harvest</p>
              </li>
            )}
          </ol>
        </div>
        <ChartCard
          title="Temperature during this batch"
          subtitle={`Average of all readings each day${b.rearingTemp != null ? ` · rearing average ${fmt(b.rearingTemp, 1)} °C` : ''}`}
          empty={temps.length ? null : 'No environment readings in this period'}
        >
          <LineOverTime data={temps} dataKey="temp" name="Temperature" unit="°C" />
        </ChartCard>
      </div>
    </div>
  )
}
