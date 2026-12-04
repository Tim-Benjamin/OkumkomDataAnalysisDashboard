import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Plus, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { invalidateTable, loadRefOptions, loadSuggestions, onRefsChanged } from '../../lib/refCache'

function SuggestInput({ field, value, onChange, table, disabled }) {
  const id = useId()
  const [options, setOptions] = useState([])
  useEffect(() => {
    let alive = true
    loadSuggestions(table, field.name).then((o) => alive && setOptions(o))
    return () => {
      alive = false
    }
  }, [table, field.name])
  return (
    <>
      <input
        className="input"
        list={id}
        value={value}
        disabled={disabled}
        placeholder={field.placeholder || 'Type or pick'}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={id}>
        {options.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </>
  )
}

function AddRefModal({ field, onClose, onCreated }) {
  const add = field.ref.add
  const [values, setValues] = useState(() => Object.fromEntries(add.fields.map((f) => [f.name, ''])))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  const save = async (e) => {
    e.preventDefault()
    const missing = add.fields.find((f) => f.required && !String(values[f.name] ?? '').trim())
    if (missing) return setError(`${missing.label} is required.`)
    const payload = { ...add.fixed }
    for (const f of add.fields) {
      const v = values[f.name]
      if (v === '' || v == null) continue
      payload[f.name] = f.type === 'number' ? parseFloat(v) : typeof v === 'string' ? v.trim() : v
    }
    setSaving(true)
    const { data, error: err } = await supabase
      .from(field.ref.table)
      .insert(payload)
      .select(field.ref.columns || `id, ${field.ref.labelField}`)
      .single()
    setSaving(false)
    if (err) return setError(err.code === '23505' ? 'That name already exists. Pick it from the list instead.' : err.message)
    invalidateTable(field.ref.table)
    onCreated(data)
  }

  return (
    <motion.div className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-ink/40 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.form
        onSubmit={save}
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8 }}
        className="card w-full max-w-md p-6"
      >
        <div className="mb-4 flex items-center justify-between">
          <p className="text-lg font-bold">{add.title}</p>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 hover:bg-brand-ink/5" aria-label="Close"><X size={18} /></button>
        </div>
        <div className="flex flex-col gap-3">
          {add.fields.map((f) => (
            <label key={f.name} className="block">
              <span className="mb-1 block text-xs font-semibold text-brand-muted">{f.label}{f.required && ' *'}</span>
              <FieldInput field={f} value={values[f.name]} onChange={(v) => setValues((s) => ({ ...s, [f.name]: v }))} table={field.ref.table} />
            </label>
          ))}
        </div>
        {error && <p className="mt-3 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-green" disabled={saving}>{saving ? 'Saving…' : 'Add'}</button>
        </div>
      </motion.form>
    </motion.div>
  )
}

function RefSelect({ field, value, onChange, disabled, canAdd }) {
  const [options, setOptions] = useState([])
  const [error, setError] = useState(null)
  const [adding, setAdding] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => onRefsChanged((t) => t === field.ref.table && setVersion((v) => v + 1)), [field.ref.table])
  useEffect(() => {
    let alive = true
    loadRefOptions(field.ref)
      .then((o) => alive && setOptions(o))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [field.ref, version])

  return (
    <div className="flex gap-2">
      <select
        className="input"
        value={value || ''}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value, options.find((o) => o.id === e.target.value))}
      >
        <option value="">{error ? 'Could not load list' : 'Choose…'}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o[field.ref.labelField]}</option>
        ))}
      </select>
      {field.ref.add && canAdd && !disabled && (
        <button type="button" onClick={() => setAdding(true)} className="btn-ghost shrink-0 px-3" title={field.ref.add.title} aria-label={field.ref.add.title}>
          <Plus size={16} />
        </button>
      )}
      {createPortal(
      <AnimatePresence>
        {adding && (
          <AddRefModal
            field={field}
            onClose={() => setAdding(false)}
            onCreated={(row) => {
              setAdding(false)
              setOptions((o) => [...o, row])
              onChange(row.id, row)
            }}
          />
        )}
      </AnimatePresence>,
      document.body,
      )}
    </div>
  )
}

export default function FieldInput({ field, value, onChange, table, disabled, canAdd = true }) {
  const v = value ?? ''
  switch (field.type) {
    case 'date':
      return <input type="date" className="input" value={v} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'time':
      return <input type="time" className="input" value={v ? String(v).slice(0, 5) : ''} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'number':
    case 'int':
      return (
        <div className="relative">
          <input
            type="number"
            inputMode="decimal"
            step={field.type === 'int' ? 1 : 'any'}
            min={field.min}
            max={field.max}
            className={`input ${field.unit ? 'pr-14' : ''} ${field.readOnly ? 'bg-brand-cream/60' : ''}`}
            value={v}
            disabled={disabled || field.readOnly}
            placeholder={field.readOnly ? 'Calculated' : field.placeholder}
            onChange={(e) => onChange(e.target.value)}
            onWheel={(e) => e.currentTarget.blur()}
          />
          {field.unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-brand-muted">{field.unit}</span>}
        </div>
      )
    case 'textarea':
      return <textarea rows={2} className="input resize-y" value={v} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'boolean':
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange(!(v === true || v === 'true'))}
          className={`flex h-[38px] w-full items-center gap-3 rounded-xl border px-3 text-sm font-semibold transition-colors ${
            v === true || v === 'true' ? 'border-brand-green bg-brand-green/10 text-brand-green' : 'border-brand-line bg-white text-brand-muted'
          }`}
        >
          <span className={`relative h-5 w-9 rounded-pill transition-colors ${v === true || v === 'true' ? 'bg-brand-green' : 'bg-brand-line'}`}>
            <motion.span className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow" animate={{ left: v === true || v === 'true' ? 18 : 2 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }} />
          </span>
          {v === true || v === 'true' ? 'Yes' : 'No'}
        </button>
      )
    case 'select':
      return (
        <select className="input" value={v} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      )
    case 'suggest':
      return <SuggestInput field={field} value={v} onChange={onChange} table={table} disabled={disabled} />
    case 'ref':
      return <RefSelect field={field} value={v} onChange={onChange} disabled={disabled} canAdd={canAdd} />
    default:
      return (
        <input
          className={`input ${field.uppercase ? 'uppercase' : ''}`}
          value={v}
          disabled={disabled}
          placeholder={field.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )
  }
}
