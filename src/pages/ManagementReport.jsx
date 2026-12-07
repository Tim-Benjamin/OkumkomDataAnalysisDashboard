import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Loader2, Printer, Save } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useRecords } from '../lib/useRecords'
import { bsfTotals, dataQuality, ffaaTotals, pctChange } from '../lib/metrics'
import { typesFor } from '../lib/recordTypes'
import { monthRange, formatDate, formatMonth, todayISO } from '../lib/dates'
import { KPIS, kpiStatus, targetText, discrepancyKpi } from '../lib/quality'
import { TARGET_METRICS, targetsFor } from '../lib/targets'
import { useBatches } from '../lib/useBatches'
import { donorSummary } from '../lib/ffaa'
import { useAuth } from '../context/AuthContext'
import { useTargets } from '../components/Targets'
import { Logo } from '../components/ui'
import { fmt } from '../components/charts'
import { slice } from './Overview'

const prevMonthOf = (m) => {
  const [y, mo] = m.split('-').map(Number)
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`
}

function Section({ title, children, note }) {
  return (
    <section className="report-section mt-8">
      <h2 className="border-b-2 border-brand-green pb-1 text-lg font-extrabold">{title}</h2>
      {note && <p className="mt-1 text-xs text-brand-muted">{note}</p>}
      <div className="mt-3">{children}</div>
    </section>
  )
}

function Figures({ rows }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-brand-line text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
          <th className="py-1.5 pr-3">Figure</th>
          <th className="py-1.5 pr-3 text-right">This month</th>
          <th className="py-1.5 pr-3 text-right">Last month</th>
          <th className="py-1.5 pr-3 text-right">Change</th>
          <th className="py-1.5 text-right">Target</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const ch = pctChange(r.now, r.before)
          const good = ch == null || Math.abs(ch) < 0.5 ? null : (ch > 0) === (r.dir !== 'down')
          const met = r.target == null || r.now == null ? null : r.dir === 'down' ? r.now <= r.target : r.now >= r.target
          return (
            <tr key={r.label} className="border-b border-brand-line/50">
              <td className="py-1.5 pr-3">{r.label}</td>
              <td className="py-1.5 pr-3 text-right font-semibold tabular-nums">{r.now == null ? '–' : `${fmt(r.now, r.d ?? 0)} ${r.unit}`}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums text-brand-muted">{r.before == null ? '–' : fmt(r.before, r.d ?? 0)}</td>
              <td className={`py-1.5 pr-3 text-right tabular-nums ${good == null ? 'text-brand-muted' : good ? 'text-brand-green' : 'text-[#B4441B]'}`}>
                {ch == null ? '–' : `${ch > 0 ? '+' : ''}${fmt(ch, 0)}%`}
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {r.target == null ? <span className="text-brand-muted">–</span> : <span className={met ? 'text-brand-green' : 'text-[#B4441B]'}>{fmt(r.target, r.d ?? 0)} {met ? '✓' : '✗'}</span>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Note({ month, section, canEdit, placeholder }) {
  const [text, setText] = useState('')
  const [saved, setSaved] = useState('')
  const [state, setState] = useState(null)
  useEffect(() => {
    setState('loading')
    supabase
      .from('report_notes')
      .select('body')
      .eq('month', month)
      .eq('section', section)
      .maybeSingle()
      .then(({ data, error }) => {
        setText(data?.body || '')
        setSaved(data?.body || '')
        setState(error ? 'missing' : null)
      })
  }, [month, section])
  const save = async () => {
    setState('saving')
    const { error } = await supabase.from('report_notes').upsert({ month, section, body: text }, { onConflict: 'month,section' })
    setState(error ? 'error' : 'saved')
    if (!error) setSaved(text)
  }
  if (!canEdit) return text ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p> : <p className="text-sm text-brand-muted">No comments.</p>
  return (
    <div>
      <textarea
        className="input min-h-[96px] resize-y leading-relaxed print:border-0 print:p-0"
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={state === 'loading'}
      />
      <div className="no-print mt-2 flex items-center gap-3">
        <button className="btn-ghost py-1.5" onClick={save} disabled={state === 'saving' || text === saved}><Save size={14} /> Save comments</button>
        <span className="text-xs text-brand-muted">
          {state === 'saved' && text === saved ? 'Saved.' : state === 'error' ? 'Could not save.' : state === 'missing' ? 'Run migration 007 to save comments.' : text !== saved ? 'Not saved yet.' : ''}
        </span>
      </div>
    </div>
  )
}

export default function ManagementReport() {
  const { can, profile } = useAuth()
  const today = todayISO()
  const [month, setMonth] = useState(() => (Number(today.slice(8, 10)) <= 10 ? prevMonthOf(today.slice(0, 7)) : today.slice(0, 7)))
  const prev = prevMonthOf(month)
  const from = monthRange(prev)[0]
  const to = monthRange(month)[1]
  const bsf = useRecords('bsf', from, to)
  const ffaa = useRecords('ffaa', from, to)
  const bsfTargets = useTargets('bsf')
  const ffaaTargets = useTargets('ffaa')
  const { batches } = useBatches()
  const showBsf = can('bsf.view')
  const showFfaa = can('ffaa.view')
  const canEdit = can('quality.edit')
  const [dq, setDq] = useState(null)

  useEffect(() => {
    const [a, b] = monthRange(month)
    Promise.all([
      supabase.from('dq_discrepancies').select('*').order('identified_on'),
      supabase.from('dq_kpi_entries').select('*').eq('month', month),
      supabase.from('import_runs').select('file_name, workspace, month, rows_imported, created_at').gte('created_at', `${a}T00:00:00`).lt('created_at', `${addMonth(b)}T00:00:00`).order('created_at'),
    ]).then(([d, k, i]) => setDq({ discrepancies: d.data || [], kpis: k.data || [], imports: (i.data || []).filter((r) => !r.month || r.month === month || r.created_at.slice(0, 7) === month) }))
  }, [month])

  const view = useMemo(() => {
    if (bsf.loading || ffaa.loading) return null
    const cur = monthRange(month)
    const before = monthRange(prev)
    const b = { now: bsfTotals(slice('bsf', bsf.data, cur)), before: bsfTotals(slice('bsf', bsf.data, before)) }
    const fNow = slice('ffaa', ffaa.data, cur)
    const f = { now: ffaaTotals(fNow), before: ffaaTotals(slice('ffaa', ffaa.data, before)) }
    const quality = [...dataQuality(slice('bsf', bsf.data, cur), typesFor('bsf')), ...dataQuality(fNow, typesFor('ffaa'))]
    return { b, f, donors: donorSummary(fNow.receipts || []), quality }
  }, [bsf, ffaa, month, prev])

  const tB = bsfTargets.rows ? targetsFor(bsfTargets.rows, 'bsf', month) : {}
  const tF = ffaaTargets.rows ? targetsFor(ffaaTargets.rows, 'ffaa', month) : {}
  const rowsFor = (ws, totals, targets) =>
    TARGET_METRICS[ws].map((m) => ({ label: m.label, unit: m.unit, d: m.decimals, dir: m.dir, now: totals.now[m.key] ?? null, before: totals.before[m.key] ?? null, target: targets[m.key]?.value ?? null }))

  const [mFrom, mTo] = monthRange(month)
  const harvestedThisMonth = (batches || []).filter((b) => b.harvests.some((h) => h.harvested_on >= mFrom && h.harvested_on < mTo))
  const flagged = (batches || []).filter((b) => b.flags.length)
  const open = (dq?.discrepancies || []).filter((d) => d.status !== 'resolved')
  const identified = (dq?.discrepancies || []).filter((d) => d.identified_on >= mFrom && d.identified_on < mTo)
  const kpiRows = KPIS.map((k) => {
    let actual = dq?.kpis.find((e) => e.kpi_no === k.no)?.actual ?? null
    if (actual == null && k.auto === 'discrepancies') actual = discrepancyKpi(identified)
    if (actual == null && k.auto === 'completeness' && view?.quality.length) {
      const q = view.quality.filter((x) => x.completenessPct != null)
      actual = q.length ? q.reduce((a, x) => a + x.completenessPct * x.records, 0) / q.reduce((a, x) => a + x.records, 0) : null
    }
    return { ...k, actual, status: kpiStatus(k, actual, month) }
  })
  const kpiCount = (s) => kpiRows.filter((k) => k.status === s).length
  const loading = !view || !dq

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-green">Reports</p>
          <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">Monthly management report</h1>
          <p className="mt-1 text-sm text-brand-muted">Both workspaces, the change from last month, targets, data quality and your comments, ready to print or save as PDF.</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="month" className="input w-auto" value={month} max={today.slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          <button className="btn-green" onClick={() => window.print()} disabled={loading}><Printer size={15} /> Print / PDF</button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Putting the report together…</div>
      ) : (
        <div className="card mx-auto max-w-4xl p-6 md:p-10">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-brand-line pb-5">
            <Logo className="h-12" />
            <div className="text-right">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-green">Okumkom Biodigital Investment Ltd</p>
              <p className="text-xl font-extrabold">Monthly data report · {formatMonth(month)}</p>
              <p className="text-sm text-brand-muted">Prepared by {profile?.full_name || profile?.email} · {formatDate(today)}</p>
            </div>
          </div>

          <Section title="Summary">
            <Note month={month} section="summary" canEdit={canEdit} placeholder="The month in a few sentences: what went well, what didn't, and why." />
          </Section>

          {showBsf && (
            <Section title="Okumkom BSF Farm" note={`Compared with ${formatMonth(prev)}. Feed conversion is kg of feed per kg of larvae; lower is better.`}>
              <Figures rows={rowsFor('bsf', view.b, tB)} />
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <p className="text-sm font-bold">Batches harvested this month ({harvestedThisMonth.length})</p>
                  {harvestedThisMonth.length ? (
                    <ul className="mt-1 text-sm">
                      {harvestedThisMonth.map((b) => (
                        <li key={b.id} className="flex justify-between gap-2 border-b border-brand-line/40 py-1">
                          <span>{b.batch_code}</span>
                          <span className="tabular-nums text-brand-muted">{fmt(b.larvaeKg, 1)} kg · FCR {b.fcr != null ? fmt(b.fcr, 1) : '–'} · {b.daysToHarvest} d</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-brand-muted">None.</p>
                  )}
                </div>
                <div>
                  <p className="text-sm font-bold">Batches needing attention ({flagged.length})</p>
                  {flagged.length ? (
                    <ul className="mt-1 text-sm">
                      {flagged.slice(0, 6).map((b) => (
                        <li key={b.id} className="border-b border-brand-line/40 py-1">
                          {b.batch_code}: <span className="text-brand-muted">{b.flags[0]}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-brand-muted">None.</p>
                  )}
                </div>
              </div>
            </Section>
          )}

          {showFfaa && (
            <Section title="Food For All Africa" note={`Compared with ${formatMonth(prev)}. Meals equivalent = food kg × 1000 ÷ 125 g.`}>
              <Figures rows={[...rowsFor('ffaa', view.f, tF), { label: 'Estimated value received', unit: 'GHS', d: 0, now: view.f.now.valueGhs, before: view.f.before.valueGhs, target: null }]} />
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <p className="text-sm font-bold">Top donors and suppliers</p>
                  <ul className="mt-1 text-sm">
                    {view.donors.slice(0, 6).map((d) => (
                      <li key={d.name} className="flex justify-between gap-2 border-b border-brand-line/40 py-1">
                        <span>{d.name}</span>
                        <span className="tabular-nums text-brand-muted">{fmt(d.kg, 0)} kg · {fmt(d.valueGhs)} GHS</span>
                      </li>
                    ))}
                    {!view.donors.length && <li className="text-brand-muted">Nothing received.</li>}
                  </ul>
                </div>
                <div>
                  <p className="text-sm font-bold">Dates on arrival</p>
                  <p className="mt-1 text-sm">
                    {view.donors.reduce((a, d) => a + d.expired, 0)} line(s) arrived already past their date and {view.donors.reduce((a, d) => a + d.short, 0)} with fewer than 30 days left.{' '}
                    {view.donors.reduce((a, d) => a + d.undated, 0)} line(s) had no date.
                  </p>
                  <p className="mt-1 text-sm">{fmt(view.f.now.spoiledKg, 0)} kg recorded as spoiled this month.</p>
                </div>
              </div>
            </Section>
          )}

          <Section title="Data quality" note="Discrepancy register, KPI tracker and the data used for this report.">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {[
                ['Open discrepancies', open.length],
                ['Logged this month', identified.length],
                ['KPIs met', `${kpiCount('met')} / ${kpiRows.filter((k) => k.status !== 'quarterly').length}`],
                ['KPIs below target', kpiCount('below')],
              ].map(([l, v]) => (
                <div key={l} className="rounded-2xl bg-brand-cream p-3">
                  <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-brand-muted">{l}</p>
                  <p className="mt-1 text-xl font-extrabold tabular-nums">{v}</p>
                </div>
              ))}
            </div>
            {open.length > 0 && (
              <>
                <p className="mt-4 text-sm font-bold">Open discrepancies</p>
                <ul className="mt-1 text-sm">
                  {open.slice(0, 8).map((d) => (
                    <li key={d.id} className="border-b border-brand-line/40 py-1.5">
                      <span className="font-semibold">{d.dataset}</span>: {d.description}
                      <span className={`block text-xs ${d.follow_up_due && d.follow_up_due < today && !d.follow_up_assigned_on ? 'text-[#B4441B]' : 'text-brand-muted'}`}>
                        Found {formatDate(d.identified_on)}{d.follow_up_due ? ` · follow-up due ${formatDate(d.follow_up_due)}` : ''}{d.responsible ? ` · ${d.responsible}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                {open.length > 8 && <p className="mt-1 text-xs text-brand-muted">+ {open.length - 8} more on the Data quality page.</p>}
              </>
            )}
            <p className="mt-4 text-sm font-bold">KPI tracker</p>
            <table className="mt-1 w-full text-xs">
              <tbody>
                {kpiRows.map((k) => (
                  <tr key={k.no} className="border-b border-brand-line/40">
                    <td className="py-1 pr-2 text-brand-muted">{k.no}</td>
                    <td className="py-1 pr-2">{k.area}</td>
                    <td className="py-1 pr-2 text-brand-muted">{targetText(k)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{k.actual == null ? '–' : fmt(k.actual, k.unit === 'pct' ? 1 : 0)}</td>
                    <td className={`py-1 text-right font-semibold ${k.status === 'met' ? 'text-brand-green' : k.status === 'below' ? 'text-[#B4441B]' : 'text-brand-muted'}`}>
                      {{ met: 'Met', below: 'Below', not_started: 'Not entered', quarterly: 'Quarterly' }[k.status]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {canEdit && <p className="no-print mt-2 text-xs text-brand-muted">Enter KPI figures on the <Link to="/quality" className="font-semibold text-brand-green">Data quality</Link> page.</p>}
            <p className="mt-4 text-sm font-bold">Files imported this month</p>
            {dq.imports.length ? (
              <ul className="mt-1 text-sm">
                {dq.imports.map((i) => (
                  <li key={i.created_at} className="flex justify-between gap-2 border-b border-brand-line/40 py-1">
                    <span>{i.file_name}</span>
                    <span className="text-brand-muted">{i.workspace.toUpperCase()} · {i.rows_imported} rows · {formatDate(i.created_at.slice(0, 10))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-brand-muted">None.</p>
            )}
          </Section>

          <Section title="Next steps">
            <Note month={month} section="next_steps" canEdit={canEdit} placeholder="Follow-ups, data requests and recommendations for next month." />
          </Section>

          <p className="mt-10 border-t border-brand-line pt-4 text-[11px] text-brand-muted">
            Every figure is calculated from the records saved in the Okumkom Data Dashboard on {formatDate(today)}. Definitions are on the Reports page under "How these numbers are calculated".
          </p>
        </div>
      )}
    </div>
  )
}

function addMonth(iso) {
  const [y, m] = iso.slice(0, 7).split('-').map(Number)
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
}
