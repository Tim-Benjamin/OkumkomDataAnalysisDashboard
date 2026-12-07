// FFAA donors and stock by expiry. Pure functions, no database calls.
//
//   Arrived expired   = expiry / best-before date before the day it was received
//   Short-dated       = arrived with fewer than SHORT_DATED_DAYS left
//   Expiry score      = share of dated lines that arrived expired or short-dated (lower is better)
//   Give out first    = stock lots of a product, soonest expiry first. Earlier issues are taken
//                       from the soonest-expiring lots, the way stock should be rotated.
import { n, GRAMS_PER_MEAL } from './metrics.js'
import { daysBetween } from './batches.js'

export const SHORT_DATED_DAYS = 30

const name = (row, field, label = 'name') => row[`${field}__ref`]?.[label] ?? null

export function expiryClass(r) {
  if (!r.expiry_date || !r.received_on) return 'undated'
  const left = daysBetween(r.received_on, r.expiry_date)
  if (left < 0) return 'expired'
  if (left < SHORT_DATED_DAYS) return 'short'
  return 'ok'
}

// One row per donor or supplier.
export function donorSummary(receipts) {
  const m = new Map()
  for (const r of receipts) {
    const key = r.partner_id || 'none'
    if (!m.has(key)) {
      m.set(key, {
        id: r.partner_id,
        name: name(r, 'partner_id') || 'Not recorded',
        kind: r.partner_id__ref?.kind || null,
        lines: 0,
        kg: 0,
        valueGhs: 0,
        expired: 0,
        short: 0,
        undated: 0,
        first: r.received_on,
        last: r.received_on,
        donated: 0,
        purchased: 0,
      })
    }
    const d = m.get(key)
    d.lines++
    d.kg += n(r.total_kg)
    d.valueGhs += n(r.value_total_ghs)
    d[r.receipt_type === 'purchased' ? 'purchased' : 'donated'] += n(r.total_kg)
    const c = expiryClass(r)
    if (c !== 'ok') d[c]++
    if (r.received_on < d.first) d.first = r.received_on
    if (r.received_on > d.last) d.last = r.received_on
  }
  return [...m.values()]
    .map((d) => {
      const dated = d.lines - d.undated
      return {
        ...d,
        meals: Math.round((d.kg * 1000) / GRAMS_PER_MEAL),
        dated,
        problemPct: dated ? ((d.expired + d.short) / dated) * 100 : null,
        expiredPct: dated ? (d.expired / dated) * 100 : null,
      }
    })
    .sort((a, b) => b.kg - a.kg)
}

// Statement for one donor: totals, by product and by month.
export function donorStatement(receipts) {
  const products = new Map()
  const months = new Map()
  for (const r of receipts) {
    const pk = r.product_id
    if (!products.has(pk)) products.set(pk, { name: name(r, 'product_id') || 'Unknown product', category: name(r, 'category_id') || '', units: 0, unitNames: new Set(), kg: 0, valueGhs: 0, lines: 0 })
    const p = products.get(pk)
    p.units += n(r.quantity)
    if (r.unit) p.unitNames.add(r.unit)
    p.kg += n(r.total_kg)
    p.valueGhs += n(r.value_total_ghs)
    p.lines++
    const mk = r.received_on.slice(0, 7)
    if (!months.has(mk)) months.set(mk, { month: mk, kg: 0, valueGhs: 0, lines: 0 })
    const mo = months.get(mk)
    mo.kg += n(r.total_kg)
    mo.valueGhs += n(r.value_total_ghs)
    mo.lines++
  }
  const kg = receipts.reduce((a, r) => a + n(r.total_kg), 0)
  return {
    kg,
    valueGhs: receipts.reduce((a, r) => a + n(r.value_total_ghs), 0),
    meals: Math.round((kg * 1000) / GRAMS_PER_MEAL),
    lines: receipts.length,
    products: [...products.values()].map((p) => ({ ...p, unitNames: [...p.unitNames].join(', ') })).sort((a, b) => b.kg - a.kg),
    months: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    expiry: receipts.reduce((acc, r) => ({ ...acc, [expiryClass(r)]: (acc[expiryClass(r)] || 0) + 1 }), {}),
  }
}

// Stock of one product still on hand, lot by lot, soonest expiry first.
// receipts/issues: rows of that product dated up to the day of the issue.
export function fefoLots(receipts, issues, onDate) {
  const lots = receipts
    .map((r) => ({ id: r.id, received_on: r.received_on, expiry_date: r.expiry_date, partner: name(r, 'partner_id'), kg: n(r.total_kg), unit: r.unit, kgPerUnit: n(r.kg_per_unit) }))
    .sort((a, b) => {
      if (a.expiry_date && b.expiry_date && a.expiry_date !== b.expiry_date) return a.expiry_date < b.expiry_date ? -1 : 1
      if (a.expiry_date && !b.expiry_date) return -1
      if (!a.expiry_date && b.expiry_date) return 1
      return a.received_on < b.received_on ? -1 : 1
    })
  let out = issues.reduce((a, r) => a + n(r.total_kg), 0)
  for (const l of lots) {
    const take = Math.min(l.kg, out)
    l.left = l.kg - take
    out -= take
  }
  const onHand = lots.filter((l) => l.left > 0.0005)
  return {
    lots: onHand.map((l) => ({ ...l, daysLeft: l.expiry_date ? daysBetween(onDate, l.expiry_date) : null })),
    onHandKg: onHand.reduce((a, l) => a + l.left, 0),
    overIssuedKg: out > 0.0005 ? out : 0, // more went out than was ever received
  }
}
