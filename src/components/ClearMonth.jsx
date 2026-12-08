import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Eraser, Eye, Loader2, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { typesFor } from '../lib/recordTypes'
import { formatMonth } from '../lib/dates'
import { invalidateTable } from '../lib/refCache'
import { Notice } from './ui'

// Admins: remove one month's records so the latest workbook can be imported cleanly.
// Uses public.clear_month() (supabase/migrations/008_clear_month.sql): all or nothing,
// imported records only unless asked, every removal kept in Edit history.
export default function ClearMonth({ workspace, month: initialMonth, onCleared }) {
  const types = typesFor(workspace)
  const [open, setOpen] = useState(false)
  const [month, setMonth] = useState(initialMonth)
  const [picked, setPicked] = useState(() => new Set(types.map((t) => t.key)))
  const [manual, setManual] = useState(false)
  const [preview, setPreview] = useState(null) // rows from clear_month(..., dry run)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => setMonth(initialMonth), [initialMonth])
  useEffect(() => {
    setPicked(new Set(typesFor(workspace).map((t) => t.key)))
    setPreview(null)
    setMessage(null)
  }, [workspace])
  // Any change to what would be removed makes the old preview stale.
  useEffect(() => setPreview(null), [month, picked, manual])

  const label = (key) => types.find((t) => t.key === key)?.label || key

  const call = (dryRun) =>
    supabase.rpc('clear_month', {
      p_workspace: workspace,
      p_month: month,
      p_types: [...picked],
      p_include_manual: manual,
      p_dry_run: dryRun,
    })

  const explain = (error) =>
    /clear_month/.test(error.message) && /function|schema cache/i.test(error.message)
      ? 'The database needs updating: run supabase/migrations/008_clear_month.sql (SETUP.md, step 15).'
      : error.message

  const doPreview = async () => {
    if (!picked.size) return setMessage({ tone: 'error', text: 'Tick at least one record type.' })
    setBusy(true)
    setMessage(null)
    const { data, error } = await call(true)
    setBusy(false)
    if (error) return setMessage({ tone: 'error', text: explain(error) })
    setPreview(data || [])
  }

  const total = (preview || []).reduce((a, r) => a + Number(r.removed), 0)

  const doClear = async () => {
    if (!window.confirm(`Remove ${total} record${total === 1 ? '' : 's'} from ${formatMonth(month)}? You can put any of them back from Edit history.`)) return
    setBusy(true)
    setMessage(null)
    const { data, error } = await call(false)
    setBusy(false)
    if (error) return setMessage({ tone: 'error', text: `Nothing was removed: ${explain(error)}` })
    const removed = (data || []).reduce((a, r) => a + Number(r.removed), 0)
    for (const t of types) invalidateTable(t.table)
    setPreview(null)
    setMessage({ tone: 'ok', text: `Removed ${removed} record${removed === 1 ? '' : 's'} from ${formatMonth(month)}. You can now import the latest file for this month.` })
    onCleared?.()
  }

  const toggle = (key) =>
    setPicked((s) => {
      const n = new Set(s)
      n.has(key) ? n.delete(key) : n.add(key)
      return n
    })

  return (
    <div className="card mt-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-bold"><Eraser size={16} className="text-brand-orange-dark" /> Clear a month</p>
          <p className="text-xs text-brand-muted">Remove a month's records before importing its latest version. Admins only.</p>
        </div>
        <button className="btn-ghost" onClick={() => setOpen((v) => !v)}>{open ? 'Close' : 'Open'}</button>
      </div>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="mt-4 grid gap-4 md:grid-cols-[220px_1fr]">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-brand-muted">Month</span>
                <input type="month" className="input" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} disabled={busy} />
              </label>
              <div>
                <span className="mb-1 block text-xs font-semibold text-brand-muted">Record types</span>
                <div className="flex flex-wrap gap-1.5">
                  {types.map((t) => (
                    <label key={t.key} className={`flex cursor-pointer items-center gap-1.5 rounded-pill border px-3 py-1 text-xs font-semibold ${picked.has(t.key) ? 'border-brand-green bg-brand-green/[0.07]' : 'border-brand-line bg-white text-brand-muted'}`}>
                      <input type="checkbox" className="accent-brand-green" checked={picked.has(t.key)} onChange={() => toggle(t.key)} disabled={busy} />
                      {t.label}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <label className="mt-4 flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-orange" checked={manual} onChange={(e) => setManual(e.target.checked)} disabled={busy} />
              <span>
                <span className="font-semibold">Also remove records typed into the app</span>
                <span className="block text-xs text-brand-muted">Off: only imported records are removed. Turn on only if the file now holds everything for this month, including what was typed in.</span>
              </span>
            </label>

            <p className="mt-3 rounded-xl bg-brand-cream/70 px-3 py-2 text-xs text-brand-muted">
              Records are picked by their own date (harvest date, feeding date …), so rows the file dated outside {formatMonth(month)} are not touched. Batches are picked by start date and kept if records that are not being removed still use them. All or nothing: if anything fails, nothing is removed.
            </p>

            <div className="mt-4"><Notice message={message} /></div>

            {preview && (
              <div className="mb-4 overflow-x-auto" data-lenis-prevent>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-brand-line text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                      <th className="px-3 py-2">Record type</th>
                      <th className="px-3 py-2 text-right">Will be removed</th>
                      <th className="px-3 py-2 text-right">Kept</th>
                      <th className="px-3 py-2">Why kept</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((r) => (
                      <tr key={r.type_key} className="border-b border-brand-line/60 last:border-0">
                        <td className="px-3 py-2">{label(r.type_key)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{Number(r.removed).toLocaleString()}</td>
                        <td className="px-3 py-2 text-right text-brand-muted">{Number(r.kept).toLocaleString()}</td>
                        <td className="px-3 py-2 text-xs text-brand-muted">{r.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button className="btn-ghost" onClick={doPreview} disabled={busy}>
                {busy && !preview ? <Loader2 size={15} className="animate-spin" /> : <Eye size={15} />} Preview
              </button>
              {preview && (
                <button className="btn bg-[#B4441B] text-white hover:bg-[#963813]" onClick={doClear} disabled={busy || total === 0}>
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                  {total === 0 ? 'Nothing to remove' : `Remove ${total} record${total === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
