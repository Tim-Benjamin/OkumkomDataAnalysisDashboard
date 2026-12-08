import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, CircleDashed, Loader2, Pencil, Plus, X, XCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { typesFor } from '../lib/recordTypes'
import { formatDate, formatMonth, monthRange, thisMonth, todayISO } from '../lib/dates'
import { dataQuality } from '../lib/metrics'
import { useRecords } from '../lib/useRecords'
import { onRefsChanged } from '../lib/refCache'
import { DISCREPANCY_STATUS, DISCREPANCY_TYPE, KPIS, SOURCE_TYPE, UNIT_LABEL, discrepancyKpi, isQuarterEnd, kpiStatus, targetText } from '../lib/quality'
import { PageHeader } from '../components/ui'
import { fmt } from '../components/charts'
import RecordForm from '../components/records/RecordForm'
import GapList from '../components/GapList'
import { gapsFromRecords } from '../lib/gaps'

const TABS = [
  { key: 'discrepancies', label: 'Discrepancy register' },
  { key: 'sources', label: 'Data sources' },
  { key: 'kpis', label: 'KPI tracker', perm: 'quality.edit' },
  { key: 'completeness', label: 'Completeness' },
  { key: 'gaps', label: 'Gaps' },
]

const WS_LABEL = { bsf: 'BSF', ffaa: 'FFAA' }

const STATUS_STYLE = {
  open: 'bg-brand-orange/20 text-[#7a4f00]',
  in_progress: 'bg-[#5A63C9]/10 text-[#3d45a0]',
  awaiting_approval: 'bg-[#5A63C9]/10 text-[#3d45a0]',
  resolved: 'bg-brand-green/[0.12] text-brand-green',
  approved: 'bg-brand-green/[0.12] text-brand-green',
  requested: 'bg-brand-orange/20 text-[#7a4f00]',
  not_available: 'bg-red-100 text-red-700',
}

function Pill({ value, options }) {
  const label = options ? options.find((o) => o.value === value)?.label ?? value : value
  return <span className={`badge whitespace-nowrap ${STATUS_STYLE[value] || 'bg-brand-cream text-brand-ink'}`}>{label}</span>
}

function useTable(table, order) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [v, setV] = useState(0)
  useEffect(() => onRefsChanged((t) => t === table && setV((x) => x + 1)), [table])
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from(table).select('*').order(order, { ascending: false }).limit(2000)
    if (e) setError(e.message.includes('does not exist') ? 'The database needs updating: run supabase/migrations/006_data_quality.sql (SETUP.md, step 13).' : e.message)
    setRows(data || [])
  }, [table, order])
  useEffect(() => {
    load()
  }, [load, v])
  return { rows, error, reload: load }
}

