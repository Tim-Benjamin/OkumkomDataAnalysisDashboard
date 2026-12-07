import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { GitMerge, Loader2, Plus, Search, Sparkles, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fetchAll } from '../../lib/useRecords'
import { invalidateTable } from '../../lib/refCache'
import { similarPairs } from '../../lib/similar'
import { Modal, Notice, PageHeader } from '../../components/ui'

// The lists that can be merged, and every record column that points at them.
const LISTS = [
  {
    key: 'bsf-partners',
    label: 'BSF suppliers and customers',
    list: 'partner',
    table: 'ref_partners',
    labelField: 'name',
    columns: 'id, name, kind',
    filter: { workspace: 'bsf' },
    uses: [
      ['bsf_waste_receipts', 'supplier_id'],
      ['bsf_sales', 'customer_id'],
    ],
  },
  {
    key: 'ffaa-partners',
    label: 'FFAA donors, suppliers, agencies and schools',
    list: 'partner',
    table: 'ref_partners',
    labelField: 'name',
    columns: 'id, name, kind',
    filter: { workspace: 'ffaa' },
    uses: [
      ['ffaa_stock_receipts', 'partner_id'],
      ['ffaa_stock_issues', 'partner_id'],
      ['ffaa_beneficiary_counts', 'partner_id'],
    ],
  },
  {
    key: 'products',
    label: 'FFAA products',
    list: 'product',
    table: 'ffaa_products',
    labelField: 'name',
    columns: 'id, name, default_kg_per_unit',
    uses: [
      ['ffaa_stock_receipts', 'product_id'],
      ['ffaa_stock_issues', 'product_id'],
    ],
  },
  {
    key: 'batches',
    label: 'BSF batches',
    list: 'batch',
    table: 'bsf_batches',
    labelField: 'batch_code',
    columns: 'id, batch_code, start_date, source_file',
    uses: [
      ['bsf_feedings', 'batch_id'],
      ['bsf_harvests', 'batch_id'],
      ['bsf_larvae_allocations', 'batch_id'],
      ['bsf_frass_processing', 'batch_id'],
    ],
  },
]

const isPlaceholder = (row) => typeof row.source_file === 'string' && row.source_file.endsWith('› referenced batch')

function detail(cfg, row) {
  if (cfg.list === 'partner') return row.kind
  if (cfg.list === 'product') return row.default_kg_per_unit != null ? `${Number(row.default_kg_per_unit)} kg per unit` : ''
  return `${row.start_date}${isPlaceholder(row) ? ' · placeholder' : ''}`
}

