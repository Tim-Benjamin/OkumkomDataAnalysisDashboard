// Turns parsed spreadsheet rows into records the database accepts:
//  * matches names (suppliers, products, batches, programmes …) to existing list entries,
//  * plans which new names must be created,
//  * validates every row with the same rules as the data-entry form,
//  * marks rows that were already imported from the same file,
//  * and finally saves everything.
import { supabase } from '../supabase'
import { getType } from '../recordTypes'
import { validate, toPayload } from '../../components/records/RecordForm'
import { invalidateTable } from '../refCache'

export const nameKey = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()

// Batch codes are compared without dashes, spaces or dots, so LC20260911-519, LC-20260911-519
// and lc-20260911519 are the same batch.
export const batchKey = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const refKey = (field, name) => (field === 'batch_id' ? batchKey(name) : nameKey(name))

// How each reference field is matched, and whether a missing name may be created.
const REF_RULES = {
  bsf: {
    batch_id: { table: 'bsf_batches', label: 'batch_code', group: 'Batches', create: 'batch', extra: 'source_file, source', alias: 'batch' },
    supplier_id: { table: 'ref_partners', label: 'name', filter: { workspace: 'bsf', kind: ['supplier'] }, group: 'Waste suppliers', create: { workspace: 'bsf', kind: 'supplier' }, alias: 'partner' },
    customer_id: { table: 'ref_partners', label: 'name', filter: { workspace: 'bsf', kind: ['customer'] }, group: 'Customers', create: { workspace: 'bsf', kind: 'customer' }, alias: 'partner' },
  },
  ffaa: {
    partner_id: { table: 'ref_partners', label: 'name', filter: { workspace: 'ffaa', kind: ['donor', 'supplier', 'agency', 'school'] }, group: 'Donors and suppliers', create: 'partner', alias: 'partner' },
    sector_id: { table: 'ffaa_sectors', label: 'name', group: 'Sectors', create: false },
    category_id: { table: 'ffaa_categories', label: 'name', group: 'Categories', create: false },
    product_id: { table: 'ffaa_products', label: 'name', group: 'Products', create: 'product', alias: 'product' },
    programme_id: { table: 'ffaa_programmes', label: 'name', group: 'Programmes', create: { active: true } },
  },
}

async function loadAliases() {
  const { data, error } = await supabase.from('name_aliases').select('list, target_id, alias').limit(10000)
  return error ? [] : data || [] // before migration 007 the table doesn't exist yet
}

async function loadAll(rule) {
  let q = supabase.from(rule.table).select(`id, ${rule.label}${rule.extra ? `, ${rule.extra}` : ''}`).limit(10000)
  for (const [k, v] of Object.entries(rule.filter || {})) q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v)
  const { data, error } = await q
  if (error) throw error
  return data
}

// Batch codes often contain their start date: LC-20261007-106 -> 2026-10-07
function dateFromBatchCode(code) {
  const m = String(code).match(/(20\d{2})(\d{2})(\d{2})/)
  if (!m) return null
  const [y, mo, d] = [+m[1], +m[2], +m[3]]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCMonth() === mo - 1 ? `${m[1]}-${m[2]}-${m[3]}` : null
}

export const sourceFile = (fileName, sheet) => `${fileName} › ${String(sheet).trim()}`

// A batch an earlier import created only because another tab mentioned it (harvest, feeding …).
// It holds just the ID and a guessed start date, so a later Incubation row for it fills it in.
const PLACEHOLDER_SHEET = 'referenced batch'
const isPlaceholderBatch = (r) => typeof r.source_file === 'string' && r.source_file.endsWith(` › ${PLACEHOLDER_SHEET}`)

