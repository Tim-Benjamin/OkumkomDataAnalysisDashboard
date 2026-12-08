// Compares the totals a workbook shows (its TOTAL rows and summary tabs) with what its own rows add up to.
// A difference means a formula skips rows, a row was typed into the summary instead of the log,
// or the app could not read some rows. Every difference is worth a line in the discrepancy register.
import { norm, toNumber } from './clean.js'

const num = (v) => {
  const x = toNumber(v)
  return x.value === '' ? null : Number(x.value)
}
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d

// Differences smaller than this are rounding, not discrepancies.
const TOLERANCE = { kg: 0.05, g: 0.5, GHS: 0.5 }

// Does the breakdown account for the whole difference? (diff = rows − workbook)
function explainedBy(l, diff) {
  const p = l.parts || {}
  const tol = TOLERANCE[l.unit] ?? 0.05
  const options = [
    ['ignored', -(p.ignored?.amount || 0)],
    ['needsFix', p.needsFix?.amount || 0],
    ['otherMonth', p.otherMonth?.amount || 0],
    ['needsFix+otherMonth', (p.needsFix?.amount || 0) + (p.otherMonth?.amount || 0)],
    ['all', (p.needsFix?.amount || 0) + (p.otherMonth?.amount || 0) - (p.ignored?.amount || 0)],
  ]
  const hit = options.find(([, v]) => v !== 0 && Math.abs(v - diff) <= tol)
  return hit ? hit[0] : null
}

function finish(lines) {
  return lines.map((l) => {
    const diff = l.rows - l.workbook
    const ok = Math.abs(diff) <= (TOLERANCE[l.unit] ?? 0.05)
    return { ...l, rows: round(l.rows, 3), workbook: round(l.workbook, 3), diff: round(diff, 3), ok, explained: ok ? null : explainedBy(l, diff) }
  })
}

// ---------------------------------------------------------------- BSF monthly production file
// The "Monthly Summary" tab vs the rows the app read from the log tabs.
const BSF_SUMMARY = [
  { re: /total eggs collected/, label: 'Eggs collected', unit: 'g', typeKey: 'eggs', field: 'weight_g', tab: 'Egg Collection' },
  { re: /total feed used/, label: 'Feed used', unit: 'kg', typeKey: 'feedings', field: 'feed_qty_kg', tab: 'Larvae Rearing' },
  { re: /total waste received/, label: 'Waste received', unit: 'kg', typeKey: 'waste', field: 'quantity_kg', tab: 'Waste Input' },
  { re: /total larvae harvested/, label: 'Larvae harvested', unit: 'kg', typeKey: 'harvests', field: 'larvae_kg', tab: 'Harvesting' },
  { re: /total frass collected/, label: 'Frass collected', unit: 'kg', typeKey: 'harvests', field: 'frass_kg', tab: 'Harvesting' },
  { re: /total frass packaged/, label: 'Frass packaged', unit: 'kg', typeKey: 'frass', field: 'packaged_kg', tab: 'Frass Processing' },
]

// Where a figure's rows came from, so a difference can be explained.
//   needsFix:   read and counted, but these rows can't be imported until fixed
//   otherMonth: read and counted, but dated outside the month chosen for the import
//   ignored:    NOT counted: rows with numbers the importer skipped (no date or name, below the TOTAL row)
const tag = (r) => `${String(r.sheet).trim()} row ${r.row}`

function explain(m, rows, ctx) {
  const val = (r) => Number(r.values[m.field]) || 0
  const part = (list) => ({ amount: list.reduce((a, r) => a + val(r), 0), rows: list.map(tag) })
  const mine = rows.filter((r) => r.typeKey === m.typeKey && val(r) !== 0)
  const needsFix = mine.filter((r) => (r.cleanStatus ?? (r.errors?.length ? 'error' : 'ok')) === 'error')
  const otherMonth = ctx.month ? mine.filter((r) => !needsFix.includes(r) && r.month && r.month !== ctx.month) : []
  const ignored = (ctx.ignored || []).filter((r) => r.typeKey === m.typeKey && val(r) !== 0)
  const out = {}
  if (needsFix.length) out.needsFix = part(needsFix)
  if (otherMonth.length) out.otherMonth = part(otherMonth)
  if (ignored.length) out.ignored = { ...part(ignored), reasons: [...new Set(ignored.map((r) => r.reason))] }
  return out
}

