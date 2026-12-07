import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { Link, useParams } from 'react-router-dom'
import { Loader2, PenLine, Upload } from 'lucide-react'
import { WORKSPACES } from '../lib/workspaces'
import { typesFor } from '../lib/recordTypes'
import { todayISO } from '../lib/dates'
import { bucketLabel, bucketRange, lastBuckets, PERIOD_COUNT, prevKey } from '../lib/periods'
import { bsfTotals, ffaaTotals, pctChange, series } from '../lib/metrics'
import { useRecords } from '../lib/useRecords'
import { PageHeader } from '../components/ui'
import { BarsOverTime, ChartCard, Kpi, LineOverTime, RankedBars } from '../components/charts'
import { TargetsCard } from '../components/Targets'
import { useBatches } from '../lib/useBatches'
import { AlertTriangle, ChevronRight } from 'lucide-react'

const PERIODS = [
  { key: 'weekly', label: 'Weekly', unit: 'week' },
  { key: 'monthly', label: 'Monthly', unit: 'month' },
  { key: 'yearly', label: 'Yearly', unit: 'year' },
]

// Records whose date falls in [a, b)
export function slice(workspace, data, [a, b]) {
  const out = {}
  for (const t of typesFor(workspace)) out[t.key] = (data[t.key] || []).filter((r) => r[t.dateField] >= a && r[t.dateField] < b)
  return out
}

const dateFields = (workspace) => Object.fromEntries(typesFor(workspace).map((t) => [t.key, t.dateField]))

