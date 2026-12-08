// The two FFAA workbooks, generated for one month:
//   * Inventory: <MON> DONATED and <MON> PURCHASED tabs (food received) + a locked <MON> DASHBOARD
//   * Beneficiary Weekly Record: one month tab, a row per programme, a block of columns per week
// Laid out the way the importers (ffaaInventory.js, ffaaBeneficiary.js) read them, with the same
// safeguards as the BSF workbook: dates only in the month, totals by formula, dropdowns, numbers ≥ 0.
import { GREEN_LIGHT, GREY, border, colLetter, columnRules, downloadName, fill, headerRow, listsSheet, monthInfo, readMe, styleHeader, titleRows, utc } from './common.js'

const ORG = 'FOOD FOR ALL AFRICA'
const FIRST = 4
const LAST = 203 // 200 rows per tab
const TOTAL_ROW = LAST + 1
const DEFAULT_UNITS = ['kg', 'bag', 'box', 'carton', 'pack', 'bottle', 'tin', 'piece', 'litre', 'sachet', 'crate']

const uniq = (a) => [...new Set((a || []).map((x) => String(x ?? '').trim()).filter(Boolean))]

// ---------------------------------------------------------------- inventory
// [header, kind, width]; headers chosen so ffaaInventory.js finds each column unambiguously.
const DONATED = [
  ['Date of Donation', 'date', 13], ['Name of Donor', 'list:A', 24], ['Sector', 'pick:C', 22], ['Product', 'list:D', 26], ['Category', 'pick:E', 22],
  ['Quantity', 'num', 10], ['Unit', 'list:F', 10], ['Weight per Unit (kg)', 'num', 13], ['Total Weight (kg)', 'formula', 13], ['Estimated Value (GHS)', 'num', 14], ['Best Before / Expiry', 'date-any', 14],
]
const PURCHASED = [
  ['Date of Purchase', 'date', 13], ['Supplier', 'list:B', 24], ['Product', 'list:D', 26], ['Category', 'pick:E', 22],
  ['Quantity', 'num', 10], ['Unit', 'list:F', 10], ['Weight per Unit (kg)', 'num', 13], ['Total Weight (kg)', 'formula', 13], ['Unit Price (GHS)', 'num', 12], ['Total Price (GHS)', 'formula', 13], ['Best Before / Expiry', 'date-any', 14],
]

// Food going out. Headers chosen so ffaaInventory.js (parseIssued) finds each column unambiguously.
const ISSUED = [
  ['Date Issued', 'date', 13], ['Product', 'list:D', 26], ['Quantity', 'num', 10], ['Unit', 'list:F', 10], ['Weight per Unit (kg)', 'num', 13], ['Total Weight (kg)', 'formula', 13],
  ['Reason', 'pick:H', 15], ['Programme', 'list:G', 24], ['Given To (Agency / School)', 'list:I', 26], ['Recipient Type', 'pick:J', 13], ['Remarks', 'text', 24],
]
export const ISSUE_REASONS = ['Distributed', 'Spoiled / expired', 'Transferred', 'Other']

