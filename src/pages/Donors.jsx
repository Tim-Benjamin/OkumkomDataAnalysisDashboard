import { useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { useNavigate } from 'react-router-dom'
import { CalendarClock, ChevronRight, Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fetchAll } from '../lib/useRecords'
import { onRefsChanged } from '../lib/refCache'
import { donorSummary, SHORT_DATED_DAYS } from '../lib/ffaa'
import { todayISO } from '../lib/dates'
import { addDays } from '../lib/periods'
import { PageHeader } from '../components/ui'
import { ChartCard, Kpi, RankedBars, fmt } from '../components/charts'

export const RECEIPT_COLUMNS =
  'id, received_on, receipt_type, partner_id, product_id, category_id, unit, quantity, kg_per_unit, total_kg, value_total_ghs, expiry_date, expiry_type, partner_id__ref:ref_partners(name, kind), product_id__ref:ffaa_products(name), category_id__ref:ffaa_categories(name)'

export function useReceipts(from, to, partnerId) {
  const [state, setState] = useState({ loading: true, rows: null, error: null })
  const [version, setVersion] = useState(0)
  useEffect(() => onRefsChanged(() => setVersion((v) => v + 1)), [])
  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true }))
    fetchAll(() => {
      let q = supabase.from('ffaa_stock_receipts').select(RECEIPT_COLUMNS).gte('received_on', from).lte('received_on', to).order('received_on').order('id')
      if (partnerId) q = q.eq('partner_id', partnerId)
      return q
    })
      .then((rows) => alive && setState({ loading: false, rows, error: null }))
      .catch((e) => alive && setState({ loading: false, rows: null, error: e.message }))
    return () => {
      alive = false
    }
  }, [from, to, partnerId, version])
  return state
}

export function periodPresets(today = todayISO()) {
  return [
    { key: 'month', label: 'This month', from: `${today.slice(0, 7)}-01`, to: today },
    { key: '3m', label: 'Last 3 months', from: addDays(today, -91), to: today },
    { key: 'oct', label: 'Since Oct 2026', from: '2026-10-01', to: today },
    { key: 'year', label: 'This year', from: `${today.slice(0, 4)}-01-01`, to: today },
  ]
}

export function PeriodPicker({ range, setRange }) {
  const presets = periodPresets()
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="inline-flex flex-wrap rounded-pill bg-brand-paper p-1 shadow-card">
        {presets.map((p) => (
          <button key={p.key} onClick={() => setRange({ from: p.from, to: p.to })} className={`rounded-pill px-3 py-1.5 text-xs font-semibold ${range.from === p.from && range.to === p.to ? 'bg-brand-ink text-white' : 'text-brand-muted hover:text-brand-ink'}`}>
            {p.label}
          </button>
        ))}
      </div>
      <input type="date" className="input w-auto py-1.5" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} aria-label="From" />
      <input type="date" className="input w-auto py-1.5" value={range.to} min={range.from} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} aria-label="To" />
    </div>
  )
}

const KIND_LABEL = { donor: 'Donor', supplier: 'Supplier', agency: 'Agency', school: 'School' }

