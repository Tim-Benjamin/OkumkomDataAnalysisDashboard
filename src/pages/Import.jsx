import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Link, useParams } from 'react-router-dom'
import readXlsxFile, { readSheetNames } from 'read-excel-file'
import { FileSpreadsheet, UploadCloud, CheckCircle2, AlertTriangle, XCircle, Copy, Sparkles, ArrowLeft, Loader2, History } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { WORKSPACES } from '../lib/workspaces'
import { getType } from '../lib/recordTypes'
import { formatDate, formatMonth, thisMonth, todayISO } from '../lib/dates'
import { prevKey } from '../lib/periods'
import { parseBsfMonthly } from '../lib/importers/bsfMonthly'
import { parseFfaaInventory, listInventorySheets } from '../lib/importers/ffaaInventory'
import { parseFfaaBeneficiary, listBeneficiarySheets } from '../lib/importers/ffaaBeneficiary'
import { applyFix, effectiveStatus, prepareImport, runImport, ImportBlocked } from '../lib/importers/resolve'
import { checkWorkbook, discrepancyRows } from '../lib/importers/workbookCheck'
import { addWorkingDays } from '../lib/quality'
import WorkbookCheck from '../components/WorkbookCheck'
import ClearMonth from '../components/ClearMonth'
import TemplateDownload from '../components/TemplateDownload'
import GapList from '../components/GapList'
import { gapsFromPrepared } from '../lib/gaps'
import { loadStockContext, stockShortfalls } from '../lib/stockCheck'
import { fetchAll } from '../lib/useRecords'
import { useAuth } from '../context/AuthContext'
import { RefreshCcw } from 'lucide-react'
import { PageHeader } from '../components/ui'

const KINDS = {
  bsf: [
    {
      key: 'bsf_monthly',
      title: 'Monthly production file',
      subtitle: 'Offinso BSF Production Tracking: Egg Collection, Incubation, Larvae Rearing, Harvesting, Frass Processing, Waste Input and Environment tabs.',
      parse: parseBsfMonthly,
      pickSheets: null,
    },
  ],
  ffaa: [
    {
      key: 'ffaa_inventory',
      title: 'Inventory workbook',
      subtitle: 'The month\'s DONATED and PURCHASED tabs (food received) and ISSUED tab (food going out). Dashboard tabs are skipped; the app calculates them.',
      parse: parseFfaaInventory,
      pickSheets: (names, month) => {
        const m = Number(month.slice(5))
        return listInventorySheets(names).map((s) => ({ ...s, checked: s.monthNumber === m, label: `${s.name.trim()} (${s.kind})` })).sort((a, b) => b.checked - a.checked)
      },
    },
    {
      key: 'ffaa_beneficiary',
      title: 'Beneficiary Weekly Record',
      subtitle: 'People served per programme per week. Each week\'s Agency #, School and Direct numbers become one line each.',
      parse: parseFfaaBeneficiary,
      pickSheets: (names, month) => {
        const m = Number(month.slice(5))
        return listBeneficiarySheets(names).map((s) => ({ ...s, checked: s.monthNumber === m, label: s.name.trim() })).sort((a, b) => b.checked - a.checked)
      },
    },
  ],
}

const STATUS = {
  ok: { label: 'Ready', icon: CheckCircle2, cls: 'bg-brand-green/[0.12] text-brand-green' },
  warning: { label: 'Ready, with notes', icon: AlertTriangle, cls: 'bg-brand-orange/20 text-[#7a4f00]' },
  error: { label: 'Needs fixing', icon: XCircle, cls: 'bg-red-100 text-red-700' },
  duplicate: { label: 'Already imported', icon: Copy, cls: 'bg-brand-ink/[0.08] text-brand-muted' },
  exists: { label: 'Already in the app', icon: Copy, cls: 'bg-brand-ink/[0.08] text-brand-muted' },
}

function StatusPill({ status }) {
  const s = STATUS[status]
  const Icon = s.icon
  return (
    <span className={`badge whitespace-nowrap ${s.cls}`}>
      <Icon size={12} /> {s.label}
    </span>
  )
}

