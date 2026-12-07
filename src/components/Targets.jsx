import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Loader2, Save, Target } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { TARGET_METRICS, expectedByToday, targetsFor } from '../lib/targets'
import { formatMonth, todayISO } from '../lib/dates'
import { useAuth } from '../context/AuthContext'
import { Modal } from './ui'
import { TargetBar } from './charts'

export function useTargets(workspace) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('targets').select('*').eq('workspace', workspace)
    setError(e ? e.message : null)
    setRows(data || [])
  }, [workspace])
  useEffect(() => {
    load()
  }, [load])
  return { rows, error, reload: load }
}

// Progress towards this month's targets, for the Overview.
export function TargetsCard({ workspace, month, totals }) {
  const { can } = useAuth()
  const { rows, error, reload } = useTargets(workspace)
  const [editing, setEditing] = useState(false)
  if (!rows) return null
  const targets = targetsFor(rows, workspace, month)
  const metrics = TARGET_METRICS[workspace].filter((m) => targets[m.key])
  const canEdit = can('quality.edit')
  if (error && !canEdit) return null

  return (
    <motion.div variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0 } }} className="card mt-4 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-bold"><Target size={16} className="text-brand-green" /> Targets, {formatMonth(month)}</p>
          <p className="text-xs text-brand-muted">
            {metrics.length ? 'The mark on each bar is where you would be today at an even pace.' : 'No targets set yet.'}
            {error && ' Run migration 007 to use targets.'}
          </p>
        </div>
        {canEdit && !error && (
          <button className="btn-ghost" onClick={() => setEditing(true)}><Target size={15} /> Set targets</button>
        )}
      </div>
      {metrics.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-4 md:grid-cols-2 xl:grid-cols-3">
          {metrics.map((m) => {
            const t = targets[m.key].value
            const actual = totals[m.key] ?? null
            return (
              <TargetBar
                key={m.key}
                label={`${m.label}${targets[m.key].monthOnly ? ' · this month' : ''}`}
                actual={actual}
                target={t}
                unit={m.unit}
                decimals={m.decimals}
                dir={m.dir}
                expected={m.dir === 'up' ? expectedByToday(t, month, todayISO()) : null}
              />
            )
          })}
        </div>
      )}
      <AnimatePresence>
        {editing && (
          <TargetsEditor
            workspace={workspace}
            month={month}
            rows={rows}
            onClose={() => setEditing(false)}
            onSaved={() => {
              setEditing(false)
              reload()
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}

function TargetsEditor({ workspace, month, rows, onClose, onSaved }) {
  const value = (metric, m) => rows.find((r) => r.metric === metric && r.month === m)?.value
  const [draft, setDraft] = useState(() =>
    Object.fromEntries(TARGET_METRICS[workspace].flatMap((m) => [[`${m.key}|*`, value(m.key, '*') ?? ''], [`${m.key}|${month}`, value(m.key, month) ?? '']])),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    const upserts = []
    const deletes = []
    for (const [k, v] of Object.entries(draft)) {
      const [metric, m] = k.split('|')
      const had = value(metric, m) !== undefined
      if (v === '' || v === null) {
        if (had) deletes.push({ metric, month: m })
      } else if (Number(v) >= 0) upserts.push({ workspace, metric, month: m, value: Number(v) })
    }
    if (upserts.length) {
      const { error: e } = await supabase.from('targets').upsert(upserts, { onConflict: 'workspace,metric,month' })
      if (e) {
        setBusy(false)
        return setError(e.message)
      }
    }
    for (const d of deletes) await supabase.from('targets').delete().eq('workspace', workspace).eq('metric', d.metric).eq('month', d.month)
    setBusy(false)
    onSaved()
  }

  return (
    <Modal title="Monthly targets" onClose={() => !busy && onClose()} width="max-w-2xl">
      <p className="mb-4 text-sm text-brand-muted">"Every month" applies until you change it. Fill "{formatMonth(month)} only" to override it for that month. Leave a box empty for no target.</p>
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-3 gap-y-2 text-sm">
        <span />
        <span className="text-xs font-semibold text-brand-muted">Every month</span>
        <span className="text-xs font-semibold text-brand-muted">{formatMonth(month)} only</span>
        {TARGET_METRICS[workspace].map((m) => (
          <div key={m.key} className="contents">
            <span>
              {m.label} <span className="text-xs text-brand-muted">({m.unit.replace(': 1', 'ratio')}{m.dir === 'down' ? ', at most' : ''})</span>
            </span>
            {['*', month].map((mo) => (
              <input
                key={mo}
                type="number"
                min="0"
                step="any"
                className="input w-32 py-1.5"
                value={draft[`${m.key}|${mo}`]}
                onChange={(e) => setDraft((d) => ({ ...d, [`${m.key}|${mo}`]: e.target.value }))}
                aria-label={`${m.label}, ${mo === '*' ? 'every month' : formatMonth(month)}`}
              />
            ))}
          </div>
        ))}
      </div>
      {error && <p className="mt-3 rounded-xl bg-red-100 px-3 py-2 text-sm text-red-800">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn-green" onClick={save} disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Save targets</button>
      </div>
    </Modal>
  )
}