function checkBsf(sheets, items, ctx = {}) {
  const name = Object.keys(sheets).find((s) => /monthly\s*summary/i.test(s))
  if (!name) return { lines: [], note: 'No "Monthly Summary" tab in this file, so there was nothing to compare with.' }
  const rows = sheets[name]
  const lines = []
  for (const m of BSF_SUMMARY) {
    const row = rows.find((r) => m.re.test(norm(r?.[0])))
    if (!row) continue
    const wb = row.slice(1).map(num).find((v) => v != null)
    if (wb == null) continue
    const sum = items.filter((it) => it.typeKey === m.typeKey).reduce((a, it) => a + (Number(it.values[m.field]) || 0), 0)
    lines.push({ label: m.label, unit: m.unit, workbook: wb, rows: sum, where: `${name.trim()} vs ${m.tab}`, dataset: m.tab, parts: explain(m, items, ctx) })
  }
  return { lines: finish(lines), source: name.trim() }
}

// ---------------------------------------------------------------- FFAA inventory workbook
// Each DONATED / PURCHASED tab ends in a TOTAL row. Compare it with the sum of the rows above it.
function checkFfaa(sheets) {
  const lines = []
  for (const [name, rows] of Object.entries(sheets)) {
    if (!/donat|purchas|issued/i.test(name)) continue
    const h = rows.findIndex((r) => (r || []).some((c) => norm(c).includes('total weight')))
    if (h < 0) continue
    const header = rows[h].map(norm)
    const wCol = header.findIndex((c) => c.includes('total weight'))
    let pCol = header.findIndex((c) => c.includes('price') && !c.includes('unit') && (c.includes('estimat') || c.includes('purchas')))
    if (pCol < 0) pCol = header.findIndex((c) => (c.includes('price') || c.includes('value')) && !c.includes('unit'))
    const t = rows.findIndex((r, i) => i > h && (r || []).slice(0, Math.max(wCol, 1) + 1).some((c) => /^total/.test(norm(c))))
    if (t < 0) continue
    const body = rows.slice(h + 1, t)
    const sumCol = (c) => body.reduce((a, r) => a + (num(r?.[c]) || 0), 0)
    const kind = /donat/i.test(name) ? 'donated' : /purchas/i.test(name) ? 'purchased' : 'given out'
    const wbKg = num(rows[t][wCol])
    if (wbKg != null) lines.push({ label: `Total weight, ${kind}`, unit: 'kg', workbook: wbKg, rows: sumCol(wCol), where: `${name.trim()}, TOTAL row`, dataset: name.trim() })
    const wbVal = pCol >= 0 ? num(rows[t][pCol]) : null
    if (wbVal != null) lines.push({ label: `Total value, ${kind}`, unit: 'GHS', workbook: wbVal, rows: sumCol(pCol), where: `${name.trim()}, TOTAL row`, dataset: name.trim() })
  }
  return { lines: finish(lines), note: lines.length ? null : 'No TOTAL rows found in the ticked tabs.' }
}

// items: the rows read from the file (prepared rows from resolve.js, so their status is known).
// ctx: { month, ignored } — ignored rows come from the parser.
export function checkWorkbook(kindKey, sheets, items, ctx = {}) {
  if (kindKey === 'bsf_monthly') return checkBsf(sheets, items, ctx)
  if (kindKey === 'ffaa_inventory') return checkFfaa(sheets)
  return null
}

// One discrepancy-register entry per difference.
export function discrepancyRows({ workspace, fileName, lines, today, followUpDue }) {
  return lines
    .filter((l) => !l.ok)
    .map((l) => ({
      identified_on: today,
      workspace,
      dataset: `${fileName} › ${l.dataset}`,
      description: `${l.label}: the workbook shows ${l.workbook} ${l.unit}, but its rows add up to ${l.rows} ${l.unit} (difference ${l.diff > 0 ? '+' : ''}${l.diff} ${l.unit}). Found by the import check (${l.where}).`,
      likely_cause: workspace === 'ffaa' ? 'TOTAL formula does not cover every row, or a total was typed over' : 'Summary tab formula or a row the app could not read',
      responsible: 'Stock and Data Officer',
      follow_up_due: followUpDue,
      status: 'open',
      source: 'import',
      source_file: fileName,
    }))
}