function receiptTab(wb, { name, title, cols, mi, listEnd, sample, tip }) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 3 }] })
  titleRows(ws, `${ORG} - ${title} - ${mi.name.toUpperCase()}`, `${tip || 'One row per product received.'} Fill Quantity and Weight per Unit (kg); the weight column after them is worked out for you. ${mi.dateTip}`, cols.length)
  headerRow(ws, cols.map((c) => c[0]))
  const at = (h) => colLetter(cols.findIndex((c) => c[0] === h))
  const Q = at('Quantity'), W = at('Weight per Unit (kg)'), T = at('Total Weight (kg)'), D = colLetter(0), E = at('Best Before / Expiry')
  cols.forEach(([header, kind, width], i) => {
    const col = colLetter(i)
    ws.getColumn(i + 1).width = width
    if (kind !== 'formula') columnRules(ws, { col, header, kind, from: FIRST, to: LAST, mi, listEnd })
  })
  for (let r = FIRST; r <= LAST; r++) {
    ws.getCell(`${T}${r}`).value = { formula: `IF(OR(${Q}${r}="",${W}${r}=""),"",${Q}${r}*${W}${r})` }
    ws.getCell(`${T}${r}`).fill = fill(GREEN_LIGHT)
    if (cols.some((c) => c[0] === 'Total Price (GHS)')) {
      const P = at('Unit Price (GHS)'), TP = at('Total Price (GHS)')
      ws.getCell(`${TP}${r}`).value = { formula: `IF(OR(${Q}${r}="",${P}${r}=""),"",${Q}${r}*${P}${r})` }
      ws.getCell(`${TP}${r}`).fill = fill(GREEN_LIGHT)
    }
    for (let i = 0; i < cols.length; i++) ws.getCell(r, i + 1).border = border
  }
  // Expiry must not be before the date received (warning: it can happen with short-dated donations).
  if (cols.some((c) => c[0] === 'Best Before / Expiry')) ws.dataValidations.add(`${E}${FIRST}:${E}${LAST}`, {
    type: 'custom', allowBlank: true, showErrorMessage: true, formulae: [`OR(${E}${FIRST}="",${E}${FIRST}>=${D}${FIRST})`],
    errorStyle: 'warning', errorTitle: 'Expiry before the date received', error: 'This expiry / best-before date is before the date the food came in. Keep it only if that is really what the label says.',
  })
  // TOTAL row (the dashboard's workbook check compares it with the rows above).
  const tot = ws.getRow(TOTAL_ROW)
  tot.getCell(1).value = 'TOTAL'
  cols.forEach(([h], i) => {
    if (['Quantity', 'Total Weight (kg)', 'Estimated Value (GHS)', 'Total Price (GHS)'].includes(h)) tot.getCell(i + 1).value = { formula: `SUM(${colLetter(i)}${FIRST}:${colLetter(i)}${LAST})` }
    tot.getCell(i + 1).font = { bold: true }
    tot.getCell(i + 1).fill = fill(GREEN_LIGHT)
    tot.getCell(i + 1).border = border
  })
  ;(sample || []).forEach((vals, j) => vals.forEach((val, i) => val != null && (ws.getCell(FIRST + j, i + 1).value = val)))
  return ws
}