export default function Donors() {
  const [range, setRange] = useState(() => ({ from: '2026-10-01', to: todayISO() }))
  const { loading, rows, error } = useReceipts(range.from, range.to)
  const navigate = useNavigate()
  const [sort, setSort] = useState('kg')

  const view = useMemo(() => {
    if (!rows) return null
    const list = donorSummary(rows)
    const dated = list.filter((d) => d.dated >= 3 && d.problemPct != null)
    const totalDated = list.reduce((a, d) => a + d.dated, 0)
    const problems = list.reduce((a, d) => a + d.expired + d.short, 0)
    return {
      list,
      worst: dated.map((d) => ({ name: d.name, value: d.problemPct })).sort((a, b) => b.value - a.value).filter((d) => d.value > 0),
      problemPct: totalDated ? (problems / totalDated) * 100 : null,
      expired: list.reduce((a, d) => a + d.expired, 0),
      short: list.reduce((a, d) => a + d.short, 0),
      undated: list.reduce((a, d) => a + d.undated, 0),
    }
  }, [rows])

  const sorted = useMemo(() => {
    if (!view) return []
    const key = { kg: (d) => -d.kg, value: (d) => -d.valueGhs, lines: (d) => -d.lines, score: (d) => -(d.problemPct ?? -1), name: (d) => d.name.toLowerCase() }[sort]
    return [...view.list].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
  }, [view, sort])

  const Th = ({ k, children, right }) => (
    <th className={`whitespace-nowrap px-3 py-2 ${right ? 'text-right' : ''}`}>
      <button onClick={() => setSort(k)} className={`uppercase ${sort === k ? 'text-brand-ink' : ''}`}>{children}{sort === k ? ' ↓' : ''}</button>
    </th>
  )

  return (
    <div>
      <PageHeader
        eyebrow="Food For All Africa"
        title="Donors and suppliers"
        subtitle="What each one gave, its value and meals, and how often their food arrives expired or close to its date. Open one for a printable statement."
        actions={<PeriodPicker range={range} setRange={setRange} />}
      />
      {loading && !rows && <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading…</div>}
      {error && <div className="rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</div>}

      {view && (
        <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.06 } } }}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi label="Donors and suppliers" value={view.list.length} note={`${rows.length} lines received`} />
            <Kpi label="Arrived expired" value={view.expired} note="Lines with a date before the day received" />
            <Kpi label={`Short-dated (< ${SHORT_DATED_DAYS} days)`} value={view.short} note="Must go out fast" />
            <Kpi label="Expiry problems" value={view.problemPct} decimals={0} unit="%" note={`Of dated lines · ${view.undated} lines have no date`} />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1.6fr]">
            <ChartCard
              title="Expiry problems by donor"
              subtitle={`Share of dated lines that arrived expired or with < ${SHORT_DATED_DAYS} days left (donors with 3+ dated lines)`}
              empty={view.worst.length ? null : 'No expiry problems in this period'}
            >
              <RankedBars items={view.worst} unit="%" max={8} showShare={false} />
            </ChartCard>

            <motion.div variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }} className="card p-5">
              <p className="font-bold">All donors and suppliers</p>
              <div className="mt-3 overflow-x-auto" data-lenis-prevent>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-brand-line text-left text-[11px] font-bold tracking-[0.08em] text-brand-muted">
                      <Th k="name">Name</Th>
                      <Th k="lines" right>Lines</Th>
                      <Th k="kg" right>kg</Th>
                      <Th k="value" right>Value (GHS)</Th>
                      <th className="px-3 py-2 text-right uppercase">Meals</th>
                      <Th k="score" right>Expiry problems</Th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {sorted.map((d) => (
                      <tr key={d.id || 'none'} onClick={() => d.id && navigate(`/ffaa/donors/${d.id}?from=${range.from}&to=${range.to}`)} className={`border-b border-brand-line/50 last:border-0 ${d.id ? 'cursor-pointer hover:bg-brand-cream' : ''}`}>
                        <td className="px-3 py-2">
                          <p className="font-semibold">{d.name}</p>
                          <p className="text-xs text-brand-muted">{KIND_LABEL[d.kind] || ''}{d.purchased && d.donated ? ' · donated and sold' : ''}</p>
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{d.lines}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(d.kg, 1)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(d.valueGhs)}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmt(d.meals)}</td>
                        <td className="px-3 py-2 text-right">
                          {d.problemPct == null ? (
                            <span className="text-xs text-brand-muted">No dates</span>
                          ) : (
                            <span className={`badge ${d.problemPct >= 25 ? 'bg-red-100 text-red-700' : d.problemPct > 0 ? 'bg-brand-orange/20 text-[#7a4f00]' : 'bg-brand-green/[0.12] text-brand-green'}`}>
                              {fmt(d.problemPct, 0)}% <span className="font-normal">({d.expired} exp, {d.short} short)</span>
                            </span>
                          )}
                        </td>
                        <td className="px-2 text-brand-muted">{d.id && <ChevronRight size={15} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-xs text-brand-muted"><CalendarClock size={13} /> "exp" arrived past its date; "short" had fewer than {SHORT_DATED_DAYS} days left.</p>
            </motion.div>
          </div>
        </motion.div>
      )}
    </div>
  )
}
