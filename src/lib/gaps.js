// Gap alerts: things that are probably missing from a month's records.
// Pure functions, used by the import preview (rows of the file) and by
// Data quality > Gaps (records already saved).
//
// A gap is a hint, not an error: the farm may really not have fed that week.
// Each one says what is missing and where to look.
//
//   level 'warn'  — very likely something was not logged
//   level 'check' — worth a look
import { formatDate } from './dates.js'

const iso = (d) => d.toISOString().slice(0, 10)
const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? 0 : Number(v))
const short = (s) => formatDate(s).replace(/ \d{4}$/, '')
export const weekLabel = (w) => `${short(w.from)} – ${formatDate(w.to)}`

// Monday-to-Sunday weeks with at least 5 days inside the month and already over (not after today).
// Partial weeks at the month's edges are left out so a 1-day sliver is never flagged.
export function weeksOf(month, today) {
  const first = `${month}-01`
  const last = addDays(addDays(first, 32).slice(0, 8) + '01', -1)
  const dow = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7 // 0 = Monday
  const out = []
  for (let mon = addDays(first, -dow); mon <= last; mon = addDays(mon, 7)) {
    const sun = addDays(mon, 6)
    const from = mon < first ? first : mon
    const to = sun > last ? last : sun
    const days = (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 864e5 + 1
    if (days >= 5 && (!today || sun <= today)) out.push({ from: mon, to: sun })
  }
  return out
}

const inWeek = (d, w) => d && d >= w.from && d <= w.to
const rowsOf = (list) => list.map((r) => r._where).filter(Boolean)

// data: { typeKey: [record] }. Each record has its normal fields plus
//   _batch: batch code (for messages), _where: "Harvesting row 5" (import) or null
// options: { month: 'YYYY-MM', today: 'YYYY-MM-DD', present: Set of type keys that this data
//   really covers (an FFAA stock file has no people counts, so people rules are skipped) }
export function findGaps(workspace, data, { month, today, present } = {}) {
  const has = (k) => (present ? present.has(k) : true)
  const list = (k) => (data[k] || []).filter((r) => r)
  const weeks = weeksOf(month, today)
  const gaps = []

  if (workspace === 'bsf') {
    const feedings = list('feedings')
    const harvests = list('harvests')

    // 1. Weeks with no feeding while batches were rearing.
    //    A batch is in the rearing trays from its first feeding until its last harvest (not harvested yet:
    //    until the month ends). It counts for a week only if that covers at least 3 days of the week, so a
    //    batch harvested on the Monday or first fed on the Saturday doesn't trigger an alert.
    //    Incubation start dates are not used: eggs are not fed.
    if (has('feedings')) {
      const span = new Map() // batch -> { from, to }
      const touch = (b, d, isEnd) => {
        if (!b || !d) return
        const s = span.get(b) || { from: d, to: null }
        if (d < s.from) s.from = d
        if (isEnd) s.to = !s.to || d > s.to ? d : s.to
        span.set(b, s)
      }
      for (const f of feedings) touch(f._batch, f.fed_on, false)
      for (const h of harvests) touch(h._batch, h.harvested_on, true)
      for (const w of weeks) {
        if (feedings.some((f) => inWeek(f.fed_on, w))) continue
        const days = (a, b) => (new Date(`${b}T00:00:00Z`) - new Date(`${a}T00:00:00Z`)) / 864e5 + 1
        const rearing = [...span.entries()]
          .filter(([, s]) => days(s.from > w.from ? s.from : w.from, s.to && s.to < w.to ? s.to : w.to) >= 3)
          .map(([b]) => b)
          .sort()
        if (!rearing.length) continue
        gaps.push({
          level: 'warn',
          type: 'feedings',
          title: `No feeding logged ${weekLabel(w)}`,
          detail: `Batch${rearing.length === 1 ? '' : 'es'} ${rearing.join(', ')} ${rearing.length === 1 ? 'was' : 'were'} rearing that week. Check the Larvae Rearing log for a missing row.`,
        })
      }
    }

    // 2. Harvests with larvae but no frass, or frass but no larvae.
    if (has('harvests')) {
      for (const h of harvests) {
        const l = num(h.larvae_kg)
        const f = num(h.frass_kg)
        if (l > 0 && f > 0) continue
        if (l === 0 && f === 0) continue
        gaps.push({
          level: 'warn',
          type: 'harvests',
          title: `Harvest on ${formatDate(h.harvested_on)} has ${l > 0 ? 'larvae but no frass' : 'frass but no larvae'}`,
          detail: `Batch ${h._batch || '(none)'}${h._where ? ` · ${h._where}` : ''}. Every harvest gives both; check the weights.`,
        })
      }
    }

    // 3. Weeks with no waste received / no environment readings.
    const weekly = [
      ['waste', 'received_on', 'No waste received logged', 'Waste usually arrives every week. Check the Waste Input log.'],
      ['env', 'read_on', 'No environment readings', 'Temperature and humidity are read every week. Check the Environment log.'],
    ]
    for (const [k, field, title, detail] of weekly) {
      if (!has(k) || !list(k).length) continue // nothing at all of this kind: not tracked this month, not a gap
      for (const w of weeks) if (!list(k).some((r) => inWeek(r[field], w))) gaps.push({ level: 'check', type: k, title: `${title} ${weekLabel(w)}`, detail })
    }
  }

  if (workspace === 'ffaa') {
    const issues = list('issues')
    const people = list('people')
    // 4. Food given out but no people-served count for that week, and the other way round.
    if (has('issues') && has('people')) {
      for (const w of weeks) {
        const gave = issues.filter((r) => inWeek(r.issued_on, w))
        const counted = people.filter((r) => inWeek(r.week_start, w))
        if (gave.length && !counted.length) {
          gaps.push({
            level: 'warn',
            type: 'people',
            title: `Food given out ${weekLabel(w)} but no people-served count`,
            detail: `${gave.length} issue${gave.length === 1 ? '' : 's'} (${gave.reduce((a, r) => a + num(r.total_kg), 0).toFixed(1)} kg) that week. Check the beneficiary file.${rowsOf(gave).length ? ` ${rowsOf(gave).slice(0, 3).join(', ')}` : ''}`,
          })
        } else if (counted.length && !gave.length) {
          gaps.push({ level: 'check', type: 'issues', title: `People served ${weekLabel(w)} but no food given out logged`, detail: 'Check the stock-out log for that week.' })
        }
      }
    }
  }

  return gaps
}

// ---- adapters -------------------------------------------------------------

// Rows of an import preview (resolve.js prepareImport), for the month being imported.
export function gapsFromPrepared(workspace, prepared, month, today) {
  const data = {}
  const present = new Set()
  for (const r of prepared) {
    present.add(r.typeKey)
    if (r.month !== month || r.cleanStatus === 'error') continue
    ;(data[r.typeKey] ||= []).push({ ...r.values, _batch: r.display?.batch_id || r.values.batch_code || null, _where: `${String(r.sheet).trim()} row ${r.row}` })
  }
  return findGaps(workspace, data, { month, today, present })
}

// Records loaded by useRecords for one month.
export function gapsFromRecords(workspace, data, month, today) {
  const out = {}
  for (const [k, rows] of Object.entries(data || {})) out[k] = rows.map((r) => ({ ...r, _batch: r.batch_id__ref?.batch_code || r.batch_code || null, _where: null }))
  return findGaps(workspace, out, { month, today })
}