// options: { month, lists: { donors, suppliers, sectors, products, categories, units }, sample: { donated: [[...]], purchased: [[...]] } }
export function buildFfaaInventoryTemplate(ExcelJS, { month, lists = {}, sample = {} }) {
  const mi = monthInfo(month)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Okumkom Data Dashboard'
  wb.created = new Date()
  const D = `${mi.short} DONATED`
  const P = `${mi.short} PURCHASED`
  const I = `${mi.short} ISSUED`

  readMe(wb, [
    [`${ORG} - FOOD RECEIVED (INVENTORY) - ${mi.name.toUpperCase()}`, { bold: true, size: 14, color: { argb: 'FF0A7858' } }],
    [''],
    ['How to fill it in', { bold: true }],
    [`1. Donations go on "${D}", purchases on "${P}": one row per product, on the day it comes in.`],
    [`   Food going out (given to agencies, schools or people, spoiled, transferred) goes on "${I}": one row per product, on the day it leaves.`],
    [`2. Dates must be in ${mi.name}. Excel refuses other dates, which catches dates with the day and month swapped.`],
    [`   Tip: if Excel refuses a correct date, type it as ${mi.y}-${mi.mm}-03 (year-month-day).`],
    ['3. Fill Quantity and Weight per Unit (kg): Total Weight is worked out for you. If only the total weight is known, type it over the formula and leave Weight per Unit empty.'],
    ['4. Pick donors, suppliers and products from the dropdowns (a new one can be typed: Excel asks you to confirm). Sector and Category must come from their lists.'],
    ['5. Best Before / Expiry: the full date on the label (DD/MM/YYYY). Excel warns if it is before the date received.'],
    [`   On "${I}", pick the Reason, the Programme and who it was given to; Recipient Type is Agency (prisons, orphanages …) or School.`],
    [`6. Don't add rows below the TOTAL row, and don't rename the tabs or the column headers: the dashboard reads them by name. "${mi.short} DASHBOARD" fills itself in.`],
    [''],
    ['At the end of the month', { bold: true }],
    [`Upload this file on the dashboard: Import > Inventory workbook, with ${mi.name} picked (all three tabs ticked).`],
    ['The import preview checks stock: it warns when a row gives out more of a product than is in stock on that date.'],
  ])

  const listEnd = listsSheet(wb, {
    A: ['Donors', uniq(lists.donors)],
    B: ['Suppliers', uniq(lists.suppliers)],
    C: ['Sectors', uniq(lists.sectors)],
    D: ['Products', uniq(lists.products)],
    E: ['Categories', uniq(lists.categories)],
    F: ['Units', uniq([...DEFAULT_UNITS, ...(lists.units || [])])],
    G: ['Programmes', uniq(lists.programmes)],
    H: ['Reasons', ISSUE_REASONS],
    I: ['Agencies and schools', uniq(lists.recipients)],
    J: ['Recipient types', ['Agency', 'School']],
  })

  receiptTab(wb, { name: D, title: 'DONATED FOOD', cols: DONATED, mi, listEnd, sample: sample.donated })
  receiptTab(wb, { name: P, title: 'PURCHASED FOOD', cols: PURCHASED, mi, listEnd, sample: sample.purchased })
  receiptTab(wb, { name: I, title: 'FOOD GIVEN OUT', cols: ISSUED, mi, listEnd, sample: sample.issued, tip: 'One row per product given out, spoiled or transferred.' })

  // Dashboard: totals and kg per category, all formulas, locked.
  const ds = wb.addWorksheet(`${mi.short} DASHBOARD`)
  titleRows(ds, `${ORG} - FOOD RECEIVED - ${mi.name.toUpperCase()}`, 'Calculated from the DONATED and PURCHASED tabs; locked.', 4)
  ds.getColumn(1).width = 34
  ;[2, 3, 4].forEach((c) => (ds.getColumn(c).width = 16))
  const r = (tab, col) => `'${tab}'!$${col}$${FIRST}:$${col}$${LAST}`
  const totals = [
    ['Donated food (kg)', `'${D}'!I${TOTAL_ROW}`],
    ['Donated food, estimated value (GHS)', `'${D}'!J${TOTAL_ROW}`],
    ['Purchased food (kg)', `'${P}'!H${TOTAL_ROW}`],
    ['Purchased food, total price (GHS)', `'${P}'!J${TOTAL_ROW}`],
    ['All food received (kg)', `B4+B6`],
    ['Food given out (kg)', `'${I}'!F${TOTAL_ROW}`],
    ['Received minus given out (kg)', `B8-B9`],
  ]
  totals.forEach(([label, f], i) => {
    ds.getCell(`A${4 + i}`).value = label
    ds.getCell(`B${4 + i}`).value = { formula: f }
    ds.getCell(`B${4 + i}`).numFmt = '#,##0.00'
    ;['A', 'B'].forEach((c) => (ds.getCell(`${c}${4 + i}`).border = border))
    ds.getCell(`A${4 + i}`).fill = fill(GREEN_LIGHT)
  })
  const top = 13
  ;['Category', 'Donated (kg)', 'Purchased (kg)', 'Total (kg)'].forEach((h, i) => styleHeader(Object.assign(ds.getCell(top, i + 1), { value: h })))
  uniq(lists.categories).forEach((cat, i) => {
    const row = top + 1 + i
    ds.getCell(`A${row}`).value = cat
    ds.getCell(`B${row}`).value = { formula: `SUMIFS(${r(D, 'I')},${r(D, 'E')},A${row})` }
    ds.getCell(`C${row}`).value = { formula: `SUMIFS(${r(P, 'H')},${r(P, 'D')},A${row})` }
    ds.getCell(`D${row}`).value = { formula: `B${row}+C${row}` }
    ;['A', 'B', 'C', 'D'].forEach((c) => {
      ds.getCell(`${c}${row}`).border = border
      if (c !== 'A') ds.getCell(`${c}${row}`).numFmt = '#,##0.00'
    })
  })
  ds.protect('', { selectLockedCells: true, selectUnlockedCells: true })
  return wb
}

