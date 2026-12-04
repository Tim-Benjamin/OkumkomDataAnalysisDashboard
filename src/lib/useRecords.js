import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { selectFor, typesFor } from './recordTypes'
import { onRefsChanged } from './refCache'

// Supabase returns at most 1000 rows per request, so read in pages.
export async function fetchAll(build, pageSize = 1000) {
  const out = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1)
    if (error) throw error
    out.push(...(data || []))
    if (!data || data.length < pageSize) break
  }
  return out
}

// All records of a workspace with dates in [from, to), keyed by record type.
// Also loads what some reports need beyond the period:
//   bsf:  every feeding of the batches harvested in the period (for batch conversion)
//   ffaa: every receipt and issue up to `to` (for stock on hand)
export function useRecords(workspace, from, to) {
  const [state, setState] = useState({ loading: true, error: null, data: {}, extra: {} })
  const [version, setVersion] = useState(0)

  useEffect(() => onRefsChanged(() => setVersion((v) => v + 1)), [])

  useEffect(() => {
    if (!from || !to) return
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    ;(async () => {
      const types = typesFor(workspace)
      const entries = await Promise.all(
        types.map(async (t) => [
          t.key,
          await fetchAll(() => supabase.from(t.table).select(selectFor(t)).gte(t.dateField, from).lt(t.dateField, to).order(t.dateField)),
        ]),
      )
      const data = Object.fromEntries(entries)
      const extra = {}
      if (workspace === 'bsf') {
        const ids = [...new Set((data.harvests || []).map((h) => h.batch_id).filter(Boolean))]
        if (ids.length) {
          const [batches, feedings, harvests] = await Promise.all([
            fetchAll(() => supabase.from('bsf_batches').select('id, batch_code, start_date').in('id', ids)),
            fetchAll(() => supabase.from('bsf_feedings').select('batch_id, feed_qty_kg').in('batch_id', ids)),
            fetchAll(() => supabase.from('bsf_harvests').select('batch_id, larvae_kg, frass_kg').in('batch_id', ids)),
          ])
          extra.batchData = { batches, feedings, harvests }
        }
      } else {
        const [receipts, issues] = await Promise.all([
          fetchAll(() => supabase.from('ffaa_stock_receipts').select('product_id, total_kg, expiry_date, received_on, product_id__ref:ffaa_products(name)').lt('received_on', to)),
          fetchAll(() => supabase.from('ffaa_stock_issues').select('product_id, total_kg, issued_on, product_id__ref:ffaa_products(name)').lt('issued_on', to)),
        ])
        extra.stock = { receipts, issues }
      }
      if (alive) setState({ loading: false, error: null, data, extra })
    })().catch((e) => alive && setState({ loading: false, error: e.message, data: {}, extra: {} }))
    return () => {
      alive = false
    }
  }, [workspace, from, to, version])

  return state
}
