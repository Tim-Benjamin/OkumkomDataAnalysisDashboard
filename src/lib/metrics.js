// Every number on the overview and reports pages is calculated here, from the saved records.
// Pure functions: given rows, return totals. No database calls, so they can be tested on their own.
//
// Definitions (also shown on the Reports page under "How these numbers are calculated"):
//   Feed conversion ratio (FCR) = feed used (kg) ÷ larvae harvested (kg)          lower is better
//   Larvae yield              = larvae harvested ÷ feed used × 100
//   Frass yield               = frass collected ÷ feed used × 100
//   Waste used as feed        = feed used ÷ waste received (accepted) × 100
//   Hatch rate                = average of MEASURED hatch rates, weighted by egg weight
//   Revenue                   = confirmed sales only (quotations and cancelled are excluded)
//   Meals equivalent          = food kg × 1000 ÷ grams per meal (125 g by default)
//   Stock on hand             = kg received − kg going out, per product, up to the end of the period
import { bucketKey } from './periods.js'

export const n = (v) => {
  const x = typeof v === 'number' ? v : parseFloat(v)
  return Number.isFinite(x) ? x : 0
}
const sum = (rows, f) => rows.reduce((a, r) => a + n(typeof f === 'function' ? f(r) : r[f]), 0)
const ratio = (a, b, scale = 1) => (b > 0 ? (a / b) * scale : null)
const refName = (row, field) => row[`${field}__ref`]?.name ?? row[`${field}__ref`]?.batch_code ?? null

export const GRAMS_PER_MEAL = 125

// ---------------------------------------------------------------- BSF
export function bsfTotals(d) {
  const accepted = (d.waste || []).filter((r) => r.accepted !== false)
  const wasteKg = sum(d.waste || [], 'quantity_kg')
  const wasteAcceptedKg = sum(accepted, 'quantity_kg')
  const feedKg = sum(d.feedings || [], 'feed_qty_kg')
  const larvaeKg = sum(d.harvests || [], 'larvae_kg')
  const frassKg = sum(d.harvests || [], 'frass_kg')
  const residueKg = sum(d.harvests || [], 'residue_kg')
  const confirmed = (d.sales || []).filter((r) => r.status === 'confirmed')

  const weighted = (rows) => {
    const w = sum(rows, 'initial_weight_g')
    if (rows.length === 0) return { rate: null, batches: 0 }
    if (w > 0) return { rate: sum(rows, (r) => n(r.hatch_rate_pct) * n(r.initial_weight_g)) / w, batches: rows.length }
    return { rate: sum(rows, 'hatch_rate_pct') / rows.length, batches: rows.length }
  }
  const withRate = (d.batches || []).filter((r) => r.hatch_rate_pct != null && r.hatch_rate_pct !== '')

  const temps = (d.env || []).filter((r) => r.temp_c != null && r.temp_c !== '')
  const hums = (d.env || []).filter((r) => r.humidity_pct != null && r.humidity_pct !== '')

  const alloc = {}
  for (const r of d.allocations || []) alloc[r.destination] = (alloc[r.destination] || 0) + n(r.quantity_kg)

  return {
    wasteKg,
    wasteAcceptedKg,
    wasteRejectedKg: wasteKg - wasteAcceptedKg,
    wasteDeliveries: (d.waste || []).length,
    feedKg,
    larvaeKg,
    frassKg,
    residueKg,
    harvests: (d.harvests || []).length,
    eggsG: sum(d.eggs || [], 'weight_g'),
    clutches: sum(d.eggs || [], 'clutches'),
    batchesStarted: (d.batches || []).length,
    rawFrassKg: sum(d.frass || [], 'raw_frass_kg'),
    driedFrassKg: sum(d.frass || [], 'dried_frass_kg'),
    packagedKg: sum(d.frass || [], 'packaged_kg'),
    bags: sum(d.frass || [], 'bags'),
    salesKg: sum(confirmed, 'quantity_kg'),
    revenue: sum(confirmed, (r) => n(r.quantity_kg) * n(r.unit_price_ghs)),
    quotationsKg: sum((d.sales || []).filter((r) => r.status === 'quotation'), 'quantity_kg'),
    avgTemp: temps.length ? sum(temps, 'temp_c') / temps.length : null,
    avgHumidity: hums.length ? sum(hums, 'humidity_pct') / hums.length : null,
    hatchMeasured: weighted(withRate.filter((r) => r.hatch_rate_measured === true)),
    hatchEstimated: weighted(withRate.filter((r) => r.hatch_rate_measured !== true)),
    fcr: feedKg > 0 ? ratio(feedKg, larvaeKg) : null,
    larvaeYieldPct: ratio(larvaeKg, feedKg, 100),
    frassYieldPct: ratio(frassKg, feedKg, 100),
    wasteUsedPct: ratio(feedKg, wasteAcceptedKg, 100),
    allocations: alloc,
  }
}