// A short, stable fingerprint of a spreadsheet row: tab name + every value in the row.
// The file name is NOT part of it, so the same row is recognised when the same workbook
// is uploaded again next month under a new name. Identical rows in one tab are numbered
// (#1, #2 …) so genuine repeats are kept.
function hash(str) {
  let h1 = 0xdeadbeef ^ 0
  let h2 = 0x41c6ce57 ^ 0
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

function rowContent(it) {
  const norm = (v) => (typeof v === 'string' ? nameKey(v) : v === '' || v == null ? '' : String(v))
  const vals = Object.keys(it.values).sort().map((k) => `${k}=${norm(it.values[k])}`)
  const refs = Object.keys(it.refNames || {}).sort().map((k) => `${k}=${nameKey(it.refNames[k])}`)
  return `${it.typeKey}|${String(it.sheet).trim().toUpperCase()}|${vals.join(';')}|${refs.join(';')}`
}

export function fingerprints(items) {
  const seen = new Map()
  return items.map((it) => {
    const c = rowContent(it)
    const n = (seen.get(c) || 0) + 1
    seen.set(c, n)
    return `${hash(c)}#${n}`
  })
}

const monthRangeOf = (m) => {
  const [y, mo] = m.split('-').map(Number)
  return [`${m}-01`, mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`]
}

// ---------------------------------------------------------------------------
export async function prepareImport({ workspace, fileName, items }) {
  const rules = REF_RULES[workspace]
  const lists = {} // field -> Map(key -> {id,name})
  const aliases = await loadAliases()
  for (const [field, rule] of Object.entries(rules)) {
    const rows = await loadAll(rule)
    const map = new Map(rows.map((r) => [refKey(field, r[rule.label]), { id: r.id, name: r[rule.label], placeholder: isPlaceholderBatch(r), source: r.source }]))
    // Other spellings saved on the Names page (or by merging) point at the saved name.
    const byId = new Map(rows.map((r) => [r.id, map.get(refKey(field, r[rule.label]))]))
    for (const a of aliases) {
      const target = a.list === rule.alias && byId.get(a.target_id)
      const k = refKey(field, a.alias)
      if (target && !map.has(k)) map.set(k, target)
    }
    lists[field] = map
  }

  // Batches defined in this same file (Incubation tab) count as known.
  const fileBatches = new Map()
  for (const it of items) if (it.typeKey === 'batches' && it.values.batch_code) fileBatches.set(batchKey(it.values.batch_code), it)

  const pending = new Map() // key -> { key, field, group, name, payload, usedBy }
  const addPending = (field, name, payload) => {
    const key = `${field}|${refKey(field, name)}`
    if (!pending.has(key)) pending.set(key, { key, field, group: rules[field].group, name, payload, usedBy: 0 })
    pending.get(key).usedBy++
    return `new:${key}`
  }

  // Already-imported rows: matched by fingerprint, whatever the file is called.
  const prints = fingerprints(items)
  const dupes = new Set()
  const byTable = {}
  items.forEach((it, i) => (byTable[getType(workspace, it.typeKey).table] ||= []).push(prints[i]))
  for (const [table, list] of Object.entries(byTable)) {
    for (let i = 0; i < list.length; i += 150) {
      const { data, error } = await supabase.from(table).select('row_hash').in('row_hash', list.slice(i, i + 150))
      if (error) throw new Error(error.message.includes('row_hash') ? 'The database needs updating: run supabase/migrations/005_row_fingerprints.sql (SETUP.md, step 12).' : error.message)
      for (const r of data || []) dupes.add(`${table}|${r.row_hash}`)
    }
  }

  // Months this file covers, per record type, and how many imported records those months already have.
  const covered = {}
  for (const it of items) {
    const type = getType(workspace, it.typeKey)
    const d = it.values[type.dateField]
    if (/^\d{4}-\d{2}-\d{2}$/.test(d || '')) (covered[it.typeKey] ||= new Set()).add(d.slice(0, 7))
  }
  const overlaps = []
  for (const [typeKey, months] of Object.entries(covered)) {
    const type = getType(workspace, typeKey)
    for (const m of months) {
      const [a, b] = monthRangeOf(m)
      const { count } = await supabase.from(type.table).select('id', { count: 'exact', head: true }).eq('source', 'import').gte(type.dateField, a).lt(type.dateField, b)
      if (count) overlaps.push({ typeKey, label: type.label, month: m, existing: count })
    }
  }

  const prepared = items.map((it, idx) => {
    const type = getType(workspace, it.typeKey)
    const values = { ...it.values }
    const warnings = [...it.warnings]
    const errors = [...it.errors]
    const display = {}

    for (const [field, name] of Object.entries(it.refNames || {})) {
      const rule = rules[field]
      if (!rule) continue
      display[field] = name
      const hit = lists[field].get(refKey(field, name))
      if (hit) {
        values[field] = hit.id
        if (nameKey(hit.name) !== nameKey(name)) warnings.push(`"${name}" matched to the saved name "${hit.name}"`)
        continue
      }
      if (field === 'batch_id' && fileBatches.has(batchKey(name))) {
        values[field] = addPending(field, name, null) // inserted as a record from the Incubation tab
        continue
      }
      if (rule.create === false) {
        warnings.push(`${rule.group.slice(0, -1)} "${name}" is not in the standard list; left empty and kept in remarks`)
        values.remarks = [values.remarks, `${field.replace('_id', '')} in file: "${name}"`].filter(Boolean).join(' · ')
        continue
      }
      let payload
      if (rule.create === 'batch') {
        const start = dateFromBatchCode(name) || values[type.dateField]
        payload = { batch_code: name, start_date: start, remarks: 'Created by import: referenced in the file but not in its Incubation tab' }
        warnings.push(`Batch ${name} is not in the app or this file's Incubation tab; it will be created${start ? ` with start date ${start}` : ''}`)
      } else if (rule.create === 'partner') {
        payload = { workspace: 'ffaa', kind: it.refExtra?.partner_kind || 'donor', name }
      } else if (rule.create === 'product') {
        payload = { name, default_unit: values.unit || null, default_kg_per_unit: values.kg_per_unit ? Number(values.kg_per_unit) : null, _category: it.refNames.category_id }
      } else {
        payload = { ...rule.create, name }
      }
      values[field] = addPending(field, name, payload)
    }

    // Same checks as the data-entry form
    const v = validate(type, values)
    for (const [field, msg] of Object.entries(v)) {
      const f = type.fields.find((x) => x.name === field)
      errors.push(`${f?.label || field}: ${msg}`)
    }
    const missingRef = type.fields.find((f) => f.type === 'ref' && f.required && !values[f.name])

    const src = sourceFile(fileName, it.sheet)
    const sourceRow = it.col ? it.row * 1000 + it.col : it.row // beneficiary rows: one record per cell
    const rowHash = prints[idx]
    const dupe = dupes.has(`${type.table}|${rowHash}`)
    const savedBatch = it.typeKey === 'batches' ? lists.batch_id.get(batchKey(values.batch_code)) : null
    // A placeholder batch (made by an earlier import) is filled in with this row's details, not skipped.
    const fillBatchId = savedBatch?.placeholder && !dupe ? savedBatch.id : null
    if (fillBatchId) warnings.push(`Batch ${savedBatch.name} was created earlier from another month's file with only its ID; this row fills in its details`)
    else if (savedBatch && nameKey(savedBatch.name) !== nameKey(values.batch_code)) warnings.push(`Same batch as the saved "${savedBatch.name}" (written differently)`)
    const exists = !!savedBatch && !fillBatchId
    // An imported batch that is already saved can be updated from this row when its month is replaced.
    // Batches typed into the app are never changed by an import.
    const updateBatchId = exists && savedBatch.source === 'import' ? savedBatch.id : null

    // cleanStatus ignores "already imported", so Replace mode can bring those rows back.
    const cleanStatus = errors.length ? 'error' : warnings.length ? 'warning' : 'ok'
    const status = exists ? 'exists' : dupe ? 'duplicate' : cleanStatus
    const month = (values[type.dateField] || '').slice(0, 7)

    return { id: idx, typeKey: it.typeKey, sheet: it.sheet, row: it.row, sourceFile: src, sourceRow, rowHash, month, values, display, warnings, errors, status, cleanStatus, dupe, fillBatchId, updateBatchId, fixField: missingRef?.name || null }
  })

  // For each month that already has imported records: how many rows in this file are new or changed?
  for (const o of overlaps) {
    const rows = prepared.filter((r) => r.typeKey === o.typeKey && r.month === o.month)
    o.inFile = rows.length
    o.matching = rows.filter((r) => r.dupe).length
    o.newOrChanged = rows.filter((r) => !r.dupe && r.cleanStatus !== 'error').length
  }

  return { prepared, pending: [...pending.values()], lists, overlaps }
}

