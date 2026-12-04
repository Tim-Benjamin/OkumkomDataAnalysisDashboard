import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { useParams } from 'react-router-dom'
import { Download, Loader2, Printer } from 'lucide-react'
import { WORKSPACES } from '../lib/workspaces'
import { typesFor } from '../lib/recordTypes'
import { formatDate, todayISO } from '../lib/dates'
import { addDays, bucketKey, bucketLabel, bucketRange, prevKey } from '../lib/periods'
import { batchConversion, bsfTotals, dataQuality, ffaaTotals, pctChange, stockOnHand } from '../lib/metrics'
import { useRecords } from '../lib/useRecords'
import { useAuth } from '../context/AuthContext'
import { Logo, PageHeader } from '../components/ui'
import { Change, RankedBars, fmt } from '../components/charts'
import { slice } from './Overview'

const PERIOD_TYPES = [
  { key: 'weekly', label: 'Week' },
  { key: 'monthly', label: 'Month' },
  { key: 'yearly', label: 'Year' },
]

function Section({ title, subtitle, children }) {
  return (
    <motion.section initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} className="card report-section mb-4 p-5 md:p-6">
      <h2 className="text-lg font-extrabold">{title}</h2>
      {subtitle && <p className="text-xs text-brand-muted">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </motion.section>
  )
}