// ---------------------------------------------------------------- beneficiary
// Week blocks: Monday to Sunday. Days before the first Monday join week 1 (or make their own
// week if there are 4 or more); a short last week (under 4 days) joins the week before.
// The number after "(" in each label is the week's start day: the importer dates the week by it.
export function beneficiaryWeeks(month) {
  const { y, m, days, short } = monthInfo(month)
  const dow = (d) => (utc(y, m - 1, d).getUTCDay() + 6) % 7 // 0 = Monday
  const mondays = []
  for (let d = 1; d <= days; d++) if (dow(d) === 0) mondays.push(d)
  const blocks = mondays.map((d) => ({ start: d, from: d, end: Math.min(d + 6, days) }))
  const leading = mondays[0] - 1
  if (leading >= 4) blocks.unshift({ start: 1, from: 1, end: leading })
  else if (leading > 0) blocks[0].from = 1
  const lastB = blocks[blocks.length - 1]
  if (blocks.length > 1 && lastB.end - lastB.start + 1 < 4) {
    blocks[blocks.length - 2].end = lastB.end
    blocks.pop()
  }
  const mon = short.charAt(0) + short.slice(1).toLowerCase()
  return blocks.map((b, i) => ({
    ...b,
    label: `Week ${i + 1} (${b.start} – ${b.end} ${mon}${b.from < b.start ? `, incl. ${b.from === b.start - 1 ? b.from : `${b.from}–${b.start - 1}`} ${mon}` : ''})`,
  }))
}

const BLOCK = ['TOTAL', 'Agency', 'Agency #', 'School', 'Direct']

