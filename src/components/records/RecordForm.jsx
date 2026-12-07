import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Save, X, RotateCcw, AlertTriangle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { invalidateTable } from '../../lib/refCache'
import { todayISO } from '../../lib/dates'
import FieldInput from './FieldInput'
import FefoHint from './FefoHint'

function emptyValues(type, keep = {}) {
  const v = {}
  for (const f of type.fields) {
    if (f.readOnly) continue
    v[f.name] = keep[f.name] ?? (f.defaultValue ?? (f.type === 'date' && f.name === type.dateField ? todayISO() : ''))
  }
  return v
}

function valuesFromRow(type, row) {
  const v = {}
  for (const f of type.fields) {
    if (f.readOnly) continue
    const raw = row[f.name]
    v[f.name] = raw == null ? '' : f.type === 'boolean' ? raw : String(raw)
  }
  return v
}

export function validate(type, values) {
  const errors = {}
  const today = todayISO()
  for (const f of type.fields) {
    if (f.readOnly) continue
    const v = values[f.name]
    const empty = v === '' || v == null
    if (f.required && empty && f.type !== 'boolean') {
      errors[f.name] = 'Required'
      continue
    }
    if (empty) continue
    if (f.type === 'number' || f.type === 'int') {
      const n = Number(v)
      if (!Number.isFinite(n)) errors[f.name] = 'Must be a number'
      else if (f.type === 'int' && !Number.isInteger(n)) errors[f.name] = 'Whole number only'
      else if (f.min != null && n < f.min) errors[f.name] = `Can't be below ${f.min}`
      else if (f.max != null && n > f.max) errors[f.name] = `Can't be above ${f.max}`
    }
    if (f.type === 'date') {
      if (v < '2020-01-01') errors[f.name] = 'Check the year'
      else if (!f.allowFuture && v > today) errors[f.name] = "Can't be in the future"
      else if (f.afterField && values[f.afterField] && v < values[f.afterField]) errors[f.name] = 'Must be on or after the start date'
    }
  }
  return errors
}

export function toPayload(type, values) {
  const out = {}
  for (const f of type.fields) {
    if (f.readOnly) continue
    const v = values[f.name]
    if (v === '' || v == null) {
      out[f.name] = f.type === 'boolean' ? Boolean(f.defaultValue) : null
      continue
    }
    if (f.type === 'number') out[f.name] = parseFloat(v)
    else if (f.type === 'int') out[f.name] = parseInt(v, 10)
    else if (f.type === 'boolean') out[f.name] = v === true || v === 'true'
    else if (typeof v === 'string') out[f.name] = f.uppercase ? v.trim().toUpperCase() : v.trim()
    else out[f.name] = v
  }
  return out
}

function friendlyError(err) {
  if (!err) return null
  if (err.code === '23505') return 'This record already exists (a value that must be unique, such as the batch ID, is already used).'
  if (err.code === '23514') return 'A value is outside the allowed range. Check percentages (0 to 100) and that no quantity is negative.'
  if (err.code === '42501') return "You don't have permission to save this. Ask an admin to check your role."
  return err.message
}