// Per-batch conversion: all feed a batch ever got vs everything harvested from it.
export function batchConversion(batches, feedings, harvests) {
  const byId = new Map(batches.map((b) => [b.id, { id: b.id, code: b.batch_code, start: b.start_date, feedKg: 0, larvaeKg: 0, frassKg: 0, harvests: 0 }]))
  for (const f of feedings) if (byId.has(f.batch_id)) byId.get(f.batch_id).feedKg += n(f.feed_qty_kg)
  for (const h of harvests) {
    if (!byId.has(h.batch_id)) continue
    const b = byId.get(h.batch_id)
    b.larvaeKg += n(h.larvae_kg)
    b.frassKg += n(h.frass_kg)
    b.harvests++
  }
  return [...byId.values()]
    .filter((b) => b.harvests > 0)
    .map((b) => ({ ...b, fcr: b.feedKg > 0 ? ratio(b.feedKg, b.larvaeKg) : null, larvaeYieldPct: ratio(b.larvaeKg, b.feedKg, 100) }))
    .sort((a, b) => (a.start < b.start ? 1 : -1))
}

// ---------------------------------------------------------------- FFAA
export function ffaaTotals(d, gramsPerMeal = GRAMS_PER_MEAL) {
  const rec = d.receipts || []
  const iss = d.issues || []
  const ppl = d.people || []
  const group = (rows, keyFn, valFn) => {
    const m = new Map()
    for (const r of rows) {
      const k = keyFn(r) || 'Not recorded'
      m.set(k, (m.get(k) || 0) + n(valFn(r)))
    }
    return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  }
  const receivedKg = sum(rec, 'total_kg')
  const donatedKg = sum(rec.filter((r) => r.receipt_type === 'donated'), 'total_kg')
  const visits = ppl.filter((r) => r.count_type !== 'unique')
  const unique = ppl.filter((r) => r.count_type === 'unique')
  return {
    receivedKg,
    donatedKg,
    purchasedKg: receivedKg - donatedKg,
    donatedPct: ratio(donatedKg, receivedKg, 100),
    receiptLines: rec.length,
    valueGhs: sum(rec, 'value_total_ghs'),
    valueDonatedGhs: sum(rec.filter((r) => r.receipt_type === 'donated'), 'value_total_ghs'),
    meals: Math.round((receivedKg * 1000) / gramsPerMeal),
    issuedKg: sum(iss, 'total_kg'),
    distributedKg: sum(iss.filter((r) => r.reason === 'distribution'), 'total_kg'),
    spoiledKg: sum(iss.filter((r) => r.reason === 'spoilage'), 'total_kg'),
    byCategory: group(rec, (r) => refName(r, 'category_id'), (r) => r.total_kg),
    bySector: group(rec, (r) => refName(r, 'sector_id'), (r) => r.total_kg),
    byDonor: group(rec.filter((r) => r.receipt_type === 'donated'), (r) => refName(r, 'partner_id'), (r) => r.total_kg),
    peopleVisits: sum(visits, 'people_count'),
    peopleUnique: unique.length ? sum(unique, 'people_count') : null,
    byProgramme: group(visits, (r) => refName(r, 'programme_id'), (r) => r.people_count),
    byChannel: group(visits, (r) => ({ agency: 'Agencies', school: 'Schools', direct: 'Direct' })[r.channel], (r) => r.people_count),
    expiredOnArrival: rec.filter((r) => r.expiry_date && r.expiry_date < r.received_on).length,
  }
}