function Table({ head, rows, right = [] }) {
  return (
    <div className="overflow-x-auto" data-lenis-prevent>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-brand-line text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
            {head.map((h, i) => (
              <th key={h} className={`whitespace-nowrap px-3 py-2 ${right.includes(i) ? 'text-right' : ''}`}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, j) => (
            <tr key={j} className="border-b border-brand-line/50 last:border-0">
              {r.map((c, i) => (
                <td key={i} className={`px-3 py-2 ${right.includes(i) ? 'text-right tabular-nums' : ''}`}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const Kind = ({ k }) => (
  <span className={`badge ${k === 'Estimate' ? 'bg-brand-orange/20 text-[#7a4f00]' : k === 'Calculated' ? 'bg-[#5A63C9]/10 text-[#3d45a0]' : 'bg-brand-green/10 text-brand-green'}`}>{k}</span>
)

function csvDownload(type, rows, fileName) {
  const cols = type.fields.map((f) => f.name)
  const esc = (v) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const label = (f, r) => (f.type === 'ref' ? r[`${f.name}__ref`]?.[f.ref.labelField] ?? '' : r[f.name])
  const lines = [
    [...type.fields.map((f) => f.label + (f.unit ? ` (${f.unit})` : '')), 'Source', 'Source file', 'Source row', 'Added by'].map(esc).join(','),
    ...rows.map((r) => [...type.fields.map((f) => label(f, r)), r.source, r.source_file, r.source_row, r.created_by_email].map(esc).join(',')),
  ]
  const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = fileName
  a.click()
  URL.revokeObjectURL(a.href)
  return cols
}

export default function Reports() {
  const { workspace } = useParams()
  const ws = WORKSPACES[workspace]
  const types = typesFor(workspace)
  const { profile } = useAuth()
  const today = todayISO()

  const [ptype, setPtype] = useState('monthly')
  const [pick, setPick] = useState({ weekly: today, monthly: today.slice(0, 7), yearly: today.slice(0, 4) })
  const [csvType, setCsvType] = useState(types[0].key)

  const key = bucketKey(ptype, ptype === 'weekly' ? pick.weekly : ptype === 'monthly' ? `${pick.monthly}-01` : `${pick.yearly}-01-01`)
  const range = bucketRange(ptype, key)
  const pKey = prevKey(ptype, key)
  const pRange = bucketRange(ptype, pKey)
  const { loading, error, data, extra } = useRecords(workspace, pRange[0], range[1])

  const r = useMemo(() => {
    if (loading || error) return null
    const cur = slice(workspace, data, range)
    const prev = slice(workspace, data, pRange)
    if (workspace === 'bsf') {
      const b = extra.batchData
      return {
        cur,
        t: bsfTotals(cur),
        p: bsfTotals(prev),
        batches: b ? batchConversion(b.batches, b.feedings, b.harvests).filter((x) => (cur.harvests || []).some((h) => h.batch_id === x.id)) : [],
        quality: dataQuality(cur, types),
      }
    }
    const stock = extra.stock ? stockOnHand(extra.stock.receipts, extra.stock.issues) : []
    const soon = addDays(range[1], 30)
    return {
      cur,
      t: ffaaTotals(cur),
      p: ffaaTotals(prev),
      stock,
      expiring: stock.filter((s) => s.onHandKg > 0 && s.nextExpiry && s.nextExpiry < soon),
      noIssues: !(extra.stock?.issues || []).length,
      quality: dataQuality(cur, types),
    }
  }, [loading, error, data, extra, workspace, range[0], pRange[0]]) // eslint-disable-line react-hooks/exhaustive-deps

  const title = `${ws.name}: ${{ weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' }[ptype]} report`
  const curLabel = bucketLabel(ptype, key, true)
  const prevLabel = bucketLabel(ptype, pKey, true)

  const row = (label, now, before, unit, kind, decimals = 0, goodWhen = 'up') => [
    <span key="l" className="font-medium">{label}</span>,
    <span key="n" className="font-bold">{fmt(now, decimals)} <span className="font-normal text-brand-muted">{now == null ? '' : unit}</span></span>,
    <span key="b">{fmt(before, decimals)}</span>,
    <Change key="c" pct={pctChange(now, before)} goodWhen={goodWhen} />,
    <Kind key="k" k={kind} />,
  ]

  return (
    <div className="report-page">
      <div className="no-print">
        <PageHeader eyebrow={ws.name} title="Reports" subtitle="Weekly, monthly and yearly reports calculated from the saved records. Print or save as PDF, or download the records as CSV." />

        <div className="card mb-6 flex flex-wrap items-end gap-3 p-4">
          <div className="inline-flex rounded-pill bg-brand-cream p-1">
            {PERIOD_TYPES.map((p) => (
              <button key={p.key} onClick={() => setPtype(p.key)} className={`relative rounded-pill px-4 py-1.5 text-sm font-semibold ${ptype === p.key ? 'text-white' : 'text-brand-muted'}`}>
                {ptype === p.key && <motion.span layoutId="rep-period" className="absolute inset-0 rounded-pill bg-brand-ink" />}
                <span className="relative z-10">{p.label}</span>
              </button>
            ))}
          </div>
          {ptype === 'weekly' && <input type="date" className="input w-auto" value={pick.weekly} onChange={(e) => e.target.value && setPick((s) => ({ ...s, weekly: e.target.value }))} />}
          {ptype === 'monthly' && <input type="month" className="input w-auto" value={pick.monthly} onChange={(e) => e.target.value && setPick((s) => ({ ...s, monthly: e.target.value }))} />}
          {ptype === 'yearly' && (
            <select className="input w-auto" value={pick.yearly} onChange={(e) => setPick((s) => ({ ...s, yearly: e.target.value }))}>
              {Array.from({ length: Number(today.slice(0, 4)) - 2023 }, (_, i) => String(Number(today.slice(0, 4)) - i)).map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          )}
          <div className="ml-auto flex flex-wrap gap-2">
            <select className="input w-auto" value={csvType} onChange={(e) => setCsvType(e.target.value)} aria-label="Records to download">
              {types.map((t) => (
                <option key={t.key} value={t.key}>{t.label}</option>
              ))}
            </select>
            <button
              className="btn-ghost"
              disabled={!r}
              onClick={() => {
                const t = types.find((x) => x.key === csvType)
                csvDownload(t, r.cur[csvType] || [], `${workspace}-${t.key}-${key}.csv`)
              }}
            >
              <Download size={15} /> CSV
            </button>
            <button className="btn-green" onClick={() => window.print()} disabled={!r}><Printer size={15} /> Print / PDF</button>
          </div>
        </div>
      </div>

      {loading && <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Calculating…</div>}
      {error && <div className="rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</div>}

      {r && (
        <div>
          {/* Report header (also the first thing on the printed page) */}
          <div className="card report-section mb-4 flex flex-wrap items-center justify-between gap-4 p-5 md:p-6">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-green">{title}</p>
              <h1 className="mt-1 text-2xl font-extrabold">{curLabel}</h1>
              <p className="mt-1 text-xs text-brand-muted">
                {formatDate(range[0])} to {formatDate(addDays(range[1], -1))} · compared with {prevLabel} · prepared by {profile?.full_name || profile?.email} on {formatDate(today)}
              </p>
            </div>
            <Logo className="h-14" />
          </div>

          {workspace === 'bsf' ? (
            <>
              <Section title="1. Summary" subtitle="Measured = recorded on the farm. Calculated = worked out from measured records.">
                <Table
                  head={['Indicator', curLabel, prevLabel, 'Change', 'Type']}
                  right={[1, 2]}
                  rows={[
                    row('Waste received (accepted)', r.t.wasteAcceptedKg, r.p.wasteAcceptedKg, 'kg', 'Measured', 1),
                    row('Waste rejected', r.t.wasteRejectedKg, r.p.wasteRejectedKg, 'kg', 'Measured', 1, 'down'),
                    row('Feed used', r.t.feedKg, r.p.feedKg, 'kg', 'Measured', 1),
                    row('Larvae harvested', r.t.larvaeKg, r.p.larvaeKg, 'kg', 'Measured', 1),
                    row('Frass collected', r.t.frassKg, r.p.frassKg, 'kg', 'Measured', 1),
                    row('Residue', r.t.residueKg, r.p.residueKg, 'kg', 'Measured', 1),
                    row('Eggs collected', r.t.eggsG, r.p.eggsG, 'g', 'Measured'),
                    row('Clutches', r.t.clutches, r.p.clutches, '', 'Measured'),
                    row('Batches started', r.t.batchesStarted, r.p.batchesStarted, '', 'Measured'),
                    row('Frass dried', r.t.driedFrassKg, r.p.driedFrassKg, 'kg', 'Measured', 1),
                    row('Frass packaged', r.t.packagedKg, r.p.packagedKg, 'kg', 'Measured', 1),
                    row('Confirmed sales', r.t.salesKg, r.p.salesKg, 'kg', 'Measured', 1),
                    row('Revenue (confirmed sales)', r.t.revenue, r.p.revenue, 'GHS', 'Calculated', 2),
                    row('Average temperature', r.t.avgTemp, r.p.avgTemp, '°C', 'Calculated', 1),
                    row('Average humidity', r.t.avgHumidity, r.p.avgHumidity, '%', 'Calculated', 1),
                  ]}
                />
              </Section>

              <Section title="2. Production efficiency" subtitle="How well waste and feed turn into products. Blank = not enough records to calculate.">
                <Table
                  head={['Indicator', curLabel, prevLabel, 'Change', 'Type', 'How it is calculated']}
                  right={[1, 2]}
                  rows={[
                    [...row('Feed conversion ratio', r.t.fcr, r.p.fcr, ': 1', 'Calculated', 2, 'down'), 'Feed used ÷ larvae harvested (lower is better)'],
                    [...row('Larvae yield', r.t.larvaeYieldPct, r.p.larvaeYieldPct, '%', 'Calculated', 1), 'Larvae harvested ÷ feed used × 100'],
                    [...row('Frass yield', r.t.frassYieldPct, r.p.frassYieldPct, '%', 'Calculated', 1), 'Frass collected ÷ feed used × 100'],
                    [...row('Waste used as feed', r.t.wasteUsedPct, r.p.wasteUsedPct, '%', 'Calculated', 1), 'Feed used ÷ waste accepted × 100'],
                    [...row('Hatch rate (measured)', r.t.hatchMeasured.rate, r.p.hatchMeasured.rate, '%', 'Measured', 1), `${r.t.hatchMeasured.batches} batches, weighted by egg weight`],
                    [...row('Hatch rate (estimated)', r.t.hatchEstimated.rate, r.p.hatchEstimated.rate, '%', 'Estimate', 1), `${r.t.hatchEstimated.batches} batches, not measured`],
                  ]}
                />
                <p className="mt-3 text-xs text-brand-muted">These ratios compare feed and harvests recorded in the same period. Batches that span two periods are compared more fairly in section 3.</p>
              </Section>

              <Section title="3. Batches harvested this period" subtitle="All feed each batch ever received compared with everything harvested from it.">
                {r.batches.length ? (
                  <Table
                    head={['Batch', 'Started', 'Feed (kg)', 'Larvae (kg)', 'Frass (kg)', 'Feed conversion', 'Larvae yield']}
                    right={[2, 3, 4, 5, 6]}
                    rows={r.batches.map((b) => [b.code, formatDate(b.start), fmt(b.feedKg, 1), fmt(b.larvaeKg, 1), fmt(b.frassKg, 1), b.fcr == null ? 'No feed recorded' : `${fmt(b.fcr, 2)} : 1`, b.larvaeYieldPct == null ? '–' : `${fmt(b.larvaeYieldPct, 1)}%`])}
                  />
                ) : (
                  <p className="text-sm text-brand-muted">No harvests in this period.</p>
                )}
              </Section>

              <div className="grid gap-4 lg:grid-cols-2">
                <Section title="4. Waste by supplier" subtitle="kg accepted">
                  {r.cur.waste?.length ? <RankedBars unit="kg" items={groupBy(r.cur.waste.filter((w) => w.accepted !== false), (w) => w.supplier_id__ref?.name, 'quantity_kg')} /> : <p className="text-sm text-brand-muted">No waste received.</p>}
                </Section>
                <Section title="5. Waste by type" subtitle="kg accepted">
                  {r.cur.waste?.length ? <RankedBars unit="kg" items={groupBy(r.cur.waste.filter((w) => w.accepted !== false), (w) => w.waste_type, 'quantity_kg')} /> : <p className="text-sm text-brand-muted">No waste received.</p>}
                </Section>
              </div>
            </>
          ) : (
            <>
              <Section title="1. Summary" subtitle="Value and meals are estimates; weights and people are as recorded.">
                <Table
                  head={['Indicator', curLabel, prevLabel, 'Change', 'Type']}
                  right={[1, 2]}
                  rows={[
                    row('Food received', r.t.receivedKg, r.p.receivedKg, 'kg', 'Measured', 1),
                    row('  Donated', r.t.donatedKg, r.p.donatedKg, 'kg', 'Measured', 1),
                    row('  Purchased', r.t.purchasedKg, r.p.purchasedKg, 'kg', 'Measured', 1),
                    row('Receipt lines', r.t.receiptLines, r.p.receiptLines, '', 'Measured'),
                    row('Estimated value', r.t.valueGhs, r.p.valueGhs, 'GHS', 'Estimate', 2),
                    row('Meals equivalent', r.t.meals, r.p.meals, '', 'Estimate'),
                    row('Food going out', r.t.issuedKg, r.p.issuedKg, 'kg', 'Measured', 1),
                    row('  Distributed', r.t.distributedKg, r.p.distributedKg, 'kg', 'Measured', 1),
                    row('  Spoiled / expired', r.t.spoiledKg, r.p.spoiledKg, 'kg', 'Measured', 1, 'down'),
                    row('People served (visits)', r.t.peopleVisits, r.p.peopleVisits, '', 'Measured'),
                    row('Items received past their date', r.t.expiredOnArrival, r.p.expiredOnArrival, 'lines', 'Measured', 0, 'down'),
                  ]}
                />
                <p className="mt-3 text-xs text-brand-muted">Meals = food kg × 1000 ÷ 125 g per meal. The 125 g figure comes from the old YTD dashboard and should be confirmed.</p>
              </Section>

              <div className="grid gap-4 lg:grid-cols-2">
                <Section title="2. Food by category" subtitle="kg received">
                  {r.t.byCategory.length ? <RankedBars unit="kg" items={r.t.byCategory} /> : <p className="text-sm text-brand-muted">Nothing received.</p>}
                </Section>
                <Section title="3. Food by sector of supply chain" subtitle="kg received">
                  {r.t.bySector.length ? <RankedBars unit="kg" items={r.t.bySector} /> : <p className="text-sm text-brand-muted">Nothing received.</p>}
                </Section>
                <Section title="4. Top donors" subtitle="kg donated">
                  {r.t.byDonor.length ? <RankedBars unit="kg" items={r.t.byDonor} max={10} /> : <p className="text-sm text-brand-muted">No donations.</p>}
                </Section>
                <Section title="5. People served" subtitle="Visits, by programme">
                  {r.t.byProgramme.length ? <RankedBars unit="people" items={r.t.byProgramme} /> : <p className="text-sm text-brand-muted">No people-served records.</p>}
                  {r.t.byChannel.length > 0 && (
                    <p className="mt-4 text-xs text-brand-muted">By channel: {r.t.byChannel.map((c) => `${c.name} ${fmt(c.value)}`).join(' · ')}. Agencies are beneficiary organisations other than schools (prisons, orphanages and so on).</p>
                  )}
                </Section>
              </div>

              <Section title="6. Stock on hand" subtitle={`Received minus going out, per product, up to ${formatDate(addDays(range[1], -1))}`}>
                {r.noIssues && (
                  <p className="mb-3 rounded-xl bg-brand-orange/10 px-3 py-2 text-xs text-[#7a4f00]">
                    No food going out has been recorded yet, so this shows everything ever received. Record distributions under Data entry → Food going out to get real stock levels.
                  </p>
                )}
                <Table
                  head={['Product', 'Received (kg)', 'Gone out (kg)', 'On hand (kg)', 'Earliest expiry / best-before']}
                  right={[1, 2, 3]}
                  rows={r.stock.filter((s) => s.onHandKg > 0).slice(0, 15).map((s) => [s.name, fmt(s.inKg, 1), fmt(s.outKg, 1), <strong key="o">{fmt(s.onHandKg, 1)}</strong>, s.nextExpiry ? formatDate(s.nextExpiry) : '–'])}
                />
                {r.expiring.length > 0 && <p className="mt-3 text-xs font-semibold text-[#B4441B]">{r.expiring.length} product(s) with stock have an expiry or best-before date within 30 days of the period end.</p>}
              </Section>
            </>
          )}

          <Section title={workspace === 'bsf' ? '6. Data completeness' : '7. Data completeness'} subtitle="Share of important fields filled in, per record type. Required fields are always filled.">
            {r.quality.length ? (
              <Table
                head={['Records', 'Count', 'Imported', 'Completeness', 'Often missing']}
                right={[1, 2, 3]}
                rows={r.quality.map((q) => [q.label, q.records, q.imported, q.completenessPct == null ? '–' : `${fmt(q.completenessPct, 0)}%`, q.fields.map((f) => `${f.label} (${f.missing})`).join(', ') || 'Nothing missing'])}
              />
            ) : (
              <p className="text-sm text-brand-muted">No records in this period.</p>
            )}
          </Section>
        </div>
      )}
    </div>
  )
}

function groupBy(rows, keyFn, valueField) {
  const m = new Map()
  for (const r of rows) {
    const k = keyFn(r) || 'Not recorded'
    m.set(k, (m.get(k) || 0) + (Number(r[valueField]) || 0))
  }
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
}
