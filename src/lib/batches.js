// Everything about one BSF batch, from incubation to harvest. Pure functions, no database calls.
//
//   Days to harvest   = first harvest date − start date
//   Feed conversion   = feed given to the batch (kg) ÷ larvae harvested (kg)       lower is better
//   Larvae yield      = larvae harvested ÷ feed × 100
//   Larvae per 100 g  = larvae harvested (kg) ÷ egg weight at start (g) × 100
//   Rearing temp      = average of readings in a rearing area between start and first harvest
//   Incubation temp   = the batch's own temperature, else readings outside the rearing area
//                       in the 7 days after start
//   Overdue           = no harvest yet and older than the usual age at harvest + 7 days
import { n } from './metrics.js'
import { addDays } from './periods.js'

export const DEFAULT_HARVEST_DAYS = 35
export const OVERDUE_GRACE_DAYS = 7

export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
export const isPlaceholder = (b) => typeof b.source_file === 'string' && b.source_file.endsWith('› referenced batch')
const isRearingArea = (area) => /rear|tray|larva/i.test(area || '')
const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const median = (xs) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const hasNum = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))

// data: { batches, feedings, harvests, allocations, frass, env }
export function buildBatches(data, today) {
  const by = (rows) => {
    const m = new Map()
    for (const r of rows || []) if (r.batch_id) (m.get(r.batch_id) || m.set(r.batch_id, []).get(r.batch_id)).push(r)
    return m
  }
  const feedBy = by(data.feedings)
  const harvBy = by(data.harvests)
  const allocBy = by(data.allocations)
  const frassBy = by(data.frass)
  const env = (data.env || []).filter((r) => hasNum(r.temp_c))

  const out = (data.batches || []).map((b) => {
    const feedings = (feedBy.get(b.id) || []).sort((x, y) => (x.fed_on < y.fed_on ? -1 : 1))
    const harvests = (harvBy.get(b.id) || []).sort((x, y) => (x.harvested_on < y.harvested_on ? -1 : 1))
    const feedKg = feedings.reduce((a, r) => a + n(r.feed_qty_kg), 0)
    const larvaeKg = harvests.reduce((a, r) => a + n(r.larvae_kg), 0)
    const frassKg = harvests.reduce((a, r) => a + n(r.frass_kg), 0)
    const firstHarvest = harvests[0]?.harvested_on || null
    const end = firstHarvest || today
    const rearingTemps = env.filter((r) => isRearingArea(r.area) && r.read_on >= b.start_date && r.read_on <= end).map((r) => n(r.temp_c))
    const incubationTemps = env.filter((r) => !isRearingArea(r.area) && r.read_on >= b.start_date && r.read_on <= addDays(b.start_date, 7)).map((r) => n(r.temp_c))
    return {
      ...b,
      placeholder: isPlaceholder(b),
      feedings,
      harvests,
      allocations: allocBy.get(b.id) || [],
      frass: frassBy.get(b.id) || [],
      feedKg,
      larvaeKg,
      frassKg,
      firstHarvest,
      age: daysBetween(b.start_date, today),
      daysToHarvest: firstHarvest ? daysBetween(b.start_date, firstHarvest) : null,
      fcr: feedKg > 0 && larvaeKg > 0 ? feedKg / larvaeKg : null,
      yieldPct: harvests.length && feedKg > 0 ? (larvaeKg / feedKg) * 100 : null, // only once something was harvested
      larvaePer100g: hasNum(b.initial_weight_g) && n(b.initial_weight_g) > 0 && larvaeKg > 0 ? (larvaeKg / n(b.initial_weight_g)) * 100 : null,
      hatchRate: hasNum(b.hatch_rate_pct) ? n(b.hatch_rate_pct) : null,
      rearingTemp: avg(rearingTemps),
      incubationTemp: hasNum(b.temp_c) ? n(b.temp_c) : avg(incubationTemps),
    }
  })

  // Usual age at harvest, from the batches that have been harvested (positive ages only).
  const ages = out.map((b) => b.daysToHarvest).filter((d) => d != null && d > 0)
  const usualDays = median(ages) ?? DEFAULT_HARVEST_DAYS
  const overdueAfter = Math.round(usualDays) + OVERDUE_GRACE_DAYS

  for (const b of out) {
    b.flags = []
    if (b.harvests.length) b.status = 'harvested'
    else if (b.age > overdueAfter) b.status = 'overdue'
    else b.status = 'rearing'
    if (b.status === 'overdue') b.flags.push(`No harvest recorded after ${b.age} days (usual: about ${Math.round(usualDays)})`)
    if (b.harvests.length && !b.feedings.length) b.flags.push('Harvested but no feeding recorded, so feed conversion is unknown')
    if (b.placeholder) b.flags.push('Only the batch ID is known: add its Incubation details (start, egg weight, hatch rate)')
    if (b.daysToHarvest != null && b.daysToHarvest <= 0) b.flags.push('Harvest date is on or before the start date')
  }
  out.sort((a, b) => (a.start_date < b.start_date ? 1 : -1))
  return { batches: out, usualDays, overdueAfter, ages }
}

// Averages over harvested batches, for "vs average" comparisons.
export function batchAverages(batches) {
  const done = batches.filter((b) => b.status === 'harvested')
  const mean = (key, rows = done) => avg(rows.map((b) => b[key]).filter((v) => v != null))
  return {
    count: done.length,
    daysToHarvest: mean('daysToHarvest'),
    feedKg: mean('feedKg', done.filter((b) => b.feedings.length)), // batches with no feeding recorded would pull it to 0
    larvaeKg: mean('larvaeKg'),
    frassKg: mean('frassKg'),
    fcr: mean('fcr'),
    yieldPct: mean('yieldPct'),
    larvaePer100g: mean('larvaePer100g'),
    hatchRate: mean('hatchRate'),
  }
}

// Pearson correlation, with a plain-words reading. Null with fewer than 4 points.
export function correlation(points) {
  const ps = points.filter((p) => p.x != null && p.y != null)
  if (ps.length < 4) return null
  const mx = avg(ps.map((p) => p.x))
  const my = avg(ps.map((p) => p.y))
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const p of ps) {
    sxy += (p.x - mx) * (p.y - my)
    sxx += (p.x - mx) ** 2
    syy += (p.y - my) ** 2
  }
  if (!sxx || !syy) return null
  const r = sxy / Math.sqrt(sxx * syy)
  const a = Math.abs(r)
  const strength = a >= 0.7 ? 'strong' : a >= 0.4 ? 'moderate' : a >= 0.2 ? 'weak' : 'no clear'
  return { r, n: ps.length, strength, direction: r > 0 ? 'higher' : 'lower' }
}
