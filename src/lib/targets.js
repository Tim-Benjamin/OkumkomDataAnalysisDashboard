// Monthly targets. Each metric is a key of bsfTotals() / ffaaTotals() in metrics.js.
// dir 'up' = reach at least the target; 'down' = stay at or below it.
export const TARGET_METRICS = {
  bsf: [
    { key: 'wasteAcceptedKg', label: 'Waste received (accepted)', unit: 'kg', decimals: 0, dir: 'up' },
    { key: 'feedKg', label: 'Feed used', unit: 'kg', decimals: 0, dir: 'up' },
    { key: 'larvaeKg', label: 'Larvae harvested', unit: 'kg', decimals: 1, dir: 'up' },
    { key: 'frassKg', label: 'Frass collected', unit: 'kg', decimals: 1, dir: 'up' },
    { key: 'packagedKg', label: 'Frass packaged', unit: 'kg', decimals: 1, dir: 'up' },
    { key: 'revenue', label: 'Sales revenue (confirmed)', unit: 'GHS', decimals: 0, dir: 'up' },
    { key: 'fcr', label: 'Feed conversion', unit: ': 1', decimals: 1, dir: 'down' },
  ],
  ffaa: [
    { key: 'receivedKg', label: 'Food received', unit: 'kg', decimals: 0, dir: 'up' },
    { key: 'donatedKg', label: 'Food donated', unit: 'kg', decimals: 0, dir: 'up' },
    { key: 'distributedKg', label: 'Food distributed', unit: 'kg', decimals: 0, dir: 'up' },
    { key: 'meals', label: 'Meals equivalent', unit: 'meals', decimals: 0, dir: 'up' },
    { key: 'peopleVisits', label: 'People served (visits)', unit: 'people', decimals: 0, dir: 'up' },
    { key: 'spoiledKg', label: 'Food spoiled', unit: 'kg', decimals: 0, dir: 'down' },
  ],
}

// rows: target rows from the database. A month's own target beats the "every month" one ('*').
export function targetsFor(rows, workspace, month) {
  const out = {}
  for (const m of TARGET_METRICS[workspace]) {
    const own = rows.find((r) => r.workspace === workspace && r.metric === m.key && r.month === month)
    const def = rows.find((r) => r.workspace === workspace && r.metric === m.key && r.month === '*')
    const hit = own || def
    if (hit) out[m.key] = { value: Number(hit.value), monthOnly: !!own }
  }
  return out
}

// Where an 'up' target should be by `today` on an even pace (only for the current month).
export function expectedByToday(target, month, today) {
  if (today.slice(0, 7) !== month) return null
  const [y, mo] = month.split('-').map(Number)
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return (target * Number(today.slice(8, 10))) / days
}
