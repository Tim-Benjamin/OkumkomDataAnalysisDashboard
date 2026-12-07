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
    batch_id: { table: 'bsf_batches', label: 'batch_code', group: 'Batches', create: 'batch', extra: 'source_file', alias: 'batch' },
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
    const map = new Map(rows.map((r) => [refKey(field, r[rule.label]), { id: r.id, name: r[rule.label], placeholder: isPlaceholderBatch(r) }]))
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
    if (it.typeKey !== 'batches' && /^\d{4}-\d{2}-\d{2}$/.test(d || '')) (covered[it.typeKey] ||= new Set()).add(d.slice(0, 7))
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

    // cleanStatus ignores "already imported", so Replace mode can bring those rows back.
    const cleanStatus = errors.length ? 'error' : warnings.length ? 'warning' : 'ok'
    const status = exists ? 'exists' : dupe ? 'duplicate' : cleanStatus
    const month = (values[type.dateField] || '').slice(0, 7)

    return { id: idx, typeKey: it.typeKey, sheet: it.sheet, row: it.row, sourceFile: src, sourceRow, rowHash, month, values, display, warnings, errors, status, cleanStatus, dupe, fillBatchId, fixField: missingRef?.name || null }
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
export function effectiveStatus(r, replaceSet) {
  if (r.status === 'duplicate' && replaceSet?.has(`${r.typeKey}|${r.month}`)) return r.cleanStatus
  return r.status
}