export default function Names() {
  const [cfgKey, setCfgKey] = useState(LISTS[0].key)
  const cfg = LISTS.find((l) => l.key === cfgKey)
  const [items, setItems] = useState(null)
  const [aliases, setAliases] = useState([])
  const [message, setMessage] = useState(null)
  const [confirm, setConfirm] = useState(null) // { keep, drop }
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [manual, setManual] = useState({ keep: '', drop: '' })
  const [newAlias, setNewAlias] = useState({}) // id -> text

  const load = useCallback(async () => {
    setItems(null)
    let q = supabase.from(cfg.table).select(cfg.columns).limit(5000)
    for (const [k, v] of Object.entries(cfg.filter || {})) q = q.eq(k, v)
    const [{ data, error }, al, ...uses] = await Promise.all([
      q,
      supabase.from('name_aliases').select('id, alias, target_id').eq('list', cfg.list),
      ...cfg.uses.map(([table, col]) => fetchAll(() => supabase.from(table).select(col).not(col, 'is', null))),
    ])
    if (error) return setMessage({ tone: 'error', text: error.message })
    if (al.error) setMessage({ tone: 'error', text: 'Run supabase/migrations/007_analyst_tools.sql to use this page (SETUP.md).' })
    const counts = new Map()
    uses.forEach((rows, i) => {
      const col = cfg.uses[i][1]
      for (const r of rows) counts.set(r[col], (counts.get(r[col]) || 0) + 1)
    })
    const rows = (data || []).map((r) => ({ ...r, name: r[cfg.labelField], records: counts.get(r.id) || 0 }))
    rows.sort((a, b) => a.name.localeCompare(b.name))
    setItems(rows)
    setAliases(al.data || [])
  }, [cfg])

  useEffect(() => {
    setMessage(null)
    setManual({ keep: '', drop: '' })
    load()
  }, [load])

  const byId = useMemo(() => new Map((items || []).map((r) => [r.id, r])), [items])

  // Suggestions: same kind only for partners (a donor and a school are not duplicates).
  const pairs = useMemo(() => {
    if (!items) return []
    const groups = cfg.list === 'partner' ? Object.values(groupBy(items, (r) => r.kind)) : [items]
    return groups.flatMap((g) => similarPairs(g, cfg.list))
  }, [items, cfg])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!items) return []
    if (!q) return items
    return items.filter((r) => r.name.toLowerCase().includes(q) || aliases.some((a) => a.target_id === r.id && a.alias.toLowerCase().includes(q)))
  }, [items, aliases, query])

  const merge = async () => {
    const { keep, drop } = confirm
    setBusy(true)
    const { data, error } = await supabase.rpc('merge_names', { p_list: cfg.list, p_keep: keep.id, p_drop: drop.id })
    setBusy(false)
    setConfirm(null)
    if (error) return setMessage({ tone: 'error', text: error.message })
    setMessage({ tone: 'ok', text: `Merged "${data.merged}" into "${data.kept}". ${data.records_moved} record(s) moved. "${data.merged}" is now saved as another spelling, so imports match it.` })
    invalidateTable(cfg.table)
    cfg.uses.forEach(([t]) => invalidateTable(t))
    setManual({ keep: '', drop: '' })
    load()
  }

  const addAlias = async (row) => {
    const alias = (newAlias[row.id] || '').trim()
    if (!alias) return
    const { error } = await supabase.from('name_aliases').insert({ list: cfg.list, target_id: row.id, alias })
    if (error) {
      return setMessage({ tone: 'error', text: error.code === '23505' ? `"${alias}" is already saved as a spelling of another name.` : error.message })
    }
    setNewAlias((s) => ({ ...s, [row.id]: '' }))
    setMessage({ tone: 'ok', text: `Imports will now read "${alias}" as "${row.name}".` })
    load()
  }

  const removeAlias = async (a) => {
    const { error } = await supabase.from('name_aliases').delete().eq('id', a.id)
    if (error) return setMessage({ tone: 'error', text: error.message })
    load()
  }

  const ask = (keep, drop) => setConfirm({ keep, drop })

  return (
    <div>
      <PageHeader
        eyebrow="Admin"
        title="Names and duplicates"
        subtitle="Merge names that mean the same supplier, product or batch, and save other spellings so the next import matches them."
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {LISTS.map((l) => (
          <button key={l.key} onClick={() => setCfgKey(l.key)} className={`rounded-pill px-4 py-1.5 text-sm font-semibold ${l.key === cfgKey ? 'bg-brand-ink text-white' : 'bg-brand-paper text-brand-muted shadow-card hover:text-brand-ink'}`}>
            {l.label}
          </button>
        ))}
      </div>

      <Notice message={message} />

      {!items ? (
        <div className="flex items-center gap-2 text-sm text-brand-muted"><Loader2 size={16} className="animate-spin" /> Loading…</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1.2fr]">
          <div className="flex flex-col gap-4">
            <div className="card p-5">
              <p className="flex items-center gap-2 font-bold"><Sparkles size={16} className="text-brand-orange-dark" /> Possible duplicates</p>
              <p className="text-xs text-brand-muted">Names that look alike. Pick the one to keep; the other's records move to it.</p>
              <div className="mt-4 flex flex-col gap-3">
                {pairs.length === 0 && <p className="text-sm text-brand-muted">None found.</p>}
                {pairs.map(({ a, b, reason }) => (
                  <div key={`${a.id}${b.id}`} className="rounded-2xl border border-brand-line p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-brand-muted">{reason}</p>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {[
                        [a, b],
                        [b, a],
                      ].map(([keep, drop]) => (
                        <button key={keep.id} onClick={() => ask(keep, drop)} className="rounded-xl bg-brand-cream px-3 py-2 text-left text-sm hover:bg-brand-orange/20">
                          <span className="block text-[11px] font-semibold text-brand-green">Keep</span>
                          <span className="block font-semibold">{keep.name}</span>
                          <span className="block text-xs text-brand-muted">{keep.records} record(s) · {detail(cfg, keep)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card p-5">
              <p className="flex items-center gap-2 font-bold"><GitMerge size={16} /> Merge any two</p>
              <div className="mt-3 grid grid-cols-1 gap-3">
                {[
                  ['keep', 'Keep this name'],
                  ['drop', 'Merge this one into it'],
                ].map(([k, label]) => (
                  <label key={k} className="block">
                    <span className="mb-1 block text-xs font-semibold text-brand-muted">{label}</span>
                    <select className="input" value={manual[k]} onChange={(e) => setManual((m) => ({ ...m, [k]: e.target.value }))}>
                      <option value="">Choose…</option>
                      {items.filter((r) => r.id !== manual[k === 'keep' ? 'drop' : 'keep']).map((r) => (
                        <option key={r.id} value={r.id}>{r.name} ({r.records}){cfg.list === 'partner' ? ` · ${r.kind}` : ''}</option>
                      ))}
                    </select>
                  </label>
                ))}
                <button className="btn-green justify-self-start" disabled={!manual.keep || !manual.drop} onClick={() => ask(byId.get(manual.keep), byId.get(manual.drop))}>
                  <GitMerge size={15} /> Merge
                </button>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold">All names ({items.length})</p>
                <p className="text-xs text-brand-muted">Add a spelling the stock officer uses, before importing, and the file matches this name.</p>
              </div>
              <label className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-muted" />
                <input className="input w-56 pl-8" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
              </label>
            </div>
            <div className="mt-4 max-h-[640px] overflow-y-auto pr-1" data-lenis-prevent>
              {shown.map((r) => {
                const own = aliases.filter((a) => a.target_id === r.id)
                return (
                  <div key={r.id} className="border-b border-brand-line/60 py-3 last:border-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-semibold">{r.name}</p>
                      <p className="text-xs text-brand-muted">{r.records} record(s){detail(cfg, r) ? ` · ${detail(cfg, r)}` : ''}</p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {own.map((a) => (
                        <span key={a.id} className="badge bg-brand-orange/15 text-[#7a4f00]">
                          {a.alias}
                          <button onClick={() => removeAlias(a)} aria-label={`Remove spelling ${a.alias}`} className="rounded-full hover:bg-black/10"><X size={12} /></button>
                        </span>
                      ))}
                      <form onSubmit={(e) => { e.preventDefault(); addAlias(r) }} className="flex items-center gap-1">
                        <input className="input w-40 py-1 text-xs" placeholder="Other spelling" value={newAlias[r.id] || ''} onChange={(e) => setNewAlias((s) => ({ ...s, [r.id]: e.target.value }))} />
                        <button className="rounded-full p-1.5 text-brand-green hover:bg-brand-green/10" aria-label="Add spelling"><Plus size={14} /></button>
                      </form>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {confirm && (
          <Modal title="Merge these names?" onClose={() => !busy && setConfirm(null)}>
            <div className="rounded-2xl bg-brand-cream p-4 text-sm">
              <p>
                <strong>{confirm.drop.name}</strong> <span className="text-brand-muted">({confirm.drop.records} record(s))</span>
              </p>
              <p className="my-1 text-brand-muted">merges into</p>
              <p>
                <strong>{confirm.keep.name}</strong> <span className="text-brand-muted">({confirm.keep.records} record(s))</span>
              </p>
            </div>
            <ul className="mt-4 list-disc space-y-1 pl-5 text-sm text-brand-muted">
              <li>All {confirm.drop.records} record(s) of "{confirm.drop.name}" move to "{confirm.keep.name}".</li>
              <li>Empty details of "{confirm.keep.name}" are filled from "{confirm.drop.name}".</li>
              <li>"{confirm.drop.name}" is saved as another spelling, so future imports match it.</li>
              <li>Every change is kept in the edit history. There's no one-click undo.</li>
            </ul>
            <div className="mt-6 flex justify-end gap-2">
              <button className="btn-ghost" onClick={() => setConfirm(null)} disabled={busy}>Cancel</button>
              <button className="btn-green" onClick={merge} disabled={busy}>{busy ? <Loader2 size={15} className="animate-spin" /> : <GitMerge size={15} />} Merge</button>
            </div>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  )
}

function groupBy(rows, fn) {
  const out = {}
  for (const r of rows) (out[fn(r)] ||= []).push(r)
  return out
}