// options: { month, lists: { programmes }, sample: { [programme]: [[agency#, school, direct] per week] } }
export function buildFfaaBeneficiaryTemplate(ExcelJS, { month, lists = {}, sample = {} }) {
  const mi = monthInfo(month)
  const weeks = beneficiaryWeeks(month)
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Okumkom Data Dashboard'
  wb.created = new Date()
  const tab = `${mi.short} ${mi.y}`

  readMe(wb, [
    [`${ORG} - BENEFICIARY WEEKLY RECORD - ${mi.name.toUpperCase()}`, { bold: true, size: 14, color: { argb: 'FF0A7858' } }],
    [''],
    ['How to fill it in', { bold: true }],
    [`1. On the "${tab}" tab, one row per programme. Each week has its own block of columns: ${weeks.map((w) => w.label).join('; ')}.`],
    ['2. Agency #: people served through agencies (prisons, orphanages and so on). School: people served through schools. Direct: people served directly.'],
    ['   Agency: free notes for yourself (e.g. which agencies); the dashboard does not read it.'],
    ['3. Whole numbers only. TOTAL columns, the Month total block and the TOTAL row fill themselves in and are locked.'],
    ['4. A programme that is not in the list can be added in an empty row: Excel asks you to confirm the new name.'],
    ['5. Counts are visits: the same person counted in two weeks counts twice.'],
    [''],
    ['At the end of the month', { bold: true }],
    [`Upload this file on the dashboard: Import > Beneficiary Weekly Record, with ${mi.name} picked.`],
  ])

  const programmes = uniq(lists.programmes)
  const listEnd = listsSheet(wb, { A: ['Programmes', programmes] })

  const ws = wb.addWorksheet(tab, { views: [{ state: 'frozen', xSplit: 1, ySplit: 4 }] })
  const width = 1 + weeks.length * BLOCK.length + 4
  titleRows(ws, `${ORG} - BENEFICIARY WEEKLY RECORD - ${mi.name.toUpperCase()}`, 'Whole numbers of people per programme and week. TOTAL columns and rows are calculated and locked.', width)
  ws.getColumn(1).width = 30
  const firstRow = 5
  const rows = Math.max(programmes.length + 8, 15)
  const lastRow = firstRow + rows - 1
  const totalRow = lastRow + 1

  // Header rows 3 (week labels) and 4 (TOTAL | Agency | Agency # | School | Direct)
  styleHeader(Object.assign(ws.getCell(4, 1), { value: 'Programme' }))
  styleHeader(ws.getCell(3, 1))
  const colOf = {} // week index -> { total, agency, agencyN, school, direct } column letters
  weeks.forEach((w, k) => {
    const start = 2 + k * BLOCK.length
    ws.mergeCells(3, start, 3, start + BLOCK.length - 1)
    styleHeader(Object.assign(ws.getCell(3, start), { value: w.label }))
    BLOCK.forEach((h, j) => {
      styleHeader(Object.assign(ws.getCell(4, start + j), { value: h }))
      ws.getColumn(start + j).width = h === 'Agency' ? 12 : 9
    })
    const L = (j) => colLetter(start - 1 + j)
    colOf[k] = { total: L(0), agency: L(1), agencyN: L(2), school: L(3), direct: L(4) }
  })
  const mStart = 2 + weeks.length * BLOCK.length
  ws.mergeCells(3, mStart, 3, mStart + 3)
  styleHeader(Object.assign(ws.getCell(3, mStart), { value: 'Month total' }))
  ;['TOTAL', 'Agency #', 'School', 'Direct'].forEach((h, j) => {
    styleHeader(Object.assign(ws.getCell(4, mStart + j), { value: h }))
    ws.getColumn(mStart + j).width = 10
  })
  const M = (j) => colLetter(mStart - 1 + j)
  ws.getRow(3).height = 30

  // Body
  for (let r = firstRow; r <= lastRow; r++) {
    const name = programmes[r - firstRow]
    const a = ws.getCell(`A${r}`)
    if (name) a.value = name
    a.protection = { locked: false }
    a.border = border
    weeks.forEach((w, k) => {
      const c = colOf[k]
      ws.getCell(`${c.total}${r}`).value = { formula: `IF(COUNT(${c.agencyN}${r}:${c.direct}${r})=0,"",SUM(${c.agencyN}${r}:${c.direct}${r}))` }
      ws.getCell(`${c.total}${r}`).fill = fill(GREEN_LIGHT)
      ;[c.agency, c.agencyN, c.school, c.direct].forEach((L) => (ws.getCell(`${L}${r}`).protection = { locked: false }))
      ;[c.total, c.agency, c.agencyN, c.school, c.direct].forEach((L) => (ws.getCell(`${L}${r}`).border = border))
    })
    const sumOf = (key) => weeks.map((_, k) => `${colOf[k][key]}${r}`).join(',')
    ws.getCell(`${M(1)}${r}`).value = { formula: `SUM(${sumOf('agencyN')})` }
    ws.getCell(`${M(2)}${r}`).value = { formula: `SUM(${sumOf('school')})` }
    ws.getCell(`${M(3)}${r}`).value = { formula: `SUM(${sumOf('direct')})` }
    ws.getCell(`${M(0)}${r}`).value = { formula: `SUM(${M(1)}${r}:${M(3)}${r})` }
    for (let j = 0; j < 4; j++) {
      ws.getCell(`${M(j)}${r}`).fill = fill(GREEN_LIGHT)
      ws.getCell(`${M(j)}${r}`).border = border
    }
  }
  // Validation: programme from the list (new allowed), whole numbers ≥ 0 for the counts.
  columnRules(ws, { col: 'A', header: 'Programme', kind: 'list:A', from: firstRow, to: lastRow, mi, listEnd })
  weeks.forEach((_, k) => {
    const c = colOf[k]
    for (const L of [c.agencyN, c.school, c.direct]) columnRules(ws, { col: L, header: ws.getCell(`${L}4`).value, kind: 'int', from: firstRow, to: lastRow, mi, listEnd })
  })

  // TOTAL row
  const tot = ws.getRow(totalRow)
  tot.getCell(1).value = 'TOTAL'
  for (let i = 2; i < mStart + 4; i++) {
    const L = colLetter(i - 1)
    if (ws.getCell(`${L}4`).value !== 'Agency') tot.getCell(i).value = { formula: `SUM(${L}${firstRow}:${L}${lastRow})` }
  }
  for (let i = 1; i < mStart + 4; i++) {
    tot.getCell(i).font = { bold: true }
    tot.getCell(i).fill = fill(GREEN_LIGHT)
    tot.getCell(i).border = border
  }
  const note = ws.getCell(`A${totalRow + 2}`)
  note.value = 'Counts are visits, not unique people.'
  note.font = { italic: true, size: 9, color: { argb: GREY } }

  // Test data: { programme: [[agency#, school, direct], ...per week] }
  for (const [prog, perWeek] of Object.entries(sample)) {
    let r = firstRow + programmes.indexOf(prog)
    if (programmes.indexOf(prog) < 0) {
      r = firstRow + programmes.length
      ws.getCell(`A${r}`).value = prog
    }
    perWeek.forEach((vals, k) => vals && ['agencyN', 'school', 'direct'].forEach((key, j) => vals[j] != null && (ws.getCell(`${colOf[k][key]}${r}`).value = vals[j])))
  }

  ws.protect('', { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true })
  return wb
}

export const inventoryFileName = (month) => downloadName('FFAA_Inventory', month)
export const beneficiaryFileName = (month) => downloadName('FFAA_Beneficiaries', month)