function cellText(type, field, row) {
  const v = row.values[field.name]
  if (field.type === 'ref') {
    const name = row.display[field.name]
    if (!name) return ''
    return typeof v === 'string' && v.startsWith('new:') ? `${name} (new)` : name
  }
  if (v === '' || v == null) return ''
  if (field.type === 'date') return formatDate(v)
  if (field.type === 'select') return field.options.find((o) => o.value === v)?.label ?? v
  if (field.type === 'boolean') return v ? 'Yes' : 'No'
  return String(v)
}

async function readWorkbook(file, names) {
  const sheets = {}
  for (const n of names) sheets[n] = await readXlsxFile(file, { sheet: n })
  return sheets
}

export default function Import() {
  const { workspace } = useParams()
  const ws = WORKSPACES[workspace]
  const kinds = KINDS[workspace]

  const [kind, setKind] = useState(kinds[0])
  // A month's file is imported after the month ends, so start on last month.
  const [month, setMonth] = useState(() => prevKey('monthly', thisMonth()))
  const [monthHint, setMonthHint] = useState(null) // { month, count, total } when most rows are dated in another month
  const [file, setFile] = useState(null)
  const [sheetList, setSheetList] = useState(null) // [{name,label,checked}]
  const [phase, setPhase] = useState('choose') // choose | sheets | reading | preview | importing | done
  const [error, setError] = useState(null)
  const [parsed, setParsed] = useState(null)
  const [plan, setPlan] = useState(null) // { prepared, pending, lists }
  const [filter, setFilter] = useState('all')
  const [replace, setReplace] = useState({}) // 'typeKey|YYYY-MM' -> true
  const { can } = useAuth()
  const isAdmin = can('admin.manage')
  const replaceSet = useMemo(() => new Set(Object.keys(replace).filter((k) => replace[k])), [replace])
  const st = (r) => effectiveStatus(r, replaceSet)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState(null)
  const [blocked, setBlocked] = useState(null) // rows the database refused; nothing was saved
  const [stockCtx, setStockCtx] = useState(null) // FFAA: stock before the month, for the stock check
  const [history, setHistory] = useState([])
  const [wbCheck, setWbCheck] = useState(null)
  const [logged, setLogged] = useState(null)
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    setKind(kinds[0])
    reset()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace])

  const loadHistory = useCallback(async () => {
    const { data } = await supabase.from('import_runs').select('*').eq('workspace', workspace).order('created_at', { ascending: false }).limit(8)
    setHistory(data || [])
  }, [workspace])
  useEffect(() => {
    loadHistory()
  }, [loadHistory])

  function reset() {
    setFile(null)
    setSheetList(null)
    setParsed(null)
    setPlan(null)
    setResult(null)
    setBlocked(null)
    setError(null)
    setFilter('all')
    setReplace({})
    setProgress(0)
    setWbCheck(null)
    setLogged(null)
    setMonthHint(null)
    setPhase('choose')
  }

  const onFile = async (f) => {
    if (!f) return
    setError(null)
    if (!/\.xlsx$/i.test(f.name)) return setError('Please choose an Excel file ending in .xlsx. In Google Sheets: File → Download → Microsoft Excel (.xlsx).')
    setFile(f)
    try {
      const names = await readSheetNames(f)
      if (kind.pickSheets) {
        const list = kind.pickSheets(names, month)
        if (!list.length) return setError('No matching tabs found in this file. Is it the right file for this import type?')
        setSheetList(list)
        setPhase('sheets')
      } else {
        await check(f, names)
      }
    } catch (e) {
      setError(`Could not open the file: ${e.message}`)
    }
  }

  const check = async (f = file, names = sheetList?.filter((s) => s.checked).map((s) => s.name), m = month) => {
    if (!names?.length) return setError('Tick at least one tab.')
    setPhase('reading')
    setError(null)
    try {
      const sheets = await readWorkbook(f, names)
      const res = kind.parse(sheets, { month: m, sheetNames: names })
      if (!res.items.length) {
        setPhase(sheetList ? 'sheets' : 'choose')
        return setError(`No records found in ${res.used.length ? res.used.join(', ') : 'the file'}. ${res.skipped.map((s) => `${s.sheet}: ${s.reason}`).join('. ')}`)
      }
      setParsed(res)
      const prepared = await prepareImport({ workspace, fileName: f.name, items: res.items })
      setWbCheck(checkWorkbook(kind.key, sheets, prepared.prepared, { month: m, ignored: res.ignored || [] }))
      setStockCtx(null)
      if (prepared.prepared.some((r) => r.typeKey === 'issues')) {
        loadStockContext(supabase, fetchAll, prepared.prepared, m)
          .then(setStockCtx)
          .catch((e) => setStockCtx({ error: e.message }))
      }
      // Most rows dated in another month usually means the wrong month was picked. That matters:
      // dates the spreadsheet stored with day and month swapped are only put right for the month picked.
      const byMonth = {}
      for (const r of prepared.prepared) if (r.month) byMonth[r.month] = (byMonth[r.month] || 0) + 1
      const [top, count] = Object.entries(byMonth).sort((a, b) => b[1] - a[1])[0] || []
      const total = prepared.prepared.filter((r) => r.month).length
      setMonthHint(top && top !== m && count * 2 > total ? { month: top, count, total } : null)
      setPlan(prepared)
      setPhase('preview')
    } catch (e) {
      setError(e.message)
      setPhase(sheetList ? 'sheets' : 'choose')
    }
  }

  const counts = useMemo(() => {
    const c = { all: 0, ok: 0, warning: 0, error: 0, duplicate: 0 }
    for (const r of plan?.prepared || []) {
      c.all++
      const s2 = st(r)
      c[s2 === 'exists' ? 'duplicate' : s2]++
    }
    return c
  }, [plan, replaceSet]) // eslint-disable-line react-hooks/exhaustive-deps

  const toImport = counts.ok + counts.warning
  const neededPending = useMemo(() => {
    if (!plan) return []
    const keys = new Set(
      plan.prepared
        .filter((r) => ['ok', 'warning'].includes(st(r)))
        .flatMap((r) => Object.values(r.values).filter((v) => typeof v === 'string' && v.startsWith('new:')).map((v) => v.slice(4))),
    )
    return plan.pending.filter((p) => keys.has(p.key) && p.payload) // payload null = batch from this file's Incubation tab
  }, [plan, replaceSet]) // eslint-disable-line react-hooks/exhaustive-deps

  const fix = (row, field, value) => {
    setPlan((p) => ({ ...p, prepared: p.prepared.map((r) => (r.id === row.id ? applyFix(workspace, r, field, value) : r)) }))
  }

  const doImport = async (exclude = []) => {
    setPhase('importing')
    setError(null)
    setBlocked(null)
    setProgress(0)
    try {
      const res = await runImport({
        workspace,
        kind: kind.key,
        fileName: file.name,
        month,
        sheets: parsed.used,
        prepared: plan.prepared,
        pending: plan.pending,
        onProgress: setProgress,
        replaceMonths: [...replaceSet].map((k) => ({ typeKey: k.split('|')[0], month: k.split('|')[1] })),
        exclude,
      })
      setResult(res)
      setPhase('done')
      loadHistory()
      logDifferences()
    } catch (e) {
      if (e instanceof ImportBlocked) setBlocked({ rows: e.failed, excluded: exclude })
      else setError(`Import stopped: ${e.message}. Nothing was saved, so you can fix the problem and try again.`)
      setPhase('preview')
    }
  }

  // Workbook totals that don't match their rows go into the discrepancy register (once).
  const logDifferences = async () => {
    const rows = discrepancyRows({ workspace, fileName: file.name, lines: wbCheck?.lines || [], today: todayISO(), followUpDue: addWorkingDays(todayISO(), 2) })
    if (!rows.length) return
    if (!can(`${workspace}.edit`) && !can('quality.edit')) return setLogged({ error: 'you need edit or data-quality permission' })
    const { data: existing } = await supabase.from('dq_discrepancies').select('dataset, description').eq('workspace', workspace).in('dataset', [...new Set(rows.map((r) => r.dataset))])
    const seen = new Set((existing || []).map((e) => `${e.dataset}|${e.description.split(' Found by')[0]}`))
    const fresh = rows.filter((r) => !seen.has(`${r.dataset}|${r.description.split(' Found by')[0]}`))
    if (!fresh.length) return setLogged({ existing: rows.length })
    const { error } = await supabase.from('dq_discrepancies').insert(fresh)
    setLogged(error ? { error: error.message } : { added: fresh.length })
  }

  const grouped = useMemo(() => {
    const g = {}
    for (const r of plan?.prepared || []) {
      const s2 = st(r) === 'exists' ? 'duplicate' : st(r)
      if (filter !== 'all' && s2 !== filter) continue
      ;(g[r.typeKey] ||= []).push(r)
    }
    return g
  }, [plan, filter])

  // Options for fixing a missing reference (e.g. batch on a harvest row)
  const fixOptions = (field) => {
    if (!plan) return []
    const existing = [...new Map([...(plan.lists[field]?.values() || [])].map((x) => [x.id, { value: x.id, label: x.name }])).values()] // aliases point at the same entry
    const fromFile = plan.pending.filter((p) => p.field === field).map((p) => ({ value: `new:${p.key}`, label: `${p.name} (from this file)` }))
    return [...fromFile, ...existing.sort((a, b) => b.label.localeCompare(a.label))]
  }

  return (
    <div>
      <PageHeader eyebrow={ws.name} title="Import" subtitle="Upload the stock officer's monthly spreadsheet. Every row is checked and shown to you first. Nothing is saved until you confirm." />

      <AnimatePresence>
        {error && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-5 rounded-2xl bg-red-100 px-4 py-3 text-sm text-red-800">
            {error}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---------- Step 1 + 2: choose and upload ---------- */}
      {(phase === 'choose' || phase === 'sheets' || phase === 'reading') && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <div className="card p-5">
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-brand-green">1 · What are you importing?</p>
            <div className="flex flex-col gap-2">
              {kinds.map((k) => (
                <button
                  key={k.key}
                  onClick={() => {
                    setKind(k)
                    setSheetList(null)
                    setFile(null)
                    setPhase('choose')
                  }}
                  disabled={phase === 'reading'}
                  className={`rounded-2xl border p-4 text-left transition-colors ${kind.key === k.key ? 'border-brand-green bg-brand-green/[0.07]' : 'border-brand-line bg-white hover:border-brand-green/40'}`}
                >
                  <p className="flex items-center gap-2 font-bold"><FileSpreadsheet size={17} className="text-brand-green" /> {k.title}</p>
                  <p className="mt-1 text-xs text-brand-muted">{k.subtitle}</p>
                </button>
              ))}
            </div>
            <label className="mt-5 block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-brand-green">2 · Which month does it cover?</span>
              <input
                type="month"
                className="input"
                value={month}
                disabled={phase === 'reading'}
                onChange={(e) => {
                  if (!e.target.value) return
                  setMonth(e.target.value)
                  if (sheetList && file) readSheetNames(file).then((n) => setSheetList(kind.pickSheets(n, e.target.value)))
                }}
              />
              <span className="mt-1 block text-[11px] text-brand-muted">Used for dates written without a year, and to warn about dates from other months.</span>
            </label>
          </div>

          <div className="card p-5">
            <p className="mb-3 text-xs font-bold uppercase tracking-[0.12em] text-brand-green">3 · Upload the file</p>
            <p className="mb-3 rounded-xl bg-brand-green/[0.07] px-3 py-2 text-xs text-brand-ink">
              <strong>Same workbook every month?</strong> Upload it again and tick only the new month. Rows already imported are recognised by their contents, whatever the file is called, and skipped.
            </p>
            {phase !== 'sheets' ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragging(false)
                  onFile(e.dataTransfer.files?.[0])
                }}
                onClick={() => phase !== 'reading' && inputRef.current?.click()}
                className={`flex h-64 cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed text-center transition-colors ${
                  dragging ? 'border-brand-green bg-brand-green/[0.07]' : 'border-brand-line bg-brand-cream/50 hover:border-brand-green/50'
                }`}
              >
                {phase === 'reading' ? (
                  <>
                    <Loader2 className="animate-spin text-brand-green" size={34} />
                    <p className="font-semibold">Reading {file?.name}…</p>
                    <p className="text-xs text-brand-muted">Checking every row against the lists and rules</p>
                  </>
                ) : (
                  <>
                    <motion.div animate={{ y: dragging ? -6 : 0 }} className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-green text-white">
                      <UploadCloud size={26} />
                    </motion.div>
                    <p className="font-semibold">Drop the .xlsx file here, or click to choose</p>
                    <p className="max-w-sm text-xs text-brand-muted">From Google Sheets: File → Download → Microsoft Excel (.xlsx). Your file isn't changed.</p>
                  </>
                )}
                <input ref={inputRef} type="file" accept=".xlsx" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} onClick={(e) => (e.currentTarget.value = '')} />
              </div>
            ) : (
              <div>
                <p className="mb-1 font-semibold">{file?.name}</p>
                <p className="mb-3 text-xs text-brand-muted">Tick the tabs to import. Tabs for {formatMonth(month)} are ticked for you.</p>
                <div className="grid max-h-64 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2" data-lenis-prevent>
                  {sheetList.map((s, i) => (
                    <label key={s.name} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${s.checked ? 'border-brand-green bg-brand-green/[0.07]' : 'border-brand-line bg-white'}`}>
                      <input type="checkbox" className="accent-brand-green" checked={s.checked} onChange={() => setSheetList((l) => l.map((x, j) => (j === i ? { ...x, checked: !x.checked } : x)))} />
                      {s.label}
                    </label>
                  ))}
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button className="btn-ghost" onClick={reset}>Choose another file</button>
                  <button className="btn-green" onClick={() => check()}>Check these tabs</button>
                </div>
              </div>
            )}
          </div>
        </motion.div>
      )}

      {(phase === 'choose' || phase === 'sheets') && <TemplateDownload workspace={workspace} month={month} />}
      {isAdmin && (phase === 'choose' || phase === 'sheets') && <ClearMonth workspace={workspace} month={month} onCleared={loadHistory} />}

      {/* ---------- Step 4: preview ---------- */}
      {(phase === 'preview' || phase === 'importing') && plan && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <div className="card mb-4 flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <p className="flex items-center gap-2 font-bold"><FileSpreadsheet size={17} className="text-brand-green" /> {file.name}</p>
              <p className="text-xs text-brand-muted">
                {kind.title} · {formatMonth(month)} · Tabs read: {parsed.used.join(', ')}
                {parsed.skipped.length > 0 && ` · Skipped: ${parsed.skipped.map((s) => `${s.sheet.trim()} (${s.reason.toLowerCase()})`).join(', ')}`}
              </p>
            </div>
            <button className="btn-ghost" onClick={reset} disabled={phase === 'importing'}><ArrowLeft size={15} /> Start over</button>
          </div>

          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['ok', 'Ready'],
              ['warning', 'Ready, with notes'],
              ['error', 'Need fixing (skipped)'],
              ['duplicate', 'Already imported'],
            ].map(([k, label]) => (
              <button key={k} onClick={() => setFilter(filter === k ? 'all' : k)} className={`card p-4 text-left transition ${filter === k ? 'ring-2 ring-brand-green' : ''}`}>
                <p className="text-xs font-bold uppercase tracking-[0.1em] text-brand-muted">{label}</p>
                <p className="mt-1 text-2xl font-extrabold">{counts[k]}</p>
              </button>
            ))}
          </div>

          {blocked && (
            <div className="card mb-4 border-[#B4441B]/40 bg-red-50/60 p-5">
              <p className="flex items-center gap-2 font-bold text-[#8a2f10]"><XCircle size={17} /> Nothing was saved: {blocked.rows.length} row{blocked.rows.length === 1 ? '' : 's'} could not be saved</p>
              <p className="mt-1 text-sm">An import saves completely or not at all, so the database is exactly as it was. Fix these rows in the file and upload it again, or import everything else without them.</p>
              <div className="mt-3 max-h-56 overflow-y-auto rounded-xl bg-white/70 p-3 text-sm" data-lenis-prevent>
                {blocked.rows.slice(0, 50).map((f, i) => (
                  <p key={i}><span className="font-semibold">{String(f.sheet ?? '').trim()} row {f.row}:</span> {f.reason}</p>
                ))}
                {blocked.rows.length > 50 && <p className="text-brand-muted">… and {blocked.rows.length - 50} more</p>}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="btn-orange" disabled={phase === 'importing'} onClick={() => doImport([...blocked.excluded, ...blocked.rows.map((f) => f.id)])}>
                  Import the rest without {blocked.rows.length === 1 ? 'this row' : `these ${blocked.rows.length} rows`}
                </button>
                <button className="btn-ghost" onClick={() => setBlocked(null)}>Close</button>
              </div>
            </div>
          )}

          {monthHint && (
            <div className="card mb-4 border-[#B4441B]/40 bg-red-50/60 p-5">
              <p className="flex items-center gap-2 font-bold text-[#8a2f10]"><AlertTriangle size={17} /> Is this the {formatMonth(monthHint.month)} file?</p>
              <p className="mt-1 text-sm">
                {monthHint.count} of {monthHint.total} rows are dated {formatMonth(monthHint.month)}, but you chose <strong>{formatMonth(month)}</strong>. Dates the spreadsheet stored with day and month swapped (3 Nov saved as 11 Mar) are only put right for the month you choose, so with {formatMonth(month)} some rows would be saved in the wrong month.
              </p>
              <button
                className="btn-green mt-3"
                disabled={phase === 'importing'}
                onClick={async () => {
                  setMonth(monthHint.month)
                  setReplace({})
                  // Same tabs as before: the ticked ones, or (BSF) every tab, so the summary tabs are read for the workbook check.
                  const names = sheetList ? sheetList.filter((x) => x.checked).map((x) => x.name) : await readSheetNames(file)
                  check(file, names, monthHint.month)
                }}
              >
                Use {formatMonth(monthHint.month)} and check again
              </button>
            </div>
          )}

          <WorkbookCheck check={wbCheck} month={month} />

          {plan.prepared?.some((r) => r.typeKey === 'issues') && (
            stockCtx?.error ? (
              <div className="card mb-4 p-5 text-sm text-red-700">Could not check stock: {stockCtx.error}</div>
            ) : !stockCtx ? (
              <div className="card mb-4 flex items-center gap-2 p-5 text-sm text-brand-muted"><Loader2 size={15} className="animate-spin" /> Checking stock…</div>
            ) : (
              <GapList
                gaps={stockShortfalls(plan.prepared, month, stockCtx)}
                title="Stock check"
                subtitle="Rows that give out more of a product than is in stock on that day. Stock = records in the app before this month + this file's rows, in date order. Food received before records started in the app is not known, so early months can show shortfalls that aren't real."
                empty="No row gives out more than is in stock."
              />
            )
          )}

          <GapList
            gaps={plan.prepared?.length ? gapsFromPrepared(workspace, plan.prepared, month, todayISO()) : null}
            title={`Possible gaps in ${formatMonth(month)}`}
            subtitle="Weeks or rows where something looks missing from this file. Not errors: the rows still import. Check them with whoever keeps the log."
          />

          {plan.overlaps?.length > 0 && (
            <div className="card mb-4 p-5">
              <p className="flex items-center gap-2 font-bold"><RefreshCcw size={16} className="text-brand-green" /> Months that were imported before</p>
              <p className="mb-3 text-xs text-brand-muted">
                Rows that match exactly are skipped. Rows that don't match are either new entries or <strong>edits of rows imported before</strong> (for example a price added later). Importing edits on top would count them twice. If rows were edited, use <strong>Replace</strong>: it removes that month's imported records and imports the tab again. Records typed into the app are never removed.
              </p>
              <div className="flex flex-col gap-2">
                {plan.overlaps.map((o) => {
                  const k = `${o.typeKey}|${o.month}`
                  const risky = o.typeKey !== 'batches' && o.newOrChanged > 0
                  return (
                    <div key={k} className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${replace[k] ? 'border-brand-orange bg-brand-orange/10' : risky ? 'border-brand-orange/50' : 'border-brand-line'}`}>
                      <div className="text-sm">
                        <p className="font-semibold">{o.label} · {formatMonth(o.month)}</p>
                        <p className="text-xs text-brand-muted">
                          {o.existing} already imported · this file has {o.inFile}: {o.matching} match, {o.newOrChanged} new or changed
                        </p>
                      </div>
                      {isAdmin ? (
                        <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
                          <input type="checkbox" className="h-4 w-4 accent-brand-orange" checked={!!replace[k]} onChange={() => setReplace((r) => ({ ...r, [k]: !r[k] }))} />
                          {o.typeKey === 'batches' ? 'Update saved batches' : `Replace ${formatMonth(o.month)}`}
                        </label>
                      ) : (
                        risky && <span className="text-xs text-[#7a4f00]">If these are edits, ask an admin to replace this month</span>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {neededPending.length > 0 && (
            <div className="card mb-4 p-5">
              <p className="flex items-center gap-2 font-bold"><Sparkles size={16} className="text-brand-orange" /> New names this import will add to the lists</p>
              <p className="mb-3 text-xs text-brand-muted">Check the spelling. If one of these is really an existing name spelled differently, fix it in the file and upload again, so totals aren't split.</p>
              {Object.entries(neededPending.reduce((g, p) => ((g[p.group] ||= []).push(p), g), {})).map(([group, list]) => (
                <div key={group} className="mb-2">
                  <p className="mb-1 text-xs font-semibold text-brand-muted">{group} ({list.length})</p>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((p) => (
                      <span key={p.key} className="badge bg-brand-cream text-brand-ink">{p.name}</span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {Object.entries(grouped).map(([typeKey, rows]) => {
            const type = getType(workspace, typeKey)
            const cols = type.columns.slice(0, 6).map((n) => type.fields.find((f) => f.name === n))
            return (
              <div key={typeKey} className="card mb-4 overflow-hidden">
                <div className="flex items-center justify-between border-b border-brand-line/70 px-5 py-3">
                  <p className="font-bold">{type.label}</p>
                  <p className="text-xs text-brand-muted">{rows.length} row{rows.length === 1 ? '' : 's'}</p>
                </div>
                <div className="overflow-x-auto" data-lenis-prevent>
                  <table className="w-full min-w-[900px] text-sm">
                    <thead>
                      <tr className="bg-brand-cream/60 text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                        <th className="px-4 py-2.5">Tab · row</th>
                        <th className="px-4 py-2.5">Status</th>
                        {cols.map((f) => (
                          <th key={f.name} className="whitespace-nowrap px-4 py-2.5">{f.label}</th>
                        ))}
                        <th className="px-4 py-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 300).map((r) => (
                        <tr key={r.id} className="border-t border-brand-line/60 align-top">
                          <td className="whitespace-nowrap px-4 py-2.5 text-xs text-brand-muted">{r.sheet.trim()} · {r.row}</td>
                          <td className="px-4 py-2.5"><StatusPill status={st(r)} />{st(r) !== r.status && <p className="mt-1 text-[11px] text-brand-muted">Re-imported (Replace)</p>}</td>
                          {cols.map((f) => (
                            <td key={f.name} className="whitespace-nowrap px-4 py-2.5">
                              {r.status === 'error' && r.fixField === f.name ? (
                                <select className="input w-44 py-1 text-xs" value="" onChange={(e) => e.target.value && fix(r, f.name, e.target.value)}>
                                  <option value="">Pick {f.label.toLowerCase()}…</option>
                                  {fixOptions(f.name).map((o) => (
                                    <option key={o.value} value={o.value}>{o.label}</option>
                                  ))}
                                </select>
                              ) : (
                                cellText(type, f, r)
                              )}
                            </td>
                          ))}
                          <td className="min-w-[260px] px-4 py-2.5 text-xs">
                            {r.errors.map((m) => (
                              <p key={m} className="text-red-700">{m}</p>
                            ))}
                            {r.warnings.map((m) => (
                              <p key={m} className="text-[#7a4f00]">{m}</p>
                            ))}
                            {st(r) === 'duplicate' && <p className="text-brand-muted">Already imported: same tab and same values. Skipped so it isn't counted twice.</p>}
                            {r.status === 'exists' && st(r) === 'exists' && <p className="text-brand-muted">A batch with this ID is already saved.{r.updateBatchId && isAdmin ? ' Tick "Update saved batches" above to update it from this file.' : ''}</p>}
                            {r.status === 'exists' && st(r) !== 'exists' && <p className="text-brand-green">Will update the saved batch with this row's details.</p>}
                            {r.fillBatchId && st(r) !== 'duplicate' && <p className="text-brand-green">Will fill in the saved batch, not add a new one.</p>}
                            {r.fixed && <p className="text-brand-green">Fixed here.</p>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rows.length > 300 && <p className="px-5 py-3 text-xs text-brand-muted">Showing the first 300 of {rows.length} rows. All of them will be imported.</p>}
                </div>
              </div>
            )
          })}

          {/* Sticky action bar */}
          <div className="sticky bottom-4 z-10 mt-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-brand-ink p-3 pl-5 text-white shadow-xl">
              {phase === 'importing' ? (
                <div className="flex w-full items-center gap-4">
                  <Loader2 className="animate-spin text-brand-orange" size={20} />
                  <div className="h-2 flex-1 overflow-hidden rounded-pill bg-white/15">
                    <motion.div className="h-full rounded-pill bg-brand-orange" animate={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                  <span className="text-sm font-semibold">{Math.round(progress * 100)}%</span>
                </div>
              ) : (
                <>
                  <p className="text-sm">
                    <strong>{toImport}</strong> record{toImport === 1 ? '' : 's'} will be saved
                    {counts.error > 0 && <span className="text-white/70"> · {counts.error} need fixing and will be skipped</span>}
                    {neededPending.length > 0 && <span className="text-white/70"> · {neededPending.length} new name{neededPending.length === 1 ? '' : 's'}</span>}
                    {(() => {
                      const risky = (plan.overlaps || []).filter((o) => o.typeKey !== 'batches' && o.newOrChanged > 0 && !replaceSet.has(`${o.typeKey}|${o.month}`))
                      const n = risky.reduce((x, o) => x + o.newOrChanged, 0)
                      return n > 0 ? (
                        <span className="mt-1 block text-brand-orange">
                          {n} row{n === 1 ? '' : 's'} in {risky.map((o) => formatMonth(o.month)).join(', ')} don't match what was imported before. If they are edits, they will be counted twice{isAdmin ? ': tick Replace above.' : '. Ask an admin to replace the month.'}
                        </span>
                      ) : null
                    })()}
                  </p>
                  <button className="btn-orange" disabled={toImport === 0} onClick={() => doImport()}>Import {toImport} records</button>
                </>
              )}
            </div>
          </div>
        </motion.div>
      )}

      {/* ---------- Step 5: done ---------- */}
      {phase === 'done' && result && (
        <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="card mx-auto max-w-2xl p-8 text-center">
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }} className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-brand-green text-white">
            <CheckCircle2 size={32} />
          </motion.div>
          <h2 className="mt-4 text-2xl font-extrabold">{result.imported} records imported</h2>
          <p className="mt-1 text-sm text-brand-muted">
            From {file.name} · {formatMonth(month)}
            {result.skipped > 0 && ` · ${result.skipped} skipped`}
            {result.created.length > 0 && ` · ${result.created.length} new names added`}
            {result.replaced > 0 && ` · ${result.replaced} old imported records replaced`}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {Object.entries(result.summary).map(([k, n]) => (
              <span key={k} className="badge bg-brand-cream text-brand-ink">{k === 'batches_filled' ? 'Batches filled in' : k === 'batches_updated' ? 'Batches updated' : getType(workspace, k)?.label || k}: {n}</span>
            ))}
          </div>
          {wbCheck?.lines.some((l) => !l.ok) && (
            <div className="mt-5">
              <WorkbookCheck check={wbCheck} logged={logged} compact />
            </div>
          )}
          {result.failed.length > 0 && (
            <div className="mt-5 rounded-xl bg-red-50 p-4 text-left text-sm text-red-800">
              <p className="font-semibold">{result.failed.length} row(s) could not be saved:</p>
              {result.failed.slice(0, 10).map((f) => (
                <p key={`${f.sheet}-${f.row}`}>{f.sheet.trim()} row {f.row}: {f.reason}</p>
              ))}
            </div>
          )}
          <div className="mt-6 flex justify-center gap-2">
            <button className="btn-ghost" onClick={reset}>Import another file</button>
            <Link to={`/${workspace}/entry`} className="btn-green">See the records</Link>
          </div>
        </motion.div>
      )}

      {/* ---------- History ---------- */}
      {(phase === 'choose' || phase === 'done') && history.length > 0 && (
        <div className="mt-8">
          <p className="mb-3 flex items-center gap-2 text-sm font-bold uppercase tracking-[0.12em] text-brand-green"><History size={15} /> Recent imports</p>
          <div className="card overflow-hidden">
            {history.map((h) => (
              <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-line/60 px-5 py-3 text-sm last:border-0">
                <div>
                  <p className="font-semibold">{h.file_name}</p>
                  <p className="text-xs text-brand-muted">
                    {h.month ? formatMonth(h.month) : ''} · {new Date(h.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · {h.created_by_email}
                  </p>
                </div>
                <div className="flex gap-2 text-xs">
                  <span className="badge bg-brand-green/[0.12] text-brand-green">{h.rows_imported} imported</span>
                  {h.rows_skipped > 0 && <span className="badge bg-brand-ink/[0.08] text-brand-muted">{h.rows_skipped} skipped</span>}
                  {h.rows_failed > 0 && <span className="badge bg-red-100 text-red-700">{h.rows_failed} failed</span>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
