// Time periods for reports. All dates are 'YYYY-MM-DD' strings; ranges are [from, to) (end exclusive).

const pad = (n) => String(n).padStart(2, '0')
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const toUTC = (iso) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const fromUTC = (dt) => `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`

export function addDays(iso, n) {
  const d = toUTC(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return fromUTC(d)
}

// Monday of the week containing iso
export function weekStart(iso) {
  const d = toUTC(iso)
  const dow = (d.getUTCDay() + 6) % 7 // Mon=0
  d.setUTCDate(d.getUTCDate() - dow)
  return fromUTC(d)
}

export function bucketKey(period, iso) {
  if (period === 'weekly') return weekStart(iso)
  if (period === 'monthly') return iso.slice(0, 7)
  return iso.slice(0, 4)
}

export function bucketRange(period, key) {
  if (period === 'weekly') return [key, addDays(key, 7)]
  if (period === 'monthly') {
    const [y, m] = key.split('-').map(Number)
    return [`${key}-01`, m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`]
  }
  return [`${key}-01-01`, `${Number(key) + 1}-01-01`]
}

export function prevKey(period, key) {
  if (period === 'weekly') return addDays(key, -7)
  if (period === 'monthly') {
    const [y, m] = key.split('-').map(Number)
    return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
  }
  return String(Number(key) - 1)
}

export function bucketLabel(period, key, long = false) {
  if (period === 'weekly') {
    const [, m, d] = key.split('-').map(Number)
    const end = addDays(key, 6)
    const [, m2, d2] = end.split('-').map(Number)
    return long ? `Week of ${d} ${MONTHS[m - 1]} – ${d2} ${MONTHS[m2 - 1]} ${end.slice(0, 4)}` : `${d} ${MONTHS[m - 1]}`
  }
  if (period === 'monthly') {
    const [y, m] = key.split('-').map(Number)
    return long ? `${MONTHS_LONG[m - 1]} ${y}` : `${MONTHS[m - 1]} ${String(y).slice(2)}`
  }
  return key
}

// The last `count` buckets ending with the one containing `today`.
export function lastBuckets(period, today, count) {
  const keys = [bucketKey(period, today)]
  while (keys.length < count) keys.unshift(prevKey(period, keys[0]))
  return keys
}

export const PERIOD_COUNT = { weekly: 12, monthly: 12, yearly: 4 }
