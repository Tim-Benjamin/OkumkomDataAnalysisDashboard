import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Pencil, Trash2, FileSpreadsheet, Keyboard } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { selectFor } from '../../lib/recordTypes'
import { formatDate, formatMonth, monthRange } from '../../lib/dates'
import { invalidateTable } from '../../lib/refCache'

function display(field, row) {
  const v = row[field.name]
  if (field.type === 'ref') return row[`${field.name}__ref`]?.[field.ref.labelField] ?? ''
  if (v == null || v === '') return ''
  if (field.format) return field.format(v)
  if (field.type === 'date') return formatDate(v)
  if (field.type === 'time') return String(v).slice(0, 5)
  if (field.type === 'select') return field.options.find((o) => o.value === v)?.label ?? v
  if (field.type === 'boolean') return v ? 'Yes' : 'No'
  if (field.type === 'number' || field.type === 'int') return Number(v).toLocaleString('en-GH', { maximumFractionDigits: 3 })
  return String(v)
}

const isNumeric = (f) => f.type === 'number' || f.type === 'int'

export default function RecordTable({ type, month, refreshKey, onEdit, editingId, canEdit, canDelete }) {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const cols = type.columns.map((name) => type.fields.find((f) => f.name === name)).filter(Boolean)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    const [start, end] = monthRange(month)
    const { data, error: err } = await supabase
      .from(type.table)
      .select(selectFor(type))
      .gte(type.dateField, start)
      .lt(type.dateField, end)
      .order(type.dateField, { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1000)
    setLoading(false)
    if (err) return setError(err.message)
    setRows(data || [])
  }, [type, month])

  useEffect(() => {
    load()
  }, [load, refreshKey])

  const remove = async (row) => {
    if (!window.confirm('Delete this record permanently? This cannot be undone.')) return
    const { error: err } = await supabase.from(type.table).delete().eq('id', row.id)
    if (err) return setError(err.code === '23503' ? 'Other records use this one (for example, harvests that point to this batch). Change those first.' : err.message)
    invalidateTable(type.table)
    load()
  }

  const totals = Object.fromEntries(cols.filter((f) => f.sum).map((f) => [f.name, rows.reduce((a, r) => a + (Number(r[f.name]) || 0), 0)]))

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-line/70 px-5 py-4">
        <div>
          <p className="font-bold">{type.label} in {formatMonth(month)}</p>
          <p className="text-xs text-brand-muted">{loading ? 'Loading…' : `${rows.length} record${rows.length === 1 ? '' : 's'}`}</p>
        </div>
      </div>

      {error && <p className="bg-red-100 px-5 py-3 text-sm text-red-800">{error}</p>}

      {!loading && rows.length === 0 && !error ? (
        <p className="px-5 py-10 text-center text-sm text-brand-muted">No records for this month yet.</p>
      ) : (
        <div className="overflow-x-auto" data-lenis-prevent>
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="bg-brand-cream/60 text-left text-xs font-bold uppercase tracking-[0.08em] text-brand-muted">
                {cols.map((f) => (
                  <th key={f.name} className={`whitespace-nowrap px-4 py-3 ${isNumeric(f) ? 'text-right' : ''}`}>
                    {f.label}{f.unit ? ` (${f.unit})` : ''}
                  </th>
                ))}
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <motion.tr
                  key={r.id}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: Math.min(i * 0.02, 0.4) }}
                  className={`border-t border-brand-line/60 ${editingId === r.id ? 'bg-brand-orange/10' : 'hover:bg-brand-cream/50'}`}
                >
                  {cols.map((f) => (
                    <td key={f.name} className={`whitespace-nowrap px-4 py-2.5 ${isNumeric(f) ? 'text-right tabular-nums' : ''}`}>{display(f, r)}</td>
                  ))}
                  <td className="whitespace-nowrap px-4 py-2.5">
                    <span
                      className="inline-flex items-center gap-1 text-xs text-brand-muted"
                      title={`${r.source === 'import' ? `Imported from ${r.source_file || 'a file'}${r.source_row ? `, row ${r.source_row}` : ''}` : 'Typed in the app'}${r.created_by_email ? ` by ${r.created_by_email}` : ''}`}
                    >
                      {r.source === 'import' ? <FileSpreadsheet size={13} /> : <Keyboard size={13} />}
                      {r.created_by_email?.split('@')[0] || (r.source === 'import' ? 'Import' : 'Manual')}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right">
                    {canEdit && (
                      <button onClick={() => onEdit(r)} className="rounded-full p-1.5 text-brand-muted hover:bg-brand-ink/5 hover:text-brand-ink" title="Edit" aria-label="Edit">
                        <Pencil size={15} />
                      </button>
                    )}
                    {canDelete && (
                      <button onClick={() => remove(r)} className="rounded-full p-1.5 text-brand-muted hover:bg-red-50 hover:text-red-700" title="Delete (admin only)" aria-label="Delete">
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </motion.tr>
              ))}
            </tbody>
            {Object.keys(totals).length > 0 && rows.length > 0 && (
              <tfoot>
                <tr className="border-t-2 border-brand-ink/80 font-bold">
                  {cols.map((f, i) => (
                    <td key={f.name} className={`whitespace-nowrap px-4 py-3 ${isNumeric(f) ? 'text-right tabular-nums' : ''}`}>
                      {f.name in totals ? totals[f.name].toLocaleString('en-GH', { maximumFractionDigits: 2 }) : i === 0 ? 'Total' : ''}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  )
}