// Re-check one row after the user picked a value to fix it (e.g. the batch for a harvest).
export function applyFix(workspace, row, field, value) {
  const type = getType(workspace, row.typeKey)
  const values = { ...row.values, [field]: value }
  const v = validate(type, values)
  const errors = row.errors.filter((e) => !e.startsWith(type.fields.find((f) => f.name === field).label))
  for (const [f, msg] of Object.entries(v)) {
    const label = type.fields.find((x) => x.name === f)?.label || f
    if (!errors.some((e) => e.startsWith(label))) errors.push(`${label}: ${msg}`)
  }
  const cleanStatus = errors.length ? 'error' : row.warnings.length ? 'warning' : 'ok'
  return { ...row, values, errors, cleanStatus, status: row.dupe ? 'duplicate' : cleanStatus, fixed: true }
}

// ---------------------------------------------------------------------------
// replaceMonths: [{ typeKey, month }] whose previously IMPORTED records are deleted first (admins only).
// With Replace ticked for a month, rows already imported come back in, and saved imported
// batches are updated from the file instead of being skipped.
export function effectiveStatus(r, replaceSet) {
  if (!replaceSet?.has(`${r.typeKey}|${r.month}`)) return r.status
  if (r.status === 'duplicate') return r.cleanStatus
  if (r.status === 'exists' && r.updateBatchId) return r.cleanStatus
  return r.status
}