export function stockOnHand(receipts, issues) {
  const m = new Map()
  for (const r of receipts) {
    const k = r.product_id
    if (!m.has(k)) m.set(k, { productId: k, name: refName(r, 'product_id') || 'Unknown product', inKg: 0, outKg: 0, nextExpiry: null })
    const p = m.get(k)
    p.inKg += n(r.total_kg)
    if (r.expiry_date && (!p.nextExpiry || r.expiry_date < p.nextExpiry)) p.nextExpiry = r.expiry_date
  }
  for (const r of issues) {
    const k = r.product_id
    if (!m.has(k)) m.set(k, { productId: k, name: refName(r, 'product_id') || 'Unknown product', inKg: 0, outKg: 0, nextExpiry: null })
    m.get(k).outKg += n(r.total_kg)
  }
  return [...m.values()].map((p) => ({ ...p, onHandKg: p.inKg - p.outKg })).sort((a, b) => b.onHandKg - a.onHandKg)
}

// ---------------------------------------------------------------- time series
export function series(period, keys, data, valueFns, dateFields) {
  const rows = keys.map((key) => ({ key, ...Object.fromEntries(Object.keys(valueFns).map((k) => [k, 0])) }))
  const idx = new Map(keys.map((k, i) => [k, i]))
  for (const [metric, { table, value, filter }] of Object.entries(valueFns)) {
    for (const r of data[table] || []) {
      if (filter && !filter(r)) continue
      const d = r[dateFields[table]]
      if (!d) continue
      const i = idx.get(bucketKey(period, d))
      if (i !== undefined) rows[i][metric] += n(value(r))
    }
  }
  return rows
}

// ---------------------------------------------------------------- data quality
// Fields that are optional in the form but needed for good reports.
export const QUALITY_FIELDS = {
  waste: ['supplier_id', 'waste_type', 'quality'],
  eggs: ['clutches', 'weight_g'],
  batches: ['initial_weight_g', 'hatch_rate_pct'],
  feedings: ['batch_id', 'feed_type'],
  harvests: ['rearing_days', 'larvae_quality'],
  frass: ['dried_frass_kg', 'packaged_kg'],
  env: ['temp_c', 'humidity_pct'],
  sales: ['customer_id', 'unit_price_ghs', 'invoice_no'],
  receipts: ['partner_id', 'sector_id', 'category_id', 'value_ghs', 'expiry_date'],
  issues: ['programme_id', 'partner_id'],
  people: ['partner_id'],
}

export function dataQuality(data, types) {
  return types
    .map((t) => {
      const rows = data[t.key] || []
      const fields = (QUALITY_FIELDS[t.key] || []).map((f) => {
        const field = t.fields.find((x) => x.name === f)
        const missing = rows.filter((r) => r[f] === null || r[f] === undefined || r[f] === '').length
        return { name: f, label: field?.label || f, missing }
      })
      const cells = rows.length * fields.length
      const filled = cells - fields.reduce((a, f) => a + f.missing, 0)
      return {
        key: t.key,
        label: t.label,
        records: rows.length,
        imported: rows.filter((r) => r.source === 'import').length,
        completenessPct: cells ? (filled / cells) * 100 : null,
        fields: fields.filter((f) => f.missing > 0),
      }
    })
    .filter((q) => q.records > 0)
}

export function pctChange(now, before) {
  if (now == null || before == null || before === 0) return null
  return ((now - before) / before) * 100
}