function FormPanel({ open, type, editing, onClose, onSaved }) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mb-4 overflow-hidden">
          <RecordForm
            type={type}
            editing={editing}
            onSaved={() => {
              onSaved?.()
              if (editing) onClose()
            }}
            onCancelEdit={onClose}
          />
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// ------------------------------------------------------------------ discrepancies
function Discrepancies({ canEdit }) {
  const { rows, error } = useTable('dq_discrepancies', 'identified_on')
  const [filter, setFilter] = useState('active')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const today = todayISO()
  const month = thisMonth()

  const stats = useMemo(() => {
    const r = rows || []
    const active = r.filter((x) => x.status !== 'resolved')
    const [a, b] = monthRange(month)
    const thisM = r.filter((x) => x.identified_on >= a && x.identified_on < b)
    return {
      active: active.length,
      overdue: active.filter((x) => !x.follow_up_assigned_on && x.follow_up_due && x.follow_up_due < today).length,
      resolvedThisMonth: r.filter((x) => x.resolved_on && x.resolved_on >= a && x.resolved_on < b).length,
      kpi12: discrepancyKpi(thisM),
    }
  }, [rows, today, month])

  const shown = (rows || []).filter((r) => (filter === 'active' ? r.status !== 'resolved' : filter === 'all' ? true : r.status === filter))

  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Open', stats.active, null],
          ['Follow-up overdue', stats.overdue, stats.overdue ? 'text-[#B4441B]' : null],
          [`Resolved in ${formatMonth(month)}`, stats.resolvedThisMonth, null],
          [`KPI 12, ${formatMonth(month)}`, stats.kpi12 == null ? '–' : `${fmt(stats.kpi12)}%`, null],
        ].map(([label, value, cls]) => (
          <div key={label} className="card p-4">
            <p className="text-xs font-bold uppercase tracking-[0.1em] text-brand-muted">{label}</p>
            <p className={`mt-1 text-2xl font-extrabold ${cls || ''}`}>{value}</p>
          </div>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap gap-1 rounded-[22px] bg-brand-paper p-1 shadow-card">
          {[{ value: 'active', label: 'Not resolved' }, ...DISCREPANCY_STATUS, { value: 'all', label: 'All' }].map((o) => (
            <button key={o.value} onClick={() => setFilter(o.value)} className={`relative rounded-pill px-3 py-1.5 text-xs font-semibold ${filter === o.value ? 'text-white' : 'text-brand-muted'}`}>
              {filter === o.value && <motion.span layoutId="dq-filter" className="absolute inset-0 rounded-pill bg-brand-ink" />}
              <span className="relative z-10">{o.label}</span>
            </button>
          ))}
        </div>
        {canEdit && !formOpen && (
          <button className="btn-orange" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus size={15} /> Log a discrepancy</button>
        )}
        {formOpen && !editing && <button className="btn-ghost" onClick={() => setFormOpen(false)}><X size={15} /> Close form</button>}
      </div>

      <FormPanel open={formOpen} type={DISCREPANCY_TYPE} editing={editing} onClose={() => { setFormOpen(false); setEditing(null) }} />

      {error && <p className="mb-4 rounded-xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</p>}
      <div className="card overflow-hidden">
        {rows === null ? (
          <p className="flex items-center gap-2 p-6 text-sm text-brand-muted"><Loader2 size={15} className="animate-spin" /> Loading…</p>
        ) : shown.length === 0 ? (
          <p className="p-8 text-center text-sm text-brand-muted">{rows.length ? 'Nothing with this status.' : 'No discrepancies logged yet.'}</p>
        ) : (
          <div className="overflow-x-auto" data-lenis-prevent>
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="bg-brand-cream/60 text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                  {['Identified', 'Where', 'Dataset', 'Description', 'Responsible', 'Follow-up due', 'Status', ''].map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-2.5">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const overdue = r.status !== 'resolved' && !r.follow_up_assigned_on && r.follow_up_due && r.follow_up_due < today
                  return (
                    <tr key={r.id} className={`border-t border-brand-line/60 align-top ${editing?.id === r.id ? 'bg-brand-orange/10' : ''}`}>
                      <td className="whitespace-nowrap px-4 py-2.5">{formatDate(r.identified_on)}</td>
                      <td className="px-4 py-2.5">{WS_LABEL[r.workspace]}</td>
                      <td className="px-4 py-2.5">{r.dataset}</td>
                      <td className="max-w-[340px] px-4 py-2.5">
                        <p>{r.description}</p>
                        {r.corrective_action && <p className="mt-1 text-xs text-brand-muted">Action: {r.corrective_action}</p>}
                      </td>
                      <td className="px-4 py-2.5">{r.responsible || <span className="text-brand-muted">Not assigned</span>}</td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        {r.follow_up_due ? formatDate(r.follow_up_due) : '–'}
                        {overdue && <p className="flex items-center gap-1 text-xs font-semibold text-[#B4441B]"><AlertTriangle size={12} /> Overdue</p>}
                        {r.follow_up_assigned_on && <p className="text-xs text-brand-muted">Assigned {formatDate(r.follow_up_assigned_on)}</p>}
                      </td>
                      <td className="px-4 py-2.5">
                        <Pill value={r.status} options={DISCREPANCY_STATUS} />
                        {r.resolved_on && <p className="mt-1 text-xs text-brand-muted">{formatDate(r.resolved_on)}</p>}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canEdit && (
                          <button className="rounded-full p-1.5 text-brand-muted hover:bg-brand-ink/5 hover:text-brand-ink" aria-label="Edit" onClick={() => { setEditing(r); setFormOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                            <Pencil size={15} />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-brand-muted">Follow-up due = 2 working days (Mon to Fri) after the date identified. Public holidays are not excluded, so adjust the date by hand around holidays.</p>
    </div>
  )
}

// ------------------------------------------------------------------ data sources
function Sources({ canEdit }) {
  const { rows, error } = useTable('dq_data_sources', 'created_at')
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  return (
    <div>
      <div className="mb-4 flex justify-end">
        {canEdit && !formOpen && <button className="btn-orange" onClick={() => { setEditing(null); setFormOpen(true) }}><Plus size={15} /> Add a data source</button>}
        {formOpen && !editing && <button className="btn-ghost" onClick={() => setFormOpen(false)}><X size={15} /> Close form</button>}
      </div>
      <FormPanel open={formOpen} type={SOURCE_TYPE} editing={editing} onClose={() => { setFormOpen(false); setEditing(null) }} />
      {error && <p className="mb-4 rounded-xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</p>}
      <div className="grid gap-3 lg:grid-cols-2">
        {(rows || []).map((r, i) => (
          <motion.div key={r.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.1em] text-brand-green">{WS_LABEL[r.workspace]}</p>
                <p className="font-bold">{r.name}</p>
              </div>
              <div className="flex items-center gap-1">
                <Pill value={r.access_status} options={SOURCE_TYPE.fields.find((f) => f.name === 'access_status').options} />
                {canEdit && (
                  <button className="rounded-full p-1.5 text-brand-muted hover:bg-brand-ink/5" aria-label="Edit" onClick={() => { setEditing(r); setFormOpen(true); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
                    <Pencil size={15} />
                  </button>
                )}
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              {[
                ['Origin', r.origin],
                ['Submitted by', r.responsible],
                ['Frequency', r.frequency],
                ['Format', r.format],
                ['Last received', r.last_received ? formatDate(r.last_received) : null],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-muted">{k}</dt>
                  <dd>{v || '–'}</dd>
                </div>
              ))}
            </dl>
            {r.remarks && <p className="mt-3 border-t border-brand-line/60 pt-3 text-xs text-brand-muted">{r.remarks}</p>}
          </motion.div>
        ))}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ KPI tracker
const KPI_STATUS = {
  met: { label: 'Met', icon: CheckCircle2, cls: 'bg-brand-green/[0.12] text-brand-green' },
  below: { label: 'Below target', icon: XCircle, cls: 'bg-[#B4441B]/10 text-[#B4441B]' },
  not_started: { label: 'Not entered', icon: CircleDashed, cls: 'bg-brand-ink/[0.06] text-brand-muted' },
  quarterly: { label: 'Quarter end', icon: CircleDashed, cls: 'bg-brand-ink/[0.06] text-brand-muted' },
}

function KpiTracker({ month, setMonth, completeness }) {
  const [entries, setEntries] = useState({})
  const [draft, setDraft] = useState({})
  const [saving, setSaving] = useState(null)
  const [error, setError] = useState(null)
  const [kpi12, setKpi12] = useState(null)

  useEffect(() => {
    let alive = true
    setDraft({})
    ;(async () => {
      const [a, b] = monthRange(month)
      const [{ data, error: e }, { data: disc }] = await Promise.all([
        supabase.from('dq_kpi_entries').select('*').eq('month', month),
        supabase.from('dq_discrepancies').select('follow_up_due, follow_up_assigned_on').gte('identified_on', a).lt('identified_on', b),
      ])
      if (!alive) return
      if (e) setError(e.message)
      setEntries(Object.fromEntries((data || []).map((r) => [r.kpi_no, r])))
      setKpi12(discrepancyKpi(disc || []))
    })()
    return () => {
      alive = false
    }
  }, [month])

  const value = (k, field) => draft[k.no]?.[field] ?? (entries[k.no]?.[field] == null ? '' : String(entries[k.no][field]))
  const setVal = (k, field, v) => setDraft((d) => ({ ...d, [k.no]: { ...d[k.no], [field]: v } }))
  const dirty = (k) => draft[k.no] && Object.keys(draft[k.no]).some((f) => draft[k.no][f] !== (entries[k.no]?.[f] == null ? '' : String(entries[k.no][f])))

  const save = async (k, override) => {
    if (!override && !dirty(k)) return
    setSaving(k.no)
    setError(null)
    const actual = override?.actual ?? value(k, 'actual')
    const payload = { month, kpi_no: k.no, actual: actual === '' ? null : Number(actual), evidence: value(k, 'evidence') || null }
    const { data, error: e } = await supabase.from('dq_kpi_entries').upsert(payload, { onConflict: 'month,kpi_no' }).select().single()
    setSaving(null)
    if (e) return setError(e.message)
    setEntries((x) => ({ ...x, [k.no]: data }))
    setDraft((d) => {
      const n = { ...d }
      delete n[k.no]
      return n
    })
  }

  const suggestion = (k) => (k.auto === 'completeness' ? completeness : k.auto === 'discrepancies' ? kpi12 : null)
  const statuses = KPIS.map((k) => kpiStatus(k, value(k, 'actual'), month))
  const count = (s) => statuses.filter((x) => x === s).length

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 rounded-pill bg-brand-paper px-3 py-1.5 shadow-card">
          <span className="text-sm text-brand-muted">Month</span>
          <input type="month" className="bg-transparent text-sm font-semibold outline-none" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className="badge bg-brand-green/[0.12] text-brand-green">{count('met')} met</span>
          <span className="badge bg-[#B4441B]/10 text-[#B4441B]">{count('below')} below target</span>
          <span className="badge bg-brand-ink/[0.06] text-brand-muted">{count('not_started')} not entered</span>
        </div>
      </div>
      <div className="mb-4 h-2 overflow-hidden rounded-pill bg-brand-line/60">
        <motion.div className="h-full rounded-pill bg-brand-green" animate={{ width: `${(count('met') / statuses.filter((s) => s !== 'quarterly').length) * 100}%` }} transition={{ duration: 0.8 }} />
      </div>
      {error && <p className="mb-4 rounded-xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto" data-lenis-prevent>
          <table className="w-full min-w-[1000px] text-sm">
            <thead>
              <tr className="bg-brand-cream/60 text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                {['#', 'Performance area', 'Target', `Actual, ${formatMonth(month)}`, 'Status', 'Evidence / notes'].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-2.5">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {KPIS.map((k, i) => {
                const s = KPI_STATUS[statuses[i]]
                const Icon = s.icon
                const sug = suggestion(k)
                const offQuarter = k.quarterly && !isQuarterEnd(month)
                return (
                  <tr key={k.no} className="border-t border-brand-line/60 align-top">
                    <td className="px-4 py-3 font-bold text-brand-muted">{k.no}</td>
                    <td className="max-w-[300px] px-4 py-3">
                      <p className="font-semibold">{k.area}</p>
                      <p className="text-xs text-brand-muted">{k.target}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 font-semibold">{targetText(k)}</td>
                    <td className="px-4 py-3">
                      {offQuarter ? (
                        <p className="w-40 text-xs text-brand-muted">Enter the quarter's total in {['Mar', 'Jun', 'Sep', 'Dec'][Math.floor((Number(month.slice(5)) - 1) / 3)]}</p>
                      ) : (
                        <div className="w-44">
                          <div className="relative">
                            <input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              className={`input pr-20 ${dirty(k) ? 'border-brand-orange' : ''}`}
                              value={value(k, 'actual')}
                              onChange={(e) => setVal(k, 'actual', e.target.value)}
                              onBlur={() => save(k)}
                              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                              onWheel={(e) => e.currentTarget.blur()}
                            />
                            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-brand-muted">{UNIT_LABEL[k.unit]}</span>
                          </div>
                          {sug != null && (
                            <button type="button" className="mt-1 text-[11px] font-semibold text-brand-green underline-offset-2 hover:underline" onClick={() => save(k, { actual: sug.toFixed(1) })}>
                              From the app: {fmt(sug, 1)}% · use it
                            </button>
                          )}
                          {saving === k.no && <p className="mt-1 text-[11px] text-brand-muted">Saving…</p>}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge whitespace-nowrap ${s.cls}`}><Icon size={12} /> {s.label}</span>
                    </td>
                    <td className="px-4 py-3">
                      <input className={`input min-w-[220px] ${dirty(k) ? 'border-brand-orange' : ''}`} placeholder={k.evidence} value={value(k, 'evidence')} onChange={(e) => setVal(k, 'evidence', e.target.value)} onBlur={() => save(k)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="mt-3 text-xs text-brand-muted">
        Values save when you leave the box. KPI 11: enter the working day of the following month the report was submitted (e.g. 2). KPI 18: enter the number of unauthorised disclosures; 0 is the target. Targets are the job offer's wording; the first month sets the baseline, and your supervisor documents any adjustment.
      </p>
    </div>
  )
}

// ------------------------------------------------------------------ completeness
function Completeness({ month, setMonth, bsf, ffaa }) {
  return (
    <div>
      <label className="mb-4 inline-flex items-center gap-2 rounded-pill bg-brand-paper px-3 py-1.5 shadow-card">
        <span className="text-sm text-brand-muted">Month</span>
        <input type="month" className="bg-transparent text-sm font-semibold outline-none" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </label>
      <div className="grid gap-4 xl:grid-cols-2">
        {[
          ['Okumkom BSF Farm', bsf],
          ['Food For All Africa', ffaa],
        ].map(([title, q]) => (
          <div key={title} className="card p-5">
            <p className="mb-3 font-bold">{title}</p>
            {q === null ? (
              <p className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={15} className="animate-spin" /> Loading…</p>
            ) : q.length === 0 ? (
              <p className="text-sm text-brand-muted">No records in {formatMonth(month)}.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {q.map((t) => (
                  <div key={t.key}>
                    <div className="mb-1 flex items-baseline justify-between text-sm">
                      <span className="font-semibold">{t.label} <span className="font-normal text-brand-muted">· {t.records} records</span></span>
                      <span className="font-bold tabular-nums">{t.completenessPct == null ? '–' : `${fmt(t.completenessPct)}%`}</span>
                    </div>
                    <div className="h-2 rounded-pill bg-brand-line/50">
                      <motion.div className={`h-full rounded-pill ${t.completenessPct >= 98 ? 'bg-brand-green' : 'bg-[#C97A00]'}`} initial={{ width: 0 }} animate={{ width: `${t.completenessPct ?? 0}%` }} transition={{ duration: 0.8 }} />
                    </div>
                    {t.fields.length > 0 && <p className="mt-1 text-xs text-brand-muted">Missing: {t.fields.map((f) => `${f.label} (${f.missing})`).join(', ')}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-brand-muted">Completeness = share of the fields reports rely on that are filled in. Required fields are always filled because forms and imports refuse rows without them. Green = at least 98% (KPI 2).</p>
    </div>
  )
}

// ------------------------------------------------------------------ gaps
function Gaps({ month, setMonth, bsf, ffaa }) {
  const today = todayISO()
  return (
    <div>
      <label className="mb-4 inline-flex items-center gap-2 rounded-pill bg-brand-paper px-3 py-1.5 shadow-card">
        <span className="text-sm text-brand-muted">Month</span>
        <input type="month" className="bg-transparent text-sm font-semibold outline-none" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
      </label>
      <div className="grid gap-4 xl:grid-cols-2">
        {[
          ['Okumkom BSF Farm', 'bsf', bsf],
          ['Food For All Africa', 'ffaa', ffaa],
        ]
          .filter(([, , r]) => r)
          .map(([title, ws, r]) =>
            r.loading ? (
              <div key={ws} className="card p-5">
                <p className="mb-3 font-bold">{title}</p>
                <p className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={15} className="animate-spin" /> Loading…</p>
              </div>
            ) : (
              <GapList
                key={ws}
                title={title}
                gaps={gapsFromRecords(ws, r.data, month, today)}
                empty={`Nothing looks missing in ${formatMonth(month)}.`}
              />
            ),
          )}
      </div>
      <p className="mt-3 text-xs text-brand-muted">
        Only finished weeks (Monday to Sunday) with at least 5 days in the month are checked. A gap is a hint, not an error: if nothing happened that week, there is nothing to fix. Feeding gaps count only batches that were in the rearing trays (first feeding to harvest) for at least 3 days of that week.
      </p>
    </div>
  )
}

// ------------------------------------------------------------------ page
export default function Quality() {
  const { can } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabs = TABS.filter((t) => !t.perm || can(t.perm))
  const tab = tabs.find((t) => t.key === params.get('tab')) || tabs[0]
  const [month, setMonth] = useState(thisMonth())
  const canEditDisc = can('bsf.edit') || can('ffaa.edit') || can('quality.edit')

  const range = monthRange(month)
  const needData = tab.key === 'kpis' || tab.key === 'completeness' || tab.key === 'gaps'
  const bsf = useRecords('bsf', needData && can('bsf.view') ? range[0] : null, range[1])
  const ffaa = useRecords('ffaa', needData && can('ffaa.view') ? range[0] : null, range[1])
  const qB = can('bsf.view') ? (bsf.loading ? null : dataQuality(bsf.data, typesFor('bsf'))) : []
  const qF = can('ffaa.view') ? (ffaa.loading ? null : dataQuality(ffaa.data, typesFor('ffaa'))) : []
  const overall = useMemo(() => {
    const all = [...(qB || []), ...(qF || [])].filter((q) => q.completenessPct != null)
    const n = all.reduce((a, q) => a + q.records, 0)
    return n ? all.reduce((a, q) => a + q.completenessPct * q.records, 0) / n : null
  }, [qB, qF])

  return (
    <div>
      <PageHeader eyebrow="Data quality" title="Data quality" subtitle="The discrepancy register, the data-source register and the monthly KPIs from the Data Analyst job description, kept up to date in one place." />
      <div className="mb-6 inline-flex flex-wrap gap-1 rounded-[24px] bg-brand-paper p-1 shadow-card">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => setParams({ tab: t.key }, { replace: true })} className={`relative whitespace-nowrap rounded-pill px-4 py-2 text-sm font-semibold ${tab.key === t.key ? 'text-white' : 'text-brand-muted hover:text-brand-ink'}`}>
            {tab.key === t.key && <motion.span layoutId="dq-tab" className="absolute inset-0 rounded-pill bg-brand-green" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <span className="relative z-10">{t.label}</span>
          </button>
        ))}
      </div>

      <motion.div key={tab.key} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
        {tab.key === 'discrepancies' && <Discrepancies canEdit={canEditDisc} />}
        {tab.key === 'sources' && <Sources canEdit={can('quality.edit')} />}
        {tab.key === 'kpis' && <KpiTracker month={month} setMonth={setMonth} completeness={overall} />}
        {tab.key === 'completeness' && <Completeness month={month} setMonth={setMonth} bsf={qB} ffaa={qF} />}
        {tab.key === 'gaps' && <Gaps month={month} setMonth={setMonth} bsf={can('bsf.view') ? bsf : null} ffaa={can('ffaa.view') ? ffaa : null} />}
      </motion.div>
    </div>
  )
}
