// Shared look and safeguards for the downloadable workbooks (BSF and FFAA).

export const GREEN = 'FF0A7858'
export const GREEN_LIGHT = 'FFE7F2EE'
export const ORANGE_LIGHT = 'FFFFF4D9'
export const GREY = 'FF6B6B6B'
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export const utc = (y, m, d) => new Date(Date.UTC(y, m, d))
export const colLetter = (i) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)))
const thin = { style: 'thin', color: { argb: 'FFD9D4C7' } }
export const border = { top: thin, left: thin, bottom: thin, right: thin }
export const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })

export function monthInfo(month) {
  const [y, m] = month.split('-').map(Number)
  const last = utc(y, m, 0)
  const mm = String(m).padStart(2, '0')
  return {
    y, m, mm,
    first: utc(y, m - 1, 1),
    last,
    days: last.getUTCDate(),
    name: `${MONTH_NAMES[m - 1]} ${y}`,
    short: MONTH_NAMES[m - 1].slice(0, 3).toUpperCase(),
    dateTip: `Dates: DD/MM/YYYY, ${MONTH_NAMES[m - 1]} ${y} only. If Excel refuses a correct date, type it as ${y}-${mm}-03 (year-month-day), which every computer reads the same way.`,
  }
}

export function titleRows(ws, title, tip, width) {
  ws.mergeCells(1, 1, 1, width)
  const t = ws.getCell(1, 1)
  t.value = title
  t.font = { bold: true, size: 14, color: { argb: GREEN } }
  ws.getRow(1).height = 24
  ws.mergeCells(2, 1, 2, width)
  const n = ws.getCell(2, 1)
  n.value = tip
  n.font = { italic: true, size: 9, color: { argb: GREY } }
}

export function styleHeader(c) {
  c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  c.fill = fill(GREEN)
  c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  c.border = border
}

export function headerRow(ws, headers, rowNo = 3) {
  const row = ws.getRow(rowNo)
  headers.forEach((h, i) => {
    const c = row.getCell(i + 1)
    c.value = h
    styleHeader(c)
  })
  row.height = 30
}

// "Read me" tab: [text, font?] lines.
export function readMe(wb, lines) {
  const me = wb.addWorksheet('Read me', { properties: { tabColor: { argb: GREEN } } })
  me.getColumn(1).width = 115
  lines.forEach(([text, font], i) => {
    const c = me.getCell(i + 1, 1)
    c.value = text
    if (font) c.font = font
  })
  return me
}

// Hidden "Lists" tab feeding the dropdowns. cols: { A: [heading, values, extraFormulas?] }.
// Returns the last filled row of each column.
export function listsSheet(wb, cols) {
  const L = wb.addWorksheet('Lists', { state: 'hidden' })
  const end = {}
  for (const [col, [head, values, formulas = []]] of Object.entries(cols)) {
    L.getCell(`${col}1`).value = head
    const all = [...values.map((v) => ({ v })), ...formulas.map((f) => ({ f }))]
    all.forEach((x, i) => (L.getCell(`${col}${i + 2}`).value = x.f ? { formula: x.f } : x.v))
    end[col] = Math.max(all.length + 1, 2)
  }
  return end
}

// Validation and number format for one column of a log tab.
// kind: date (in the month), date-any, num, int, pct, time, text, yn, list:<col> (warning), pick:<col> (must be in list)
export function columnRules(ws, { col, header, kind, from, to, mi, listEnd }) {
  const range = `${col}${from}:${col}${to}`
  const v = (rule) => ws.dataValidations.add(range, { allowBlank: true, showErrorMessage: true, showInputMessage: true, ...rule })
  if (kind === 'date' || kind === 'date-any') {
    for (let r = from; r <= to; r++) ws.getCell(`${col}${r}`).numFmt = 'dd/mm/yyyy'
    if (kind === 'date')
      v({
        type: 'date', operator: 'between', formulae: [mi.first, mi.last],
        errorStyle: 'stop', errorTitle: `Date must be in ${mi.name}`,
        error: `Type the date as DD/MM/YYYY, e.g. 03/${mi.mm}/${mi.y}. If this is a correct ${mi.name} date, your computer reads dates as month/day: type it as ${mi.y}-${mi.mm}-03 instead.`,
        promptTitle: header, prompt: `DD/MM/YYYY, ${mi.name} only`,
      })
    else v({ type: 'date', operator: 'greaterThan', formulae: [utc(2020, 0, 1)], errorStyle: 'stop', errorTitle: 'Not a date', error: 'Type the date as DD/MM/YYYY.' })
  } else if (kind === 'num' || kind === 'int') {
    v({ type: kind === 'int' ? 'whole' : 'decimal', operator: 'greaterThanOrEqual', formulae: [0], errorStyle: 'stop', errorTitle: kind === 'int' ? 'Whole number needed' : 'Number needed', error: `${header}: type a ${kind === 'int' ? 'whole ' : ''}number (0 or more), without units.` })
  } else if (kind === 'pct') {
    v({ type: 'decimal', operator: 'between', formulae: [0, 100], errorStyle: 'stop', errorTitle: 'Percentage needed', error: `${header}: type a number from 0 to 100, without the % sign.` })
  } else if (kind === 'time') {
    for (let r = from; r <= to; r++) ws.getCell(`${col}${r}`).numFmt = 'hh:mm'
  } else if (kind === 'yn') {
    v({ type: 'list', formulae: ['"Y,N"'], errorStyle: 'stop', errorTitle: 'Y or N', error: 'Type Y (accepted) or N (refused).' })
  } else if (kind.startsWith('list:') || kind.startsWith('pick:')) {
    const lc = kind.slice(5)
    const strict = kind.startsWith('pick:')
    v({
      type: 'list', formulae: [`Lists!$${lc}$2:$${lc}$${listEnd[lc]}`],
      errorStyle: strict ? 'stop' : 'warning',
      errorTitle: 'Not in the list',
      error: strict ? `Pick "${header}" from the list.` : `"${header}" is not in the list. Keep it only if it really is new (check the spelling first).`,
    })
  }
}

export const downloadName = (prefix, month) => {
  const { m, y } = monthInfo(month)
  return `${prefix}_${MONTH_NAMES[m - 1]}_${y}.xlsx`
}