export default function RecordForm({ type, editing, onSaved, onCancelEdit }) {
  const [values, setValues] = useState(() => (editing ? valuesFromRow(type, editing) : emptyValues(type)))
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    setValues(editing ? valuesFromRow(type, editing) : emptyValues(type))
    setErrors({})
    setMessage(null)
  }, [type, editing])

  const set = (name, value, pickedRow) => {
    setValues((prev) => {
      let next = { ...prev, [name]: value }
      const patch = type.onRefPick?.(name, pickedRow, next)
      if (patch) next = { ...next, ...patch }
      return next
    })
    setErrors((e) => ({ ...e, [name]: undefined }))
  }

  const computed = useMemo(() => type.computed?.(values) || [], [type, values])

  const submit = async (e) => {
    e.preventDefault()
    const errs = validate(type, values)
    setErrors(errs)
    if (Object.keys(errs).length) {
      setMessage({ tone: 'error', text: 'Please fix the highlighted fields.' })
      return
    }
    setSaving(true)
    setMessage(null)
    const payload = toPayload(type, values)
    const query = editing
      ? supabase.from(type.table).update(payload).eq('id', editing.id).select('id').single()
      : supabase.from(type.table).insert(payload).select('id').single()
    const { error } = await query
    setSaving(false)
    if (error) {
      setMessage({ tone: 'error', text: friendlyError(error) })
      return
    }
    invalidateTable(type.table)
    setMessage({ tone: 'ok', text: editing ? 'Changes saved.' : 'Saved. The date is kept so you can add the next one.' })
    if (!editing) setValues(emptyValues(type, { [type.dateField]: values[type.dateField] }))
    onSaved?.()
  }

  const editable = type.fields.filter((f) => !f.readOnly)

  return (
    <form onSubmit={submit} className="card p-5 md:p-6" noValidate>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold">{editing ? 'Edit record' : `New ${type.label.toLowerCase()} record`}</p>
          <p className="text-xs text-brand-muted">
            {type.description || `Same fields as the "${type.sheet}" sheet.`} Fields marked * are required.
          </p>
        </div>
        {editing && (
          <span className="badge bg-brand-orange/20 text-[#8a5a00]">Editing a saved record</span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {editable.map((f) => (
          <label key={f.name} className={`block ${f.wide ? 'sm:col-span-2 lg:col-span-3' : ''} ${errors[f.name] ? '[&_.input]:border-red-400 [&_.input]:bg-red-50/40' : ''}`}>
            <span className="mb-1 block text-xs font-semibold text-brand-muted">
              {f.label}
              {f.required && <span className="text-brand-orange-dark"> *</span>}
            </span>
            <FieldInput field={f} value={values[f.name]} onChange={(v, row) => set(f.name, v, row)} table={type.table} disabled={saving} />
            {errors[f.name] ? (
              <span className="mt-1 block text-xs font-semibold text-red-700">{errors[f.name]}</span>
            ) : (
              f.help && <span className="mt-1 block text-[11px] text-brand-muted">{f.help}</span>
            )}
          </label>
        ))}
      </div>

      {type.table === 'ffaa_stock_issues' && values.product_id && (
        <FefoHint productId={values.product_id} date={values.issued_on} editingId={editing?.id} reason={values.reason} />
      )}

      {computed.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-2">
          {computed.map((c) => (
            <motion.div
              key={c.label}
              layout
              className={`flex items-center gap-2 rounded-pill px-3 py-1.5 text-sm ${c.tone === 'warn' ? 'bg-brand-orange/20 text-[#7a4f00]' : 'bg-brand-green/10 text-brand-green'}`}
            >
              {c.tone === 'warn' && <AlertTriangle size={14} />}
              <span className="font-medium">{c.label}:</span>
              <span className="font-bold">{c.value}</span>
              {c.unit && <span className="text-xs opacity-80">{c.unit}</span>}
            </motion.div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {message && (
          <motion.p
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`mt-4 rounded-xl px-4 py-2.5 text-sm ${message.tone === 'error' ? 'bg-red-100 text-red-800' : 'bg-brand-green/10 text-brand-green'}`}
          >
            {message.text}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {editing ? (
          <button type="button" className="btn-ghost" onClick={onCancelEdit} disabled={saving}><X size={15} /> Cancel</button>
        ) : (
          <button type="button" className="btn-ghost" onClick={() => { setValues(emptyValues(type)); setErrors({}); setMessage(null) }} disabled={saving}>
            <RotateCcw size={15} /> Clear
          </button>
        )}
        <button className="btn-green" disabled={saving}><Save size={15} /> {saving ? 'Saving…' : editing ? 'Save changes' : 'Save record'}</button>
      </div>
    </form>
  )
}
