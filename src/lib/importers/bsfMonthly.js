// Importer for the "Offinso BSF Production Tracking" monthly workbook.
// Reads the 7 log tabs; the Daily and Monthly Summary tabs are skipped because
// the app calculates those totals itself.
import { findCol, findHeaderRow, isBlank, monthOf, norm, text, toBool, toDate, toNumber, toTime } from './clean.js'

// field kinds: date, num, int, time, text, bool, ref
const SHEETS = [
  {
    match: 'egg collection',
    type: 'eggs',
    must: ['date', 'cage id'],
    dateField: 'collected_on',
    cols: [
      ['collected_on', 'date', ['date']],
      ['cage_id', 'text', ['cage id', 'cage']],
      ['time_collected', 'time', ['time collected', 'time']],
      ['clutches', 'int', ['no of clutches', 'clutches']],
      ['weight_g', 'num', ['weight g', 'weight'], 'g'],
      ['condition', 'text', ['condition']],
      ['transferred_to', 'text', ['transferred to']],
      ['remarks', 'text', ['remarks', 'notes']],
    ],
  },
  {
    match: 'incubation',
    type: 'batches',
    must: ['batch id', 'start date'],
    dateField: 'start_date',
    cols: [
      ['batch_code', 'text', ['batch id', 'batch']],
      ['start_date', 'date', ['start date']],
      ['egg_source', 'text', ['egg source']],
      ['initial_weight_g', 'num', ['initial weight'], 'g'],
      ['temp_c', 'num', ['temp']],
      ['humidity_pct', 'num', ['humidity']],
      ['hatch_date', 'date', ['hatch date']],
      ['hatch_rate_pct', 'num', ['hatch rate']],
      ['remarks', 'text', ['remarks', 'notes']],
    ],
  },
  {
    match: 'larvae rearing',
    type: 'feedings',
    must: ['date', 'feed'],
    dateField: 'fed_on',
    cols: [
      ['fed_on', 'date', ['date']],
      ['tray_id', 'text', ['tray id', 'tray']],
      ['batch_id', 'ref', ['batch id', 'batch']],
      ['day_of_rearing', 'int', ['day of rearing']],
      ['feed_type', 'text', ['feed type']],
      ['feed_qty_kg', 'num', ['feed qty', 'feed quantity'], 'kg'],
      ['temp_c', 'num', ['temp']],
      ['humidity_pct', 'num', ['humidity']],
      ['larvae_condition', 'text', ['larvae condition', 'condition']],
      ['est_weight_kg', 'num', ['est weight'], 'kg'],
      ['remarks', 'text', ['remarks', 'notes']],
    ],
  },
  {
    match: 'harvesting',
    type: 'harvests',
    must: ['date', 'larvae'],
    dateField: 'harvested_on',
    cols: [
      ['harvested_on', 'date', ['date']],
      ['batch_id', 'ref', ['batch id', 'batch']],
      ['rearing_days', 'int', ['rearing days']],
      ['larvae_kg', 'num', ['larvae kg', 'larvae'], 'kg'],
      ['frass_kg', 'num', ['frass kg', 'frass'], 'kg'],
      ['residue_kg', 'num', ['residue'], 'kg'],
      ['larvae_quality', 'text', ['larvae quality']],
      ['frass_quality', 'text', ['frass quality']],
      ['storage_location', 'text', ['storage']],
      ['remarks', 'text', ['remarks', 'notes']],
    ],
  },
  {
    match: 'frass processing',
    type: 'frass',
    must: ['date', 'raw frass'],
    dateField: 'processed_on',
    cols: [
      ['processed_on', 'date', ['date']],
      ['batch_id', 'ref', ['batch id', 'batch']],
      ['raw_frass_kg', 'num', ['raw frass'], 'kg'],
      ['dried_frass_kg', 'num', ['dried frass'], 'kg'],
      ['moisture_pct', 'num', ['moisture']],
      ['packaged_kg', 'num', ['packaged'], 'kg'],
      ['bags', 'int', ['no of bags', 'bags']],
      ['storage_location', 'text', ['storage']],
      ['remarks', 'text', ['remarks', 'notes']],
    ],
  },
  {
    match: 'waste input',
    type: 'waste',
    must: ['date', 'quantity'],
    dateField: 'received_on',
    cols: [
      ['received_on', 'date', ['date']],
      ['supplier_id', 'ref', ['supplier']],
      ['waste_type', 'text', ['waste type']],
      ['quantity_kg', 'num', ['quantity'], 'kg'],
      ['quality', 'text', ['quality']],
      ['contaminants', 'text', ['contaminants']],
      ['accepted', 'bool', ['accepted']],
      ['payment_ghs', 'num', ['payment']],
      ['remarks', 'text', ['remarks', 'notes']],
    ],
  },
  {
    match: 'environment',
    type: 'env',
    must: ['date', 'area'],
    dateField: 'read_on',
    cols: [
      ['read_on', 'date', ['date']],
      ['read_at', 'time', ['time']],
      ['area', 'text', ['area']],
      ['temp_c', 'num', ['temp']],
      ['humidity_pct', 'num', ['humidity']],
      ['ventilation', 'text', ['ventilation']],
      ['pest_observed', 'text', ['pest']],
      ['action_taken', 'text', ['action']],
      ['recorded_by', 'text', ['recorded by']],
    ],
  },
]

