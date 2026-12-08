// Stock check for an FFAA import: does any row give out more of a product than is in stock that day?
//
// Stock of a product on a day =
//     everything received before the month − everything given out before the month   (records in the app)
//   + records typed into the app this month                                             (they stay)
//   + this file's rows for the month, in date order (received before given out on the same day)
// Imported records of this month are not counted from the app: this file's rows stand for them.
import { formatDate } from './dates.js'

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? 0 : Number(v))
const round = (n) => Math.round(n * 100) / 100
const kgStr = (n) => `${round(n).toLocaleString('en-GB')} kg`

// Weight of a prepared row (resolve.js): receipts store quantity × kg per unit, issues their total.
const rowKg = (r) => (r.typeKey === 'receipts' ? num(r.values.quantity) * num(r.values.kg_per_unit) : num(r.values.total_kg))

// ctx: { opening: { productId: kg }, events: [{ productId, date, kg (+ in / − out) }] } from loadStockContext.
export function stockShortfalls(prepared, month, ctx = { opening: {}, events: [] }) {
  const rows = (prepared || []).filter((r) => (r.typeKey === 'receipts' || r.typeKey === 'issues') && r.month === month && r.cleanStatus !== 'error' && r.values.product_id)
  if (!rows.some((r) => r.typeKey === 'issues')) return null

  const name = new Map()
  const events = []
  for (const r of rows) {
    const id = r.values.product_id
    name.set(id, r.display?.product_id || name.get(id) || 'this product')
    const d = r.typeKey === 'receipts' ? r.values.received_on : r.values.issued_on
    events.push({ id, date: d, kg: r.typeKey === 'receipts' ? rowKg(r) : -rowKg(r), row: r })
  }
  const ids = new Set(events.map((e) => e.id))
  for (const e of ctx.events || []) if (ids.has(e.productId)) events.push({ id: e.productId, date: e.date, kg: e.kg, row: null })
  // Same day: food in before food out.
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.kg - a.kg))

  const stock = new Map([...ids].map((id) => [id, num(ctx.opening?.[id])]))
  const out = []
  for (const e of events) {
    const before = stock.get(e.id)
    const after = before + e.kg
    stock.set(e.id, after)
    if (e.kg < 0 && e.row && after < -0.01) {
      const where = `${String(e.row.sheet).trim()} row ${e.row.row}`
      out.push({
        level: 'warn',
        type: 'issues',
        title: `${name.get(e.id)}: gives out ${kgStr(-e.kg)} on ${formatDate(e.date)}, but only ${kgStr(Math.max(before, 0))} in stock`,
        detail: `${where}. ${before <= 0.01 ? 'No stock of this product is recorded before this row: check that its delivery is on the DONATED or PURCHASED tab (or in the app), and that the product name is spelled the same.' : 'Check the quantity and the weight per unit, and that every delivery of this product is recorded.'}`,
      })
    }
  }
  return out
}

// Stock before the month, and records typed into the app during it, for the products in the file.
// supabase and fetchAll are passed in (lib/supabase.js, lib/useRecords.js).
export async function loadStockContext(supabase, fetchAll, prepared, month) {
  const [y, m] = month.split('-').map(Number)
  const from = `${month}-01`
  const to = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10)
  const ids = [...new Set((prepared || []).filter((r) => r.typeKey === 'receipts' || r.typeKey === 'issues').map((r) => r.values.product_id).filter((v) => v && !String(v).startsWith('new:')))]
  const opening = {}
  const events = []
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100)
    const [rec, iss] = await Promise.all([
      fetchAll(() => supabase.from('ffaa_stock_receipts').select('product_id, total_kg, received_on, source').in('product_id', chunk).lt('received_on', to)),
      fetchAll(() => supabase.from('ffaa_stock_issues').select('product_id, total_kg, issued_on, source').in('product_id', chunk).lt('issued_on', to)),
    ])
    for (const [list, dateField, sign] of [[rec, 'received_on', 1], [iss, 'issued_on', -1]]) {
      for (const x of list) {
        const d = x[dateField]
        if (d < from) opening[x.product_id] = (opening[x.product_id] || 0) + sign * num(x.total_kg)
        else if (x.source !== 'import') events.push({ productId: x.product_id, date: d, kg: sign * num(x.total_kg) })
      }
    }
  }
  return { opening, events }
}
