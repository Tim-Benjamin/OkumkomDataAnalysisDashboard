import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Loader2, Printer } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { donorStatement, SHORT_DATED_DAYS } from '../lib/ffaa'
import { GRAMS_PER_MEAL } from '../lib/metrics'
import { formatDate, formatMonth, todayISO } from '../lib/dates'
import { Logo } from '../components/ui'
import { fmt } from '../components/charts'
import { PeriodPicker, useReceipts } from './Donors'

export default function DonorStatement() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const range = { from: params.get('from') || '2026-10-01', to: params.get('to') || todayISO() }
  const setRange = (fn) => {
    const next = typeof fn === 'function' ? fn(range) : fn
    setParams({ from: next.from, to: next.to }, { replace: true })
  }
  const { loading, rows, error } = useReceipts(range.from, range.to, id)
  const [partner, setPartner] = useState(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    supabase.from('ref_partners').select('id, name, kind, location, phone').eq('id', id).single().then(({ data }) => setPartner(data))
  }, [id])

  const s = useMemo(() => (rows ? donorStatement(rows) : null), [rows])
  const isDonor = partner?.kind !== 'supplier'

  useEffect(() => {
    if (!partner || !s) return
    setNote(
      isDonor
        ? `Thank you, ${partner.name}. Between ${formatDate(range.from)} and ${formatDate(range.to)}, your donations of ${fmt(s.kg, 0)} kg of food, an estimated ${fmt(s.meals)} meals, helped Food For All Africa reach people in need.`
        : `Summary of food Food For All Africa bought from ${partner.name} between ${formatDate(range.from)} and ${formatDate(range.to)}.`,
    )
  }, [partner, s, isDonor, range.from, range.to])

  return (
    <div>
      <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
        <Link to="/ffaa/donors" className="inline-flex items-center gap-1 text-sm font-semibold text-brand-muted hover:text-brand-ink"><ArrowLeft size={15} /> Donors and suppliers</Link>
        <div className="flex flex-wrap items-end gap-2">
          <PeriodPicker range={range} setRange={setRange} />
          <button className="btn-green" onClick={() => window.print()} disabled={!s}><Printer size={15} /> Print / PDF</button>
        </div>
      </div>

      {loading && !rows && <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading…</div>}
      {error && <div className="rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">{error}</div>}

      {s && partner && (
        <div className="card report-section mx-auto max-w-4xl p-6 md:p-10">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-brand-line pb-5">
            <Logo className="h-12" />
            <div className="text-right">
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand-green">Food For All Africa</p>
              <p className="text-xl font-extrabold">{isDonor ? 'Donation statement' : 'Supplier statement'}</p>
              <p className="text-sm text-brand-muted">{formatDate(range.from)} – {formatDate(range.to)}</p>
            </div>
          </div>

          <div className="mt-6">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-brand-muted">{isDonor ? 'Donor' : 'Supplier'}</p>
            <p className="text-2xl font-extrabold">{partner.name}</p>
            {(partner.location || partner.phone) && <p className="text-sm text-brand-muted">{[partner.location, partner.phone].filter(Boolean).join(' · ')}</p>}
          </div>

          <textarea
            className="mt-5 w-full resize-none rounded-xl border border-transparent bg-brand-cream/60 p-3 text-sm leading-relaxed outline-none focus:border-brand-line print:bg-transparent print:p-0"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label="Message on the statement (you can edit it before printing)"
          />

          <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Food', fmt(s.kg, 1), 'kg'],
              ['Estimated value', fmt(s.valueGhs), 'GHS'],
              ['Meals equivalent', fmt(s.meals), `at ${GRAMS_PER_MEAL} g`],
              ['Deliveries', fmt(s.lines), 'lines'],
            ].map(([l, v, u]) => (
              <div key={l} className="rounded-2xl bg-brand-cream p-4">
                <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-brand-muted">{l}</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums">{v}</p>
                <p className="text-xs text-brand-muted">{u}</p>
              </div>
            ))}
          </div>

          {s.lines === 0 ? (
            <p className="mt-8 text-center text-sm text-brand-muted">Nothing received from {partner.name} in this period.</p>
          ) : (
            <>
              <p className="mt-8 font-bold">By product</p>
              <table className="mt-2 w-full text-sm">
                <thead>
                  <tr className="border-b border-brand-line text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                    <th className="py-2 pr-3">Product</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3 text-right">Units</th>
                    <th className="py-2 pr-3 text-right">kg</th>
                    <th className="py-2 text-right">Value (GHS)</th>
                  </tr>
                </thead>
                <tbody>
                  {s.products.map((p) => (
                    <tr key={p.name} className="border-b border-brand-line/50">
                      <td className="py-1.5 pr-3">{p.name}</td>
                      <td className="py-1.5 pr-3 text-brand-muted">{p.category}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(p.units)} {p.unitNames}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(p.kg, 1)}</td>
                      <td className="py-1.5 text-right tabular-nums">{fmt(p.valueGhs)}</td>
                    </tr>
                  ))}
                  <tr className="font-bold">
                    <td className="py-2" colSpan={3}>Total</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{fmt(s.kg, 1)}</td>
                    <td className="py-2 text-right tabular-nums">{fmt(s.valueGhs)}</td>
                  </tr>
                </tbody>
              </table>

              {s.months.length > 1 && (
                <>
                  <p className="mt-8 font-bold">By month</p>
                  <table className="mt-2 w-full text-sm">
                    <tbody>
                      {s.months.map((m) => (
                        <tr key={m.month} className="border-b border-brand-line/50">
                          <td className="py-1.5 pr-3">{formatMonth(m.month)}</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{m.lines} lines</td>
                          <td className="py-1.5 pr-3 text-right tabular-nums">{fmt(m.kg, 1)} kg</td>
                          <td className="py-1.5 text-right tabular-nums">{fmt(m.valueGhs)} GHS</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}

              <p className="mt-8 text-xs text-brand-muted">
                Dates on delivery: {s.expiry.ok || 0} lines fine, {s.expiry.short || 0} with fewer than {SHORT_DATED_DAYS} days left, {s.expiry.expired || 0} already past the date, {s.expiry.undated || 0} without a date.
                Values are price estimations. Meals equivalent = kg × 1000 ÷ {GRAMS_PER_MEAL} g.
              </p>
            </>
          )}
          <p className="mt-8 border-t border-brand-line pt-4 text-[11px] text-brand-muted">Prepared {formatDate(todayISO())} from Food For All Africa's stock records.</p>
        </div>
      )}
    </div>
  )
}
