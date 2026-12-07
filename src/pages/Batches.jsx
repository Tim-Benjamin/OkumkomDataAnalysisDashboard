import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, ChevronRight, Loader2, Thermometer } from 'lucide-react'
import { useBatches } from '../lib/useBatches'
import { batchAverages, correlation } from '../lib/batches'
import { formatDate } from '../lib/dates'
import { PageHeader } from '../components/ui'
import { ChartCard, Kpi, ScatterPlot, fmt } from '../components/charts'

export const BATCH_STATUS = {
  rearing: { label: 'Rearing', cls: 'bg-brand-orange/20 text-[#7a4f00]' },
  overdue: { label: 'Overdue', cls: 'bg-red-100 text-red-700' },
  harvested: { label: 'Harvested', cls: 'bg-brand-green/[0.12] text-brand-green' },
}

export function StatusTag({ status }) {
  const s = BATCH_STATUS[status]
  return s ? <span className={`badge ${s.cls}`}>{s.label}</span> : null
}

function Reading({ c, xWhat, yWhat }) {
  if (!c) return <p className="mt-3 text-xs text-brand-muted">Needs at least 4 batches with both numbers before a pattern means anything.</p>
  return (
    <p className="mt-3 text-xs text-brand-muted">
      {c.strength === 'no clear'
        ? `No clear link between ${xWhat} and ${yWhat} so far`
        : `A ${c.strength} link: batches with a higher ${xWhat} tended to have a ${c.direction} ${yWhat}`}{' '}
      (r = {c.r.toFixed(2)}, {c.n} batches). A link is not proof of cause, and few batches can mislead.
    </p>
  )
}