// Thrown when some rows could not be saved. Nothing was saved; `failed` lists the rows and why.
export class ImportBlocked extends Error {
  constructor(failed) {
    super(`${failed.length} row${failed.length === 1 ? '' : 's'} could not be saved, so nothing was saved`)
    this.failed = failed
  }
}

// The whole import is sent to the database function run_import() (migration 009) and saved
// in ONE transaction: Replace deletions, new names, batches, records and the import log.
// If any row fails, nothing is saved. `exclude` = prepared row ids to leave out.
export async function runImport({ workspace, kind, fileName, month, sheets, prepared, pending, onProgress, replaceMonths = [], exclude = [] }) {
  const replaceSet = new Set(replaceMonths.map((x) => `${x.typeKey}|${x.month}`))
  const left = new Set(exclude)
  const toSave = prepared.filter((r) => !left.has(r.id) && ['ok', 'warning'].includes(effectiveStatus(r, replaceSet)))
  const neededKeys = new Set(toSave.flatMap((r) => Object.values(r.values).filter((v) => typeof v === 'string' && v.startsWith('new:')).map((v) => v.slice(4))))
  const rules = REF_RULES[workspace]
  onProgress?.(0.15)

  // New names (not batches). Products need their category id.
  const { data: cats } = workspace === 'ffaa' ? await supabase.from('ffaa_categories').select('id, name') : { data: [] }
  const catId = new Map((cats || []).map((c) => [nameKey(c.name), c.id]))
  const names = pending
    .filter((p) => neededKeys.has(p.key) && p.field !== 'batch_id' && p.payload)
    .map((p) => {
      const payload = { ...p.payload }
      if ('_category' in payload) {
        payload.category_id = catId.get(nameKey(payload._category)) || null
        delete payload._category
      }
      return { key: p.key, table: rules[p.field].table, group: p.group, name: p.name, payload }
    })

  // Payloads keep "new:<key>" for names made in this import; the database swaps in the real ids.
  const payloadOf = (r) => ({ ...toPayload(getType(workspace, r.typeKey), r.values), source: 'import', source_file: r.sourceFile, source_row: r.sourceRow, row_hash: r.rowHash })

  const batches = toSave
    .filter((r) => r.typeKey === 'batches')
    .map((r) => {
      const payload = payloadOf(r)
      if (r.fillBatchId) return { ref: r.id, mode: 'fill', id: r.fillBatchId, payload }
      if (r.updateBatchId) return { ref: r.id, mode: 'update', id: r.updateBatchId, payload }
      return { ref: r.id, mode: 'insert', key: `batch_id|${batchKey(payload.batch_code)}`, payload }
    })

  const placeholders = pending
    .filter((p) => p.field === 'batch_id' && neededKeys.has(p.key) && p.payload) // no payload: defined in the file's Incubation tab
    .map((p) => ({ key: p.key, name: p.name, payload: { ...p.payload, source: 'import', source_file: sourceFile(fileName, PLACEHOLDER_SHEET) } }))

  const records = toSave.filter((r) => r.typeKey !== 'batches').map((r) => ({ ref: r.id, type: r.typeKey, payload: payloadOf(r) }))

  onProgress?.(0.35)
  const { data, error } = await supabase.rpc('run_import', {
    p_plan: {
      workspace,
      kind,
      file_name: fileName,
      month,
      sheets,
      rows_found: prepared.length,
      rows_skipped: prepared.length - toSave.length,
      replace: replaceMonths.map((x) => ({ type: x.typeKey, month: x.month })),
      names,
      batches,
      placeholders,
      records,
    },
  })
  if (error) {
    if (/run_import/.test(error.message) && /function|schema cache/i.test(error.message)) {
      throw new Error('the database needs updating: run supabase/migrations/009_atomic_import.sql (SETUP.md, step 16)')
    }
    throw new Error(error.message)
  }
  if (!data.ok) {
    const byId = new Map(prepared.map((r) => [r.id, r]))
    throw new ImportBlocked(data.failed.map((f) => ({ ...byId.get(f.ref), reason: f.reason })))
  }

  for (const t of new Set([...toSave.map((r) => getType(workspace, r.typeKey).table), ...names.map((n) => n.table), 'bsf_batches', 'import_runs'])) invalidateTable(t)
  onProgress?.(1)
  return { imported: data.imported, skipped: prepared.length - toSave.length, failed: [], created: data.created, summary: data.summary, replaced: data.replaced }
}