export async function runImport({ workspace, kind, fileName, month, sheets, prepared, pending, onProgress, replaceMonths = [] }) {
  const replaceSet = new Set(replaceMonths.map((x) => `${x.typeKey}|${x.month}`))
  const toSave = prepared.filter((r) => ['ok', 'warning'].includes(effectiveStatus(r, replaceSet)))

  // Replace: remove the imported records of those months first. Typed-in records are never touched.
  let replaced = 0
  for (const { typeKey, month: m } of replaceMonths) {
    const type = getType(workspace, typeKey)
    const [a, b] = monthRangeOf(m)
    const { data, error } = await supabase.from(type.table).delete().eq('source', 'import').gte(type.dateField, a).lt(type.dateField, b).select('id')
    if (error) throw new Error(`Could not remove the old ${type.label.toLowerCase()} for ${m}: ${error.message}`)
    replaced += data?.length || 0
    invalidateTable(type.table)
  }

  const neededKeys = new Set(toSave.flatMap((r) => Object.values(r.values).filter((v) => typeof v === 'string' && v.startsWith('new:')).map((v) => v.slice(4))))
  const idFor = new Map() // pending key -> real id
  const created = []
  let step = 0
  const total = neededKeys.size + toSave.length
  const tick = (n = 1) => onProgress?.(Math.min(1, (step += n) / Math.max(1, total)))

  const rules = REF_RULES[workspace]

  // 1. Create new names (not batches yet). Products need their category id.
  const { data: cats } = workspace === 'ffaa' ? await supabase.from('ffaa_categories').select('id, name') : { data: [] }
  const catId = new Map((cats || []).map((c) => [nameKey(c.name), c.id]))
  for (const p of pending) {
    if (!neededKeys.has(p.key) || p.field === 'batch_id') continue
    const rule = rules[p.field]
    const payload = { ...p.payload }
    if ('_category' in payload) {
      payload.category_id = catId.get(nameKey(payload._category)) || null
      delete payload._category
    }
    const { data, error } = await supabase.from(rule.table).insert(payload).select('id').single()
    if (error) throw new Error(`Could not create ${p.group.toLowerCase().slice(0, -1)} "${p.name}": ${error.message}`)
    idFor.set(p.key, data.id)
    created.push({ group: p.group, name: p.name })
    invalidateTable(rule.table)
    tick()
  }

  const resolveValues = (values) => {
    const out = { ...values }
    for (const [k, v] of Object.entries(out)) if (typeof v === 'string' && v.startsWith('new:')) out[k] = idFor.get(v.slice(4)) ?? null
    return out
  }

  const insertRows = async (table, rows) => {
    let saved = 0
    const failed = []
    for (let i = 0; i < rows.length; i += 100) {
      const chunk = rows.slice(i, i + 100)
      const { data, error } = await supabase.from(table).insert(chunk.map((r) => r.payload)).select('id')
      if (!error) {
        chunk.forEach((r, j) => (r.newId = data[j]?.id))
        saved += chunk.length
        tick(chunk.length)
        continue
      }
      // A bad row fails the whole chunk; retry one by one to find it.
      for (const r of chunk) {
        const res = await supabase.from(table).insert(r.payload).select('id').single()
        if (res.error) failed.push({ ...r.row, reason: res.error.message })
        else {
          r.newId = res.data.id
          saved++
        }
        tick()
      }
    }
    return { saved, failed }
  }

  const build = (r) => {
    const type = getType(workspace, r.typeKey)
    return { row: r, payload: { ...toPayload(type, resolveValues(r.values)), source: 'import', source_file: r.sourceFile, source_row: r.sourceRow, row_hash: r.rowHash } }
  }

  const summary = {}
  const failedAll = []

  // 2. Batches first: rows from the Incubation tab, then batches only mentioned elsewhere.
  if (workspace === 'bsf') {
    const allBatchRows = toSave.filter((r) => r.typeKey === 'batches').map(build)
    const batchRows = allBatchRows.filter((b) => !b.row.fillBatchId)
    const res = await insertRows('bsf_batches', batchRows)
    summary.batches = res.saved
    failedAll.push(...res.failed)
    for (const b of batchRows) if (b.newId) idFor.set(`batch_id|${batchKey(b.payload.batch_code)}`, b.newId)

    // Placeholders made by an earlier import: fill in the details from this file's Incubation tab.
    let filled = 0
    for (const b of allBatchRows.filter((x) => x.row.fillBatchId)) {
      const { batch_code: _code, ...details } = b.payload
      const { error } = await supabase.from('bsf_batches').update(details).eq('id', b.row.fillBatchId)
      if (error) failedAll.push({ ...b.row, reason: error.message })
      else filled++
      tick()
    }
    if (filled) summary.batches_filled = filled

    for (const p of pending.filter((x) => x.field === 'batch_id' && neededKeys.has(x.key) && !idFor.has(x.key))) {
      if (!p.payload) continue // defined in the file but its row was skipped
      const { data, error } = await supabase
        .from('bsf_batches')
        .insert({ ...p.payload, source: 'import', source_file: sourceFile(fileName, PLACEHOLDER_SHEET) })
        .select('id')
        .single()
      if (error) throw new Error(`Could not create batch ${p.name}: ${error.message}`)
      idFor.set(p.key, data.id)
      created.push({ group: 'Batches', name: p.name })
      tick()
    }
    invalidateTable('bsf_batches')
  }

  // 3. Everything else, grouped by table
  const groups = {}
  for (const r of toSave) if (r.typeKey !== 'batches') (groups[r.typeKey] ||= []).push(r)
  for (const [typeKey, rows] of Object.entries(groups)) {
    const type = getType(workspace, typeKey)
    const res = await insertRows(type.table, rows.map(build))
    summary[typeKey] = res.saved
    failedAll.push(...res.failed)
    invalidateTable(type.table)
  }

  const imported = Object.values(summary).reduce((a, b) => a + b, 0)
  await supabase.from('import_runs').insert({
    workspace,
    kind,
    file_name: fileName,
    month,
    sheets,
    rows_found: prepared.length,
    rows_imported: imported,
    rows_skipped: prepared.length - toSave.length,
    rows_failed: failedAll.length,
    names_created: created,
    summary: { ...summary, ...(replaced ? { replaced_records: replaced, replaced_months: replaceMonths } : {}) },
  })
  invalidateTable('import_runs')
  onProgress?.(1)
  return { imported, skipped: prepared.length - toSave.length, failed: failedAll, created, summary, replaced }
}
