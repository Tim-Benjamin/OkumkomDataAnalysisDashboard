// Helpers that turn messy spreadsheet cells into clean values.
// Each returns { value, warn?, error? } so the preview can explain what changed.

export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9#%]+/g, ' ')
    .trim()

export const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '')

export const text = (v) => (isBlank(v) ? '' : v instanceof Date ? isoFromDate(v) : String(v).trim())

const pad = (n) => String(n).padStart(2, '0')

function isoFromDate(d) {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function validYMD(y, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null
}

const MONTH_WORDS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

// A spreadsheet set to US format turns "2/11/26" (2 November) into 11 February, while
// "16/11/26" stays text because there is no month 16. So a real date cell that falls
// outside the chosen month, but lands inside it with day and month swapped, was swapped.
function unswap(iso, month) {
  if (!month || iso.slice(0, 7) === month) return null
  const [y, mo, d] = iso.split('-').map(Number)
  if (d > 12) return null
  const swapped = validYMD(y, d, mo)
  return swapped && swapped.slice(0, 7) === month ? swapped : null
}

// month: 'YYYY-MM' the user said this file covers (used for dates with no year, and for checks).
// opts.unswap: fix day/month swaps on real date cells (only for the main date of a row,
// never for expiry dates, which can legitimately be in another month).
export function toDate(v, month, opts = {}) {
  if (isBlank(v)) return { value: '' }
  const [cy] = month ? month.split('-').map(Number) : [new Date().getFullYear()]

  if (v instanceof Date && !isNaN(v)) {
    if (v.getUTCFullYear() < 1910) return { value: '', error: `"${text(v)}" is a time, not a date` }
    const iso = isoFromDate(v)
    const fixed = opts.unswap ? unswap(iso, month) : null
    if (fixed) return { value: fixed, warn: `the spreadsheet stored this as ${iso} (day and month swapped); used ${fixed}` }
    return { value: iso }
  }
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000) // Excel serial day
      return { value: isoFromDate(d) }
    }
    return { value: '', error: `"${v}" is not a date` }
  }

  const s = String(v).trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1')
  let m
  // 2026-10-07
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    const out = validYMD(+m[1], +m[2], +m[3])
    return out ? { value: out } : { value: '', error: `"${v}" is not a real date` }
  }
  // 14-20/11/26  (a week range: keep the first day)
  // 31-6/11/26   (crosses a month: 31 Oct to 6 Nov)
  if ((m = s.match(/^(\d{1,2})\s*-\s*(\d{1,2})\s*[/.](\d{1,3})[/.](\d{2,4})$/))) {
    const y = +m[4] < 100 ? 2000 + +m[4] : +m[4]
    const first = +m[1], last = +m[2], mo = +m[3]
    if (first > last) {
      // The first day belongs to the previous month.
      const py = mo === 1 ? y - 1 : y, pm = mo === 1 ? 12 : mo - 1
      const start = validYMD(py, pm, first)
      const end = validYMD(y, mo, last)
      if (!start || !end) return { value: '', error: `"${v}" is not a real date` }
      // If the file is for the later month, count it there (most of the days are in it).
      if (month && month === end.slice(0, 7)) {
        const firstOfMonth = `${end.slice(0, 7)}-01`
        return { value: firstOfMonth, warn: `"${v}" runs from ${start} to ${end}; used ${firstOfMonth}, the first day in the month you chose` }
      }
      return { value: start, warn: `"${v}" runs from ${start} to ${end}; used the first day` }
    }
    const out = validYMD(y, mo, first)
    return out ? { value: out, warn: `"${v}" is a range of days; used the first day` } : { value: '', error: `"${v}" is not a real date` }
  }
  // 14/11/26, 14.11.2026, 14-11-2026, 14.011.2025
  if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,3})[/.\-](\d{2,4})$/))) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]
    const out = validYMD(y, +m[2], +m[1])
    return out ? { value: out } : { value: '', error: `"${v}" is not a real date` }
  }
  // 16/11  (no year)
  if ((m = s.match(/^(\d{1,2})[/.\-](\d{1,2})$/))) {
    const out = validYMD(cy, +m[2], +m[1])
    return out ? { value: out, warn: `"${v}" has no year; used ${cy}` } : { value: '', error: `"${v}" is not a real date` }
  }
  // 7 Oct 2026 / Oct 7, 2026
  if ((m = s.match(/^(\d{1,2})\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})$/)) && MONTH_WORDS[m[2]]) {
    const out = validYMD(+m[3], MONTH_WORDS[m[2]], +m[1])
    if (out) return { value: out }
  }
  if ((m = s.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/)) && MONTH_WORDS[m[1]]) {
    const out = validYMD(+m[3], MONTH_WORDS[m[1]], +m[2])
    if (out) return { value: out }
  }
  return { value: '', error: `"${v}" is not a date this importer understands` }
}

export function toNumber(v) {
  if (isBlank(v)) return { value: '' }
  if (typeof v === 'number') return { value: String(v) }
  const s = String(v).replace(/,/g, '').trim()
  const m = s.match(/-?\d+(\.\d+)?/)
  if (!m) return { value: '', error: `"${v}" is not a number` }
  const unit = (s.slice(m.index + m[0].length).trim().match(/^[a-z]+/i) || [''])[0].toLowerCase()
  const extra = s.replace(m[0], '').replace(/[a-z\s]/gi, '')
  return { value: m[0], unit, warn: extra ? `"${v}" had extra characters; used ${m[0]}` : undefined }
}

export function toTime(v) {
  if (isBlank(v)) return { value: '' }
  if (v instanceof Date) return { value: `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` }
  if (typeof v === 'number' && v >= 0 && v < 1) {
    const mins = Math.round(v * 24 * 60)
    return { value: `${pad(Math.floor(mins / 60) % 24)}:${pad(mins % 60)}` }
  }
  const m = String(v).trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?(?::\d{2})?\s*(am|pm)?$/)
  if (!m) return { value: '', warn: `Time "${v}" not understood; left empty` }
  let h = +m[1]
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  if (h > 23) return { value: '', warn: `Time "${v}" not understood; left empty` }
  return { value: `${pad(h)}:${m[2] || '00'}` }
}

export function toBool(v) {
  if (isBlank(v)) return { value: '' }
  const s = norm(v)
  if (['y', 'yes', 'true', '1', 'accepted'].includes(s)) return { value: true }
  if (['n', 'no', 'false', '0', 'rejected'].includes(s)) return { value: false }
  return { value: '', warn: `"${v}" is not yes/no; left empty` }
}

// Find the header row: the first row whose cells include every token in `must`.
export function findHeaderRow(rows, must, maxScan = 15) {
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
    const cells = (rows[i] || []).map(norm)
    if (must.every((t) => cells.some((c) => c === t || c.startsWith(t)))) return i
  }
  return -1
}

// Index of the first header cell matching any of the tests (string = startsWith on normalised text).
export function findCol(header, tests, taken = new Set()) {
  const cells = header.map(norm)
  for (const t of tests) {
    for (let i = 0; i < cells.length; i++) {
      if (taken.has(i) || !cells[i]) continue
      if (typeof t === 'function' ? t(cells[i]) : cells[i] === t || cells[i].startsWith(t)) return i
    }
  }
  return -1
}

export const monthOf = (iso) => (iso ? iso.slice(0, 7) : '')