function PeriodTabs({ value, onChange }) {
  return (
    <div className="inline-flex rounded-pill bg-brand-paper p-1 shadow-card">
      {PERIODS.map((p) => (
        <button key={p.key} onClick={() => onChange(p.key)} className={`relative rounded-pill px-4 py-1.5 text-sm font-semibold ${value === p.key ? 'text-white' : 'text-brand-muted hover:text-brand-ink'}`}>
          {value === p.key && <motion.span layoutId="period-pill" className="absolute inset-0 rounded-pill bg-brand-ink" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
          <span className="relative z-10">{p.label}</span>
        </button>
      ))}
    </div>
  )
}

export default function Overview() {
  const { workspace } = useParams()
  const ws = WORKSPACES[workspace]
  const [period, setPeriod] = useState('monthly')
  const today = todayISO()

  const keys = useMemo(() => lastBuckets(period, today, PERIOD_COUNT[period]), [period, today])
  const from = bucketRange(period, keys[0])[0]
  const to = bucketRange(period, keys[keys.length - 1])[1]
  const { loading, error, data } = useRecords(workspace, from, to)

  const current = keys[keys.length - 1]
  const previous = prevKey(period, current)
  const unit = PERIODS.find((p) => p.key === period).unit

  const view = useMemo(() => {
    if (loading || error) return null
    const any = Object.values(data).some((rows) => rows.length)
    if (!any) return { empty: true }
    // Focus on the current period, or the latest one with records (e.g. on the 1st of a month).
    const hasRecords = (k) => Object.values(slice(workspace, data, bucketRange(period, k))).some((rows) => rows.length)
    const focus = [...keys].reverse().find(hasRecords) || current
    const before = prevKey(period, focus)
    const cur = slice(workspace, data, bucketRange(period, focus))
    const prev = slice(workspace, data, bucketRange(period, before))
    const totals = workspace === 'bsf' ? bsfTotals : ffaaTotals
    const fields = dateFields(workspace)
    const valueFns =
      workspace === 'bsf'
        ? {
            waste: { table: 'waste', value: (r) => r.quantity_kg, filter: (r) => r.accepted !== false },
            feed: { table: 'feedings', value: (r) => r.feed_qty_kg },
            larvae: { table: 'harvests', value: (r) => r.larvae_kg },
            frass: { table: 'harvests', value: (r) => r.frass_kg },
          }
        : {
            donated: { table: 'receipts', value: (r) => r.total_kg, filter: (r) => r.receipt_type === 'donated' },
            purchased: { table: 'receipts', value: (r) => r.total_kg, filter: (r) => r.receipt_type === 'purchased' },
            agency: { table: 'people', value: (r) => r.people_count, filter: (r) => r.channel === 'agency' && r.count_type !== 'unique' },
            school: { table: 'people', value: (r) => r.people_count, filter: (r) => r.channel === 'school' && r.count_type !== 'unique' },
            direct: { table: 'people', value: (r) => r.people_count, filter: (r) => r.channel === 'direct' && r.count_type !== 'unique' },
          }
    let rows = series(period, keys, data, valueFns, fields).map((r) => ({ ...r, label: bucketLabel(period, r.key) }))
    // Drop leading periods before the first record, so the chart starts where the data starts.
    const firstWithData = rows.findIndex((r) => Object.keys(valueFns).some((k) => r[k] > 0))
    if (firstWithData > 0) rows = rows.slice(Math.min(firstWithData, rows.length - 2))
    if (workspace === 'bsf') rows = rows.map((r) => ({ ...r, yieldPct: r.feed > 0 ? (r.larvae / r.feed) * 100 : null }))
    return { cur: totals(cur), prev: totals(prev), rows, focus, before }
  }, [loading, error, data, workspace, period, current, keys])

  const focus = view?.focus || current
  const curLabel = bucketLabel(period, focus, true)
  const prevLabel = bucketLabel(period, view?.before || previous)
  const isLatest = focus !== current

  return (
    <div>
      <PageHeader
        eyebrow={ws.name}
        title="Overview"
        subtitle={isLatest ? `No records yet this ${unit}, so the cards show the latest ${unit} with records: ${curLabel}.` : `This ${unit}: ${curLabel}. Every number is calculated from saved records.`}
        actions={<PeriodTabs value={period} onChange={setPeriod} />}
      />

      {loading && (
        <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading records…</div>
      )}
      {error && <div className="rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</div>}

      {view?.empty && (
        <div className="card mx-auto max-w-lg p-8 text-center">
          <p className="text-lg font-bold">No records yet</p>
          <p className="mt-1 text-sm text-brand-muted">Add records or import a month's spreadsheet, and this page fills itself in.</p>
          <div className="mt-5 flex justify-center gap-2">
            <Link to={`/${workspace}/import`} className="btn-green"><Upload size={15} /> Import a file</Link>
            <Link to={`/${workspace}/entry`} className="btn-ghost"><PenLine size={15} /> Add a record</Link>
          </div>
        </div>
      )}

      {view && !view.empty && (
        <motion.div key={`${workspace}-${period}`} initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }}>
          {workspace === 'bsf' ? (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Waste received" value={view.cur.wasteAcceptedKg} unit="kg" change={pctChange(view.cur.wasteAcceptedKg, view.prev.wasteAcceptedKg)} prevLabel={prevLabel} note={`${view.cur.wasteDeliveries} deliveries, accepted only`} />
                <Kpi label="Larvae harvested" value={view.cur.larvaeKg} decimals={1} unit="kg" change={pctChange(view.cur.larvaeKg, view.prev.larvaeKg)} prevLabel={prevLabel} note={`${view.cur.harvests} harvests`} />
                <Kpi label="Frass collected" value={view.cur.frassKg} decimals={1} unit="kg" change={pctChange(view.cur.frassKg, view.prev.frassKg)} prevLabel={prevLabel} note="At harvest" />
                <Kpi
                  label="Feed conversion"
                  value={view.cur.fcr}
                  decimals={1}
                  unit=": 1"
                  change={pctChange(view.cur.fcr, view.prev.fcr)}
                  goodWhen="down"
                  prevLabel={prevLabel}
                  note={view.cur.fcr == null ? 'Needs feed and harvest records this period' : 'kg of feed per kg of larvae · lower is better'}
                />
              </div>
              {period === 'monthly' ? <TargetsCard workspace={workspace} month={view.focus} totals={view.cur} /> : null}
              {workspace === 'bsf' && <BatchAlert />}
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <ChartCard title="Waste received and feed used" subtitle={`kg per ${unit}`}>
                  <BarsOverTime data={view.rows} unit="kg" series={[{ key: 'waste', name: 'Waste received' }, { key: 'feed', name: 'Feed used' }]} />
                </ChartCard>
                <ChartCard title="Larvae and frass harvested" subtitle={`kg per ${unit}`}>
                  <BarsOverTime data={view.rows} unit="kg" decimals={1} series={[{ key: 'larvae', name: 'Larvae' }, { key: 'frass', name: 'Frass' }]} />
                </ChartCard>
                <ChartCard title="Larvae yield" subtitle={`Larvae harvested ÷ feed used, % per ${unit}. Gaps = no feed recorded.`} empty={view.rows.every((r) => r.yieldPct == null) ? 'Needs both feed and harvest records' : null}>
                  <LineOverTime data={view.rows} dataKey="yieldPct" name="Larvae yield" unit="%" />
                </ChartCard>
                <ChartCard title={`Hatch rate, ${curLabel}`} subtitle="Measured and estimated rates are kept apart">
                  <div className="grid h-[220px] grid-cols-2 gap-4">
                    {[
                      ['Measured', view.cur.hatchMeasured],
                      ['Estimated', view.cur.hatchEstimated],
                    ].map(([label, h]) => (
                      <div key={label} className={`flex flex-col justify-center rounded-2xl p-5 ${label === 'Measured' ? 'bg-brand-green/[0.07]' : 'bg-brand-orange/10'}`}>
                        <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand-muted">{label}</p>
                        <p className="mt-2 text-4xl font-extrabold">{h.rate == null ? '–' : `${h.rate.toFixed(0)}%`}</p>
                        <p className="mt-1 text-xs text-brand-muted">{h.batches ? `${h.batches} batch${h.batches === 1 ? '' : 'es'}, weighted by egg weight` : 'No batches'}</p>
                      </div>
                    ))}
                  </div>
                </ChartCard>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi label="Food received" value={view.cur.receivedKg} unit="kg" change={pctChange(view.cur.receivedKg, view.prev.receivedKg)} prevLabel={prevLabel} note={view.cur.donatedPct == null ? 'Donated + purchased' : `${view.cur.donatedPct.toFixed(0)}% donated`} />
                <Kpi label="Estimated value" value={view.cur.valueGhs} unit="GHS" change={pctChange(view.cur.valueGhs, view.prev.valueGhs)} prevLabel={prevLabel} note="From price estimations" tag="Estimate" />
                <Kpi label="Meals equivalent" value={view.cur.meals} change={pctChange(view.cur.meals, view.prev.meals)} prevLabel={prevLabel} note="Food kg × 1000 ÷ 125 g per meal" tag="Estimate" />
                <Kpi label="People served" value={view.cur.peopleVisits} change={pctChange(view.cur.peopleVisits, view.prev.peopleVisits)} prevLabel={prevLabel} note="Visits: one person can count each week" />
              </div>
              {period === 'monthly' ? <TargetsCard workspace={workspace} month={view.focus} totals={view.cur} /> : null}
              {workspace === 'bsf' && <BatchAlert />}
              <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-2">
                <ChartCard title="Food received" subtitle={`kg per ${unit}, donated and purchased add up to the total`}>
                  <BarsOverTime data={view.rows} unit="kg" stacked series={[{ key: 'donated', name: 'Donated' }, { key: 'purchased', name: 'Purchased' }]} />
                </ChartCard>
                <ChartCard title="People served" subtitle={`Visits per ${unit}, by channel`} empty={view.rows.every((r) => !r.agency && !r.school && !r.direct) ? 'No people-served records in this range' : null}>
                  <BarsOverTime data={view.rows} unit="people" stacked series={[{ key: 'school', name: 'Schools' }, { key: 'agency', name: 'Agencies' }, { key: 'direct', name: 'Direct' }]} />
                </ChartCard>
                <ChartCard title={`Food by category, ${curLabel}`} subtitle="kg received" empty={view.cur.byCategory.length ? null : `Nothing received this ${unit}`}>
                  <RankedBars items={view.cur.byCategory} unit="kg" />
                </ChartCard>
                <ChartCard title={`Top donors, ${curLabel}`} subtitle="kg donated" empty={view.cur.byDonor.length ? null : `No donations this ${unit}`}>
                  <RankedBars items={view.cur.byDonor} unit="kg" max={6} />
                </ChartCard>
              </div>
            </>
          )}
        </motion.div>
      )}
    </div>
  )
}

// BSF: batches that need attention (overdue, no feed recorded, details missing).
function BatchAlert() {
  const { batches } = useBatches()
  const flagged = (batches || []).filter((b) => b.flags.length)
  if (!flagged.length) return null
  const overdue = flagged.filter((b) => b.status === 'overdue').length
  return (
    <Link to="/bsf/batches" className="card mt-4 flex items-center justify-between gap-3 border-[#B4441B]/30 p-4 text-sm hover:bg-brand-cream">
      <span className="flex items-start gap-2">
        <AlertTriangle size={17} className="mt-0.5 shrink-0 text-[#B4441B]" />
        <span>
          <strong>{flagged.length} batch{flagged.length === 1 ? '' : 'es'} need{flagged.length === 1 ? 's' : ''} attention</strong>
          <span className="block text-xs text-brand-muted">
            {overdue ? `${overdue} overdue for harvest · ` : ''}
            {flagged.slice(0, 3).map((b) => b.batch_code).join(', ')}
            {flagged.length > 3 ? ' …' : ''}
          </span>
        </span>
      </span>
      <ChevronRight size={16} className="shrink-0" />
    </Link>
  )
}
