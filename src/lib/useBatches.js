import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { fetchAll } from './useRecords'
import { onRefsChanged } from './refCache'
import { buildBatches } from './batches'
import { todayISO } from './dates'

// Every batch with all its feedings, harvests, allocations, frass and the environment readings.
export function useBatches() {
  const [state, setState] = useState({ loading: true, error: null })
  const [version, setVersion] = useState(0)
  useEffect(() => onRefsChanged(() => setVersion((v) => v + 1)), [])

  useEffect(() => {
    let alive = true
    setState((s) => ({ ...s, loading: true, error: null }))
    ;(async () => {
      const get = (table, cols) => fetchAll(() => supabase.from(table).select(cols).order('id'))
      const [batches, feedings, harvests, allocations, frass, env] = await Promise.all([
        get('bsf_batches', '*'),
        get('bsf_feedings', 'id, batch_id, fed_on, tray_id, feed_type, feed_qty_kg, day_of_rearing, temp_c, humidity_pct, larvae_condition'),
        get('bsf_harvests', 'id, batch_id, harvested_on, rearing_days, larvae_kg, frass_kg, residue_kg, larvae_quality'),
        get('bsf_larvae_allocations', 'id, batch_id, allocated_on, destination, quantity_kg'),
        get('bsf_frass_processing', 'id, batch_id, processed_on, raw_frass_kg, dried_frass_kg, packaged_kg'),
        get('bsf_env_readings', 'id, read_on, area, temp_c, humidity_pct'),
      ])
      const built = buildBatches({ batches, feedings, harvests, allocations, frass, env }, todayISO())
      if (alive) setState({ loading: false, error: null, ...built, env })
    })().catch((e) => alive && setState({ loading: false, error: e.message }))
    return () => {
      alive = false
    }
  }, [version])

  return state
}
