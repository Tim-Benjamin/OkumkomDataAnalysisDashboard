import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { History as HistoryIcon, Loader2, PlusCircle, Pencil, RotateCcw, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { RECORD_TYPES, selectFor } from '../lib/recordTypes'
import { WORKSPACES } from '../lib/workspaces'
import { formatDate, todayISO } from '../lib/dates'
import { addDays } from '../lib/periods'
import { invalidateTable } from '../lib/refCache'
import { useAuth } from '../context/AuthContext'
import { Notice, PageHeader } from '../components/ui'

const EXTRA_TABLES = {
  ref_partners: { label: 'Names (suppliers, donors …)', labelField: 'name' },
  ffaa_products: { label: 'Products', labelField: 'name' },
  dq_discrepancies: { label: 'Discrepancy register', labelField: 'description' },
}
const GENERATED = ['total_kg', 'value_total_ghs', 'total_ghs'] // calculated by the database, never inserted
const PAGE = 300

const typeOf = (table) => RECORD_TYPES.find((t) => t.table === table)

function tableLabel(table, workspace) {
  const t = typeOf(table)
  if (t) return `${WORKSPACES[t.workspace]?.short || t.workspace} · ${t.label}`
  return `${workspace ? `${WORKSPACES[workspace]?.short || workspace} · ` : ''}${EXTRA_TABLES[table]?.label || table}`
}

const humanize = (k) => k.replace(/_id$/, '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

function fieldOf(table, key) {
  return typeOf(table)?.fields.find((f) => f.name === key)
}

function formatValue(table, key, v, names) {
  if (v === null || v === undefined || v === '') return '–'
  const f = fieldOf(table, key)
  if (f?.type === 'ref' || /_id$/.test(key)) return names.get(v) || 'a removed entry'
  if (f?.type === 'boolean' || typeof v === 'boolean') return f?.format ? f.format(v) || (v ? 'Yes' : 'No') : v ? 'Yes' : 'No'
  if (f?.type === 'select') return f.options.find((o) => o.value === v)?.label ?? String(v)
  if (f?.type === 'date' || /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return formatDate(String(v))
  if (typeof v === 'object') return JSON.stringify(v)
  return `${v}${f?.unit ? ` ${f.unit}` : ''}`
}

// What a record is, in a few words: its date and main names.
function describe(table, row, names) {
  if (!row) return null
  const t = typeOf(table)
  if (!t) return row[EXTRA_TABLES[table]?.labelField] || null
  const parts = [formatDate(row[t.dateField])]
  for (const f of t.fields) {
    if (parts.length >= 3) break
    if (f.name === t.dateField) continue
    if (f.type === 'ref' && row[f.name]) parts.push(row[`${f.name}__ref`]?.[f.ref.labelField] || names.get(row[f.name]) || '')
    else if (f.sum && row[f.name] != null) parts.push(`${row[f.name]}${f.unit ? ` ${f.unit}` : ''}`)
    else if (f.name === 'batch_code') parts.push(row.batch_code)
  }
  return parts.filter(Boolean).join(' · ')
}

// Many rows added by one import in one go are shown as one line.
function collapse(rows) {
  const out = []
  for (const r of rows) {
    const last = out[out.length - 1]
    if (
      r.action === 'insert' &&
      last?.action === 'insert' &&
      last.table_name === r.table_name &&
      last.changed_by_email === r.changed_by_email &&
      last.source === r.source &&
      Math.abs(new Date(last.at) - new Date(r.at)) < 5 * 60 * 1000
    ) {
      last.count = (last.count || 1) + 1
      continue
    }
    out.push({ ...r })
  }
  return out
}

const ACTIONS = {
  insert: { label: 'Added', icon: PlusCircle, cls: 'bg-brand-green/[0.12] text-brand-green' },
  update: { label: 'Changed', icon: Pencil, cls: 'bg-brand-orange/20 text-[#7a4f00]' },
  delete: { label: 'Deleted', icon: Trash2, cls: 'bg-red-100 text-red-700' },
}

export default function History() {
  const { can } = useAuth()
  const isAdmin = can('admin.manage')
  const [filters, setFilters] = useState({ workspace: '', table: '', action: '', person: '', from: addDays(todayISO(), -30), to: todayISO() })
  const [rows, setRows] = useState(null)
  const [more, setMore] = useState(false)
  const [records, setRecords] = useState(new Map()) // id -> current row
  const [names, setNames] = useState(new Map()) // referenced id -> name
  const [message, setMessage] = useState(null)
  const [people, setPeople] = useState([])

  const load = useCallback(
    async (offset = 0) => {
      if (!offset) setRows(null)
      let q = supabase
        .from('audit_log')
        .select('*')
        .gte('at', `${filters.from}T00:00:00`)
        .lt('at', `${addDays(filters.to, 1)}T00:00:00`)
        .order('at', { ascending: false })
        .order('id', { ascending: false })
        .range(offset, offset + PAGE - 1)
      if (filters.workspace) q = q.eq('workspace', filters.workspace)
      if (filters.table) q = q.eq('table_name', filters.table)
      if (filters.action) q = q.eq('action', filters.action)
      if (filters.person) q = q.eq('changed_by_email', filters.person)
      const { data, error } = await q
      if (error) {
        setRows([])
        return setMessage({ tone: 'error', text: error.message.includes('audit_log') ? 'Run supabase/migrations/007_analyst_tools.sql to turn on the edit history (SETUP.md).' : error.message })
      }
      const list = offset ? [...(rows || []), ...data] : data
      setMore(data.length === PAGE)
      setRows(list)

      // Current state of the changed records, and names for every id that appears.
      const byTable = {}
      for (const r of data) if (r.action === 'update' && r.record_id) (byTable[r.table_name] ||= new Set()).add(r.record_id)
      const found = new Map(offset ? records : [])
      await Promise.all(
        Object.entries(byTable).map(async ([table, ids]) => {
          const t = typeOf(table)
          const { data: recs } = await supabase.from(table).select(t ? selectFor(t) : '*').in('id', [...ids])
          for (const rec of recs || []) found.set(rec.id, rec)
        }),
      )
      setRecords(found)

      const refIds = { ref_partners: new Set(), ffaa_products: new Set(), bsf_batches: new Set(), ffaa_categories: new Set(), ffaa_sectors: new Set(), ffaa_programmes: new Set() }
      for (const r of data) {
        for (const vals of [r.old_values, r.new_values]) {
          for (const [k, v] of Object.entries(vals || {})) {
            if (!v || typeof v !== 'string') continue
            const f = fieldOf(r.table_name, k)
            const refTable = f?.ref?.table
            if (refTable && refIds[refTable]) refIds[refTable].add(v)
          }
        }
      }
      const nm = new Map(offset ? names : [])
      await Promise.all(
        Object.entries(refIds)
          .filter(([, s]) => s.size)
          .map(async ([table, s]) => {
            const label = table === 'bsf_batches' ? 'batch_code' : 'name'
            const { data: got } = await supabase.from(table).select(`id, ${label}`).in('id', [...s])
            for (const g of got || []) nm.set(g.id, g[label])
          }),
      )
      setNames(nm)
    },
    [filters], // eslint-disable-line react-hooks/exhaustive-deps
  )

  useEffect(() => {
    load(0)
  }, [load])

  useEffect(() => {
    supabase
      .from('audit_log')
      .select('changed_by_email')
      .not('changed_by_email', 'is', null)
      .order('at', { ascending: false })
      .limit(2000)
      .then(({ data }) => setPeople([...new Set((data || []).map((r) => r.changed_by_email))]))
  }, [])

  const restore = async (r) => {
    if (!window.confirm('Put this deleted record back exactly as it was?')) return
    const row = { ...r.old_values }
    for (const k of GENERATED) delete row[k]
    const { error } = await supabase.from(r.table_name).insert(row)
    if (error) return setMessage({ tone: 'error', text: error.code === '23505' ? 'This record is already back.' : error.message })
    invalidateTable(r.table_name)
    setMessage({ tone: 'ok', text: 'Record restored.' })
    load(0)
  }

  const shown = useMemo(() => collapse(rows || []), [rows])
  const tables = [...RECORD_TYPES.map((t) => [t.table, tableLabel(t.table)]), ...Object.entries(EXTRA_TABLES).map(([k, v]) => [k, v.label])]
  const set = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }))

  return (
    <div>
      <PageHeader
        eyebrow="Data quality"
        title="Edit history"
        subtitle="Every record added, changed or deleted: who, when, and what the old value was. History can't be edited."
      />

      <div className="card mb-4 grid grid-cols-2 gap-3 p-4 md:grid-cols-3 xl:grid-cols-6">
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-brand-muted">Workspace</span>
          <select className="input" value={filters.workspace} onChange={set('workspace')}>
            <option value="">Both</option>
            {Object.entries(WORKSPACES).map(([k, w]) => <option key={k} value={k}>{w.name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-brand-muted">Records</span>
          <select className="input" value={filters.table} onChange={set('table')}>
            <option value="">All</option>
            {tables.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-brand-muted">What happened</span>
          <select className="input" value={filters.action} onChange={set('action')}>
            <option value="">Anything</option>
            <option value="insert">Added</option>
            <option value="update">Changed</option>
            <option value="delete">Deleted</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-brand-muted">By</span>
          <select className="input" value={filters.person} onChange={set('person')}>
            <option value="">Anyone</option>
            {people.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-brand-muted">From</span>
          <input type="date" className="input" value={filters.from} max={filters.to} onChange={set('from')} />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-brand-muted">To</span>
          <input type="date" className="input" value={filters.to} min={filters.from} onChange={set('to')} />
        </label>
      </div>

      <Notice message={message} />

      {!rows ? (
        <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading history…</div>
      ) : shown.length === 0 ? (
        <div className="card p-8 text-center text-sm text-brand-muted">
          <HistoryIcon className="mx-auto mb-2" size={22} />
          Nothing in this range. History starts from the day migration 007 was run.
        </div>
      ) : (
        <div className="card divide-y divide-brand-line/60">
          {shown.map((r) => {
            const a = ACTIONS[r.action]
            const Icon = a.icon
            const rec = records.get(r.record_id)
            const what = r.action === 'delete' ? describe(r.table_name, r.old_values, names) : describe(r.table_name, rec, names)
            return (
              <motion.div key={r.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-2 px-5 py-4 md:flex-row md:gap-5">
                <div className="w-44 shrink-0 text-xs text-brand-muted">
                  <p className="font-semibold text-brand-ink">{new Date(r.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                  <p className="truncate">{r.changed_by_email || 'System'}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`badge ${a.cls}`}><Icon size={12} /> {a.label}{r.count > 1 ? ` ${r.count}` : ''}</span>
                    <span className="text-sm font-semibold">{tableLabel(r.table_name, r.workspace)}</span>
                    {r.source === 'import' && <span className="badge bg-brand-ink/[0.06] text-brand-muted">import</span>}
                  </div>
                  {r.count > 1 ? (
                    <p className="mt-1 text-sm text-brand-muted">{r.count} records added together{r.source === 'import' ? ' by an import' : ''}.</p>
                  ) : (
                    what && <p className="mt-1 text-sm text-brand-muted">{what}</p>
                  )}
                  {r.action === 'update' && (
                    <div className="mt-2 flex flex-col gap-1">
                      {Object.keys(r.new_values || {}).map((k) => (
                        <p key={k} className="text-sm">
                          <span className="text-brand-muted">{fieldOf(r.table_name, k)?.label || humanize(k)}:</span>{' '}
                          <span className="rounded bg-red-50 px-1 text-red-800 line-through decoration-red-300">{formatValue(r.table_name, k, r.old_values?.[k], names)}</span>
                          {' → '}
                          <span className="rounded bg-brand-green/10 px-1 font-semibold text-brand-green">{formatValue(r.table_name, k, r.new_values[k], names)}</span>
                        </p>
                      ))}
                    </div>
                  )}
                  {r.action === 'update' && !rec && r.record_id && <p className="mt-1 text-xs text-brand-muted">This record has since been deleted.</p>}
                </div>
                {r.action === 'delete' && isAdmin && r.old_values && (
                  <button className="btn-ghost self-start" onClick={() => restore(r)}><RotateCcw size={14} /> Restore</button>
                )}
              </motion.div>
            )
          })}
        </div>
      )}
      {more && (
        <div className="mt-4 flex justify-center">
          <button className="btn-ghost" onClick={() => load(rows.length)}>Load older changes</button>
        </div>
      )}
    </div>
  )
}
