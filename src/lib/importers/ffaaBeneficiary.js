// Importer for the "FFAA Beneficiary Weekly Record": one tab per month,
// a row per programme, and 5 week blocks of TOTAL | Agency | Agency # | School | Direct.
import { isBlank, norm, text, toNumber } from './clean.js'

const MONTH_WORDS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }

export function listBeneficiarySheets(names) {
  return names
    .map((name) => ({ name, monthNumber: MONTH_WORDS[norm(name).slice(0, 3)] || null }))
    .filter((s) => s.monthNumber)
}

const pad = (n) => String(n).padStart(2, '0')

function daysInMonth(month) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function parseFfaaBeneficiary(sheets, { month, sheetNames }) {
  const items = []
  const used = []
  const skipped = []
  const known = listBeneficiarySheets(Object.keys(sheets))

  for (const name of Object.keys(sheets)) {
    if (!known.find((k) => k.name === name)) {
      skipped.push({ sheet: name, reason: /report/i.test(name) ? 'Year-end report is calculated by the app' : 'Not a month tab' })
      continue
    }
    if (sheetNames && !sheetNames.includes(name)) continue
    const rows = sheets[name]

    // The sub-header row has TOTAL / Agency / Agency # / School / Direct repeated per week.
    const sub = rows.findIndex((r) => (r || []).filter((c) => norm(c) === 'total').length >= 2 && (r || []).some((c) => norm(c) === 'school'))
    if (sub < 1) {
      skipped.push({ sheet: name, reason: 'Could not find the week columns' })
      continue
    }
    const labelsRow = rows[sub - 1] || []
    const subRow = rows[sub]
    const labels = labelsRow.map((c, i) => ({ c, i })).filter(({ c }) => !isBlank(c) && /week|month/i.test(String(c)))
    const blockStarts = subRow.map((c, i) => (norm(c) === 'total' ? i : -1)).filter((i) => i >= 0)

    const weeks = []
    blockStarts.forEach((start, k) => {
      const label = labels[k] ? String(labels[k].c) : ''
      if (/month/i.test(label)) return
      const end = blockStarts[k + 1] ?? subRow.length
      const colsIn = (name) => {
        for (let i = start + 1; i < end; i++) if (norm(subRow[i]) === name) return i
        return -1
      }
      weeks.push({ index: weeks.length, label, agency: colsIn('agency #'), school: colsIn('school'), direct: colsIn('direct') })
    })
    if (!weeks.length) {
      skipped.push({ sheet: name, reason: 'No week columns found' })
      continue
    }
    used.push(name)

    const last = daysInMonth(month)
    for (const w of weeks) {
      const m = w.label.match(/\(\s*(\d{1,2})/)
      let day = m ? Number(m[1]) : null
      w.warn = null
      if (!day || day > last) {
        day = Math.min(1 + 7 * w.index, last)
        w.warn = `Week label "${w.label}" has no start day; used day ${day}`
      }
      w.date = `${month}-${pad(day)}`
    }

    for (let r = sub + 1; r < rows.length; r++) {
      const row = rows[r] || []
      const programme = text(row[0])
      if (norm(programme).startsWith('total')) break
      if (!programme) continue
      for (const w of weeks) {
        for (const [channel, idx, note] of [
          ['agency', w.agency, null],
          ['school', w.school, null],
          ['direct', w.direct, null],
        ]) {
          if (idx < 0 || isBlank(row[idx])) continue
          const n = toNumber(row[idx])
          if (n.value === '' || Number(n.value) === 0) continue
          const item = {
            typeKey: 'people',
            sheet: name,
            row: r + 1,
            col: idx + 1,
            values: { week_start: w.date, channel, people_count: n.value, count_type: 'visits', remarks: [`Week ${w.index + 1}`, note].filter(Boolean).join(' · ') },
            refNames: { programme_id: programme },
            warnings: [],
            errors: [],
          }
          if (w.warn) item.warnings.push(w.warn)
          if (n.warn) item.warnings.push(n.warn)
          if (!Number.isInteger(Number(n.value))) item.errors.push(`People count ${n.value} is not a whole number`)
          items.push(item)
        }
      }
    }
  }
  return { items, used, skipped }
}