// Batch IDs: trim, capitals, single spaces removed. "lc 20261007-106" -> "LC20261007-106"
export const cleanBatch = (v) => text(v).toUpperCase().replace(/\s+/g, '')

export function parseBsfMonthly(sheets, { month }) {
  const items = []
  const used = []
  const skipped = []

  for (const [name, rows] of Object.entries(sheets)) {
    const spec = SHEETS.find((s) => norm(name).includes(s.match))
    if (!spec) {
      skipped.push({ sheet: name, reason: /summary/i.test(name) ? 'Totals are calculated by the app' : 'Not a log this importer knows' })
      continue
    }
    const h = findHeaderRow(rows, spec.must)
    if (h < 0) {
      skipped.push({ sheet: name, reason: 'Could not find the header row' })
      continue
    }
    used.push(name)
    const header = rows[h]
    const taken = new Set()
    const colIdx = {}
    for (const [field, , tests] of spec.cols) {
      const i = findCol(header, tests, taken)
      if (i >= 0) {
        taken.add(i)
        colIdx[field] = i
      }
    }

    let lastDate = ''
    let lastRow = -10
    for (let r = h + 1; r < rows.length; r++) {
      const row = rows[r] || []
      const cells = spec.cols.map(([f]) => (colIdx[f] !== undefined ? row[colIdx[f]] : null))
      if (cells.every(isBlank)) continue
      if (norm(row[0]).startsWith('total')) break

      // A row that has only a date and nothing else is an empty template row.
      const nonDate = spec.cols.filter(([f, kind]) => kind !== 'date' && f !== 'remarks' && !isBlank(row[colIdx[f]]))
      if (nonDate.length === 0) continue

      // A row with numbers only (no date, no names, no IDs) is a SUM/total row, not a record.
      const hasIdentity = spec.cols.some(([f, kind]) => (kind === 'date' || kind === 'text' || kind === 'ref') && f !== 'remarks' && !isBlank(row[colIdx[f]]))
      if (!hasIdentity) continue

      const item = { typeKey: spec.type, sheet: name, row: r + 1, values: {}, refNames: {}, warnings: [], errors: [], notes: [] }
      for (const [field, kind, , unit] of spec.cols) {
        const raw = colIdx[field] !== undefined ? row[colIdx[field]] : null
        let res
        if (kind === 'date') {
          res = toDate(raw, month, { unswap: field === spec.dateField })
          if (field === spec.dateField) {
            // Their sheets write the date once for several rows; copy it down, but only to the very next rows.
            if (!res.value && !res.error && lastDate && lastRow === r - 1) res = { value: lastDate, warn: 'Date was blank; copied from the row above' }
            if (res.value) lastDate = res.value
          } else if (res.error) {
            // Optional dates (e.g. hatch date "6") are kept as a note, not lost.
            item.notes.push(`${field.replace(/_/g, ' ')} in file: "${text(raw)}"`)
            res = { value: '', warn: `${res.error}; left empty and kept in remarks` }
          }
        } else if (kind === 'num' || kind === 'int') {
          res = toNumber(raw)
          if (res.value !== '' && unit === 'g' && res.unit === 'kg') res = { value: String(parseFloat(res.value) * 1000), warn: `"${text(raw)}" converted to grams` }
          else if (res.value !== '' && unit === 'kg' && res.unit === 'g') res = { value: String(parseFloat(res.value) / 1000), warn: `"${text(raw)}" converted to kg` }
          if (kind === 'int' && res.value !== '' && !Number.isInteger(Number(res.value))) res = { ...res, value: String(Math.round(Number(res.value))), warn: `Rounded ${res.value} to a whole number` }
        } else if (kind === 'time') res = toTime(raw)
        else if (kind === 'bool') res = toBool(raw)
        else if (kind === 'ref') {
          const name = field === 'batch_id' ? cleanBatch(raw) : text(raw)
          if (name) item.refNames[field] = name
          continue
        } else {
          res = { value: field === 'batch_code' ? cleanBatch(raw) : text(raw) }
        }
        item.values[field] = res.value
        if (res.warn) item.warnings.push(`${labelOf(field)}: ${res.warn}`)
        if (res.error) item.errors.push(`${labelOf(field)}: ${res.error}`)
      }
      if (item.notes.length) item.values.remarks = [item.values.remarks, ...item.notes].filter(Boolean).join(' · ')
      const d = item.values[spec.dateField]
      if (month && d && monthOf(d) !== month) item.warnings.push(`Date ${d} is outside the month you chose`)
      items.push(item)
      lastRow = r
    }
  }
  return { items, used, skipped }
}

const labelOf = (f) => f.replace(/_(on|g|kg|pct|c|id)$/, '').replace(/_/g, ' ')