export default function Batches() {
  const { loading, error, batches, usualDays, overdueAfter } = useBatches()
  const [filter, setFilter] = useState('all')
  const navigate = useNavigate()

  const view = useMemo(() => {
    if (!batches) return null
    const avgs = batchAverages(batches)
    const rearing = batches.filter((b) => b.status !== 'harvested')
    const flagged = batches.filter((b) => b.flags.length)
    const hatchPoints = batches.filter((b) => b.incubationTemp != null && b.hatchRate != null).map((b) => ({ name: b.batch_code, x: b.incubationTemp, y: b.hatchRate }))
    const yieldPoints = batches.filter((b) => b.rearingTemp != null && b.yieldPct != null).map((b) => ({ name: b.batch_code, x: b.rearingTemp, y: b.yieldPct }))
    return {
      avgs,
      rearing,
      overdue: batches.filter((b) => b.status === 'overdue'),
      flagged,
      hatchPoints,
      yieldPoints,
      hatchCorr: correlation(hatchPoints),
      yieldCorr: correlation(yieldPoints),
    }
  }, [batches])

  const shown = (batches || []).filter((b) => filter === 'all' || (filter === 'flagged' ? b.flags.length : b.status === filter))

  return (
    <div>
      <PageHeader
        eyebrow="Okumkom BSF Farm"
        title="Batches"
        subtitle="Each batch from incubation to harvest: feed it got, what it gave, and how it compares with the others."
      />
      {loading && <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading batches…</div>}
      {error && <div className="rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</div>}

      {view && (
        <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="In rearing" value={view.rearing.length} note={`${view.overdue.length} overdue (no harvest after ${overdueAfter} days)`} />
            <Kpi label="Usual days to harvest" value={usualDays} note={`Median of ${view.avgs.count} harvested batch${view.avgs.count === 1 ? '' : 'es'}`} />
            <Kpi label="Average feed conversion" value={view.avgs.fcr} decimals={1} unit=": 1" note="Harvested batches with feed recorded · lower is better" />
            <Kpi label="Average larvae yield" value={view.avgs.yieldPct} decimals={1} unit="%" note="Larvae ÷ feed" />
          </div>

          {view.flagged.length > 0 && (
            <motion.div variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }} className="card mt-4 border-[#B4441B]/30 p-5">
              <p className="flex items-center gap-2 font-bold text-[#B4441B]"><AlertTriangle size={17} /> Needs attention ({view.flagged.length})</p>
              <div className="mt-3 flex flex-col divide-y divide-brand-line/60">
                {view.flagged.map((b) => (
                  <Link key={b.id} to={`/bsf/batches/${b.id}`} className="flex items-start justify-between gap-3 py-2.5 text-sm hover:text-brand-green">
                    <span>
                      <strong>{b.batch_code}</strong> <StatusTag status={b.status} />
                      {b.flags.map((f) => (
                        <span key={f} className="block text-xs text-brand-muted">{f}</span>
                      ))}
                    </span>
                    <ChevronRight size={16} className="mt-0.5 shrink-0" />
                  </Link>
                ))}
              </div>
            </motion.div>
          )}

          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ChartCard
              title="Incubation temperature and hatch rate"
              subtitle="One dot per batch. The batch's own temperature, else the cage readings in its first week."
              empty={view.hatchPoints.length ? null : 'Needs batches with a hatch rate and a temperature'}
            >
              <ScatterPlot points={view.hatchPoints} xLabel="Temperature" xUnit="°C" yLabel="Hatch rate" yUnit="%" />
              <Reading c={view.hatchCorr} xWhat="incubation temperature" yWhat="hatch rate" />
            </ChartCard>
            <ChartCard
              title="Rearing temperature and larvae yield"
              subtitle="One dot per harvested batch. Average rearing-area reading from start to harvest."
              empty={view.yieldPoints.length ? null : 'Needs harvested batches with feed and rearing-area readings'}
            >
              <ScatterPlot points={view.yieldPoints} xLabel="Temperature" xUnit="°C" yLabel="Larvae yield" yUnit="%" />
              <Reading c={view.yieldCorr} xWhat="rearing temperature" yWhat="larvae yield" />
            </ChartCard>
          </div>

          <motion.div variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }} className="card mt-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-bold">All batches ({batches.length})</p>
              <div className="flex flex-wrap gap-1">
                {[
                  ['all', 'All'],
                  ['rearing', 'Rearing'],
                  ['overdue', 'Overdue'],
                  ['harvested', 'Harvested'],
                  ['flagged', 'Needs attention'],
                ].map(([k, l]) => (
                  <button key={k} onClick={() => setFilter(k)} className={`rounded-pill px-3 py-1 text-xs font-semibold ${filter === k ? 'bg-brand-ink text-white' : 'text-brand-muted hover:bg-brand-ink/5'}`}>{l}</button>
                ))}
              </div>
            </div>
            <div className="mt-3 overflow-x-auto" data-lenis-prevent>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-brand-line text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                    {['Batch', 'Status', 'Started', 'Days', 'Eggs (g)', 'Hatch', 'Feed (kg)', 'Larvae (kg)', 'Frass (kg)', 'FCR', 'Yield'].map((h, i) => (
                      <th key={h} className={`whitespace-nowrap px-3 py-2 ${i >= 3 ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((b) => (
                    <tr key={b.id} onClick={() => navigate(`/bsf/batches/${b.id}`)} className="cursor-pointer border-b border-brand-line/50 last:border-0 hover:bg-brand-cream">
                      <td className="whitespace-nowrap px-3 py-2 font-semibold">
                        {b.batch_code}
                        {b.flags.length > 0 && <AlertTriangle size={13} className="ml-1.5 inline text-[#B4441B]" />}
                      </td>
                      <td className="px-3 py-2"><StatusTag status={b.status} /></td>
                      <td className="whitespace-nowrap px-3 py-2">{formatDate(b.start_date)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.daysToHarvest ?? b.age}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.initial_weight_g != null ? fmt(b.initial_weight_g) : '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.hatchRate != null ? `${fmt(b.hatchRate)}%` : '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.feedKg ? fmt(b.feedKg, 1) : '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.larvaeKg ? fmt(b.larvaeKg, 1) : '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.frassKg ? fmt(b.frassKg, 1) : '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.fcr != null ? fmt(b.fcr, 1) : '–'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{b.yieldPct != null ? `${fmt(b.yieldPct, 1)}%` : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shown.length && <p className="py-6 text-center text-sm text-brand-muted">No batches here.</p>}
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-brand-muted"><Thermometer size={13} /> Days = days to first harvest, or age today if not harvested. FCR = feed ÷ larvae.</p>
          </motion.div>
        </motion.div>
      )}
    </div>
  )
}
