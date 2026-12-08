// The BSF monthly workbook, generated for one month.
//
// Same tabs, titles and column headers as the farm's own workbook, so the importer reads it
// unchanged, plus the safeguards the November 2026 review showed were missing:
//   * Date columns only accept dates inside the month, shown as DD/MM/YYYY. A date typed with
//     day and month swapped (3 Nov read as 11 March) is refused instead of silently saved.
//   * Daily Summary and Monthly Summary are formulas that add up the log tabs, and are locked,
//     so they can't drift from the logs by hand-typing.
//   * Dropdowns for batch IDs, feed types, suppliers, areas, quality and Y/N.
//   * Quantities must be numbers ≥ 0; percentages 0–100.
//
// ExcelJS is passed in, so the browser can load it only when someone downloads a template.

import { GREEN, GREEN_LIGHT, ORANGE_LIGHT, GREY, border, colLetter, columnRules, downloadName, fill, headerRow, listsSheet, monthInfo, readMe, titleRows, utc } from './common.js'

const FIRST = 4 // first data row (row 1 title, row 2 tip, row 3 headers)
const LAST = 103 // last data row in the log tabs (100 rows)

// Column kinds: date, num (≥ 0), pct (0–100), int (≥ 0), time, text,
// list:<Lists column letter> (dropdown, other values allowed after a warning), yn (Y or N only)
const LOGS = [
  {
    name: 'Egg Collection',
    title: 'EGG COLLECTION LOG',
    cols: [
      ['Date', 'date', 12], ['Cage ID', 'text', 10], ['Time Collected', 'time', 12], ['No. of Clutches', 'int', 14],
      ['Weight (g)', 'num', 12], ['Condition', 'list:E', 13], ['Transferred To', 'text', 14], ['Remarks', 'text', 24],
    ],
  },
  {
    name: 'Incubation',
    title: 'INCUBATION & HATCHING LOG',
    tip: 'Batch ID format: LC-YYYYMMDD-NNN (start date, then a number), e.g. LC-20261103-512.',
    cols: [
      ['Batch ID', 'text', 18], ['Start Date', 'date', 12], ['Egg Source', 'text', 13], ['Initial Weight (g)', 'num', 14],
      ['Temp (°C)', 'num', 10], ['Humidity (%)', 'pct', 12], ['Hatch Date', 'date-any', 13], ['Hatch Rate (%)', 'pct', 13], ['Remarks', 'text', 29],
    ],
  },
  {
    name: 'Larvae Rearing',
    title: 'LARVAE REARING LOG',
    tip: 'One row per feeding. Pick the batch from the list (it includes the batches on the Incubation tab).',
    cols: [
      ['Date', 'date', 12], ['Tray ID', 'text', 11], ['Batch ID', 'list:A', 18], ['Day of Rearing', 'int', 14], ['Feed Type', 'list:B', 13],
      ['Feed Qty (kg)', 'num', 13], ['Temp (°C)', 'num', 10], ['Humidity (%)', 'pct', 12], ['Larvae Condition', 'list:E', 15], ['Est. Weight (kg)', 'num', 14], ['Remarks', 'text', 34],
    ],
  },
  {
    name: 'Harvesting',
    title: 'HARVESTING LOG',
    tip: 'One row per harvest, with both larvae and frass weights.',
    cols: [
      ['Date', 'date', 12], ['Batch ID', 'list:A', 18], ['Rearing Days', 'int', 12], ['Larvae (kg)', 'num', 13], ['Frass (kg)', 'num', 13],
      ['Residue (kg)', 'num', 13], ['Larvae Quality', 'list:E', 14], ['Frass Quality', 'list:E', 13], ['Storage Location', 'text', 16], ['Remarks', 'text', 24],
    ],
  },
  {
    name: 'Frass Processing',
    title: 'FRASS PROCESSING LOG',
    cols: [
      ['Date', 'date', 12], ['Batch ID', 'list:A', 18], ['Raw Frass (kg)', 'num', 14], ['Dried Frass (kg)', 'num', 14], ['Moisture (%)', 'pct', 12],
      ['Packaged (kg)', 'num', 14], ['No. of Bags', 'int', 12], ['Storage Location', 'text', 16], ['Remarks', 'text', 20],
    ],
  },
  {
    name: 'Waste Input',
    title: 'ORGANIC WASTE INPUT LOG',
    cols: [
      ['Date', 'date', 12], ['Supplier', 'list:C', 22], ['Waste Type', 'list:F', 15], ['Quantity (kg)', 'num', 14], ['Quality', 'list:E', 12],
      ['Contaminants', 'text', 14], ['Accepted (Y/N)', 'yn', 13], ['Payment (GHS)', 'num', 13], ['Remarks', 'text', 20],
    ],
  },
  {
    name: 'Environment',
    title: 'ENVIRONMENTAL MONITORING LOG',
    cols: [
      ['Date', 'date', 12], ['Time', 'time', 10], ['Area', 'list:D', 16], ['Temp (°C)', 'num', 10], ['Humidity (%)', 'pct', 12],
      ['Ventilation', 'text', 13], ['Pest Observed', 'text', 14], ['Action Taken', 'text', 20], ['Recorded By', 'text', 16],
    ],
  },
]


// options: { month: 'YYYY-MM', lists: { batches, feedTypes, suppliers, areas, wasteTypes }, sample: { tabName: [[...row values]] } }
export function buildBsfTemplate(ExcelJS, { month, lists = {}, sample = {} }) {
  const mi = monthInfo(month)
  const { y, m, days, dateTip } = mi
  const monthName = mi.name

  const wb = new ExcelJS.Workbook()
  wb.creator = 'Okumkom Data Dashboard'
  wb.created = new Date()

  // ---- Read me
  readMe(wb, [
    [`OKUMKOM BIODIGITAL BSF FARM - ${monthName.toUpperCase()} WORKBOOK`, { bold: true, size: 14, color: { argb: GREEN } }],
    [''],
    ['How to fill it in', { bold: true }],
    ['1. Write each event on its own row in the log tabs (Egg Collection … Environment), on the day it happens.'],
    [`2. Dates must be in ${monthName}. Excel refuses other dates, which catches dates with the day and month swapped.`],
    [`   Tip: if Excel refuses a correct date, type it as ${y}-${String(m).padStart(2, '0')}-03 (year-month-day).`],
    ['3. Pick batch IDs, feed types, suppliers and areas from the dropdowns. A new one can be typed: Excel asks you to confirm it.'],
    ['4. Daily Summary and Monthly Summary fill themselves in from the logs. They are locked, so don\'t type in them'],
    ['   (except Sales, Revenue and Notes on the Daily Summary).'],
    ['5. Don\'t add TOTAL rows to the log tabs, and don\'t rename the tabs or the column headers: the dashboard reads them by name.'],
    [''],
    ['At the end of the month', { bold: true }],
    [`Upload this file on the dashboard: Import > Monthly production file, with ${monthName} picked. The Workbook check there should show no differences.`],
  ])

  // ---- Lists (hidden): sources of the dropdowns
  // Batches written on this workbook's Incubation tab are added to the batch list automatically.
  const incubation = []
  for (let r = FIRST; r <= LAST; r++) incubation.push(`IF(Incubation!A${r}="","",Incubation!A${r})`)
  const listEnd = listsSheet(wb, {
    A: ['Batch IDs', [...new Set(lists.batches || [])], incubation],
    B: ['Feed types', [...new Set(['Mixed', ...(lists.feedTypes || [])])]],
    C: ['Suppliers', [...new Set(lists.suppliers || [])]],
    D: ['Areas', [...new Set(lists.areas || [])]],
    E: ['Quality', ['Good', 'Fair', 'Poor']],
    F: ['Waste types', [...new Set(lists.wasteTypes || [])]],
  })

  // ---- Log tabs
  for (const spec of LOGS) {
    const ws = wb.addWorksheet(spec.name, { views: [{ state: 'frozen', ySplit: 3 }] })
    titleRows(ws, `OKUMKOM BIODIGITAL BSF FARM - ${spec.title}`, spec.tip ? `${spec.tip} ${dateTip}` : dateTip, spec.cols.length)
    headerRow(ws, spec.cols.map((c) => c[0]))
    spec.cols.forEach(([header, kind, width], i) => {
      const col = colLetter(i)
      ws.getColumn(i + 1).width = width
      columnRules(ws, { col, header, kind, from: FIRST, to: LAST, mi, listEnd })
    })
    for (let r = FIRST; r <= LAST; r++) for (let i = 0; i < spec.cols.length; i++) ws.getCell(r, i + 1).border = border
    ;(sample[spec.name] || []).forEach((vals, j) => vals.forEach((val, i) => val != null && (ws.getCell(FIRST + j, i + 1).value = val)))
  }

  // ---- Daily Summary: one row per day, all formulas except Sales, Revenue and Notes.
  const ds = wb.addWorksheet('Daily Summary', { views: [{ state: 'frozen', ySplit: 3 }] })
  const dsHead = ['Date', 'Eggs (g)', 'Eggs Incubated', 'Larvae Hatched', 'Feed Used (kg)', 'Waste Received (kg)', 'Larvae Harvested (kg)', 'Frass Collected (kg)', 'Frass Packaged (kg)', 'Sales (kg)', 'Revenue (GHS)', 'Notes']
  titleRows(ds, 'OKUMKOM BIODIGITAL BSF FARM - DAILY PRODUCTION SUMMARY', 'Calculated from the log tabs; locked. Only Sales, Revenue and Notes are typed here.', dsHead.length)
  headerRow(ds, dsHead)
  ;[12, 10, 14, 13, 13, 16, 18, 16, 15, 12, 14, 24].forEach((w, i) => (ds.getColumn(i + 1).width = w))
  const R = (tab, col) => `'${tab}'!$${col}$${FIRST}:$${col}$${LAST}`
  const sums = {
    B: ['Egg Collection', 'E', 'A'],
    C: ['Incubation', 'D', 'B'],
    D: ['Incubation', 'D', 'G'],
    E: ['Larvae Rearing', 'F', 'A'],
    F: ['Waste Input', 'D', 'A'],
    G: ['Harvesting', 'D', 'A'],
    H: ['Harvesting', 'E', 'A'],
    I: ['Frass Processing', 'F', 'A'],
  }
  const DS_LAST = FIRST + 30 // 31 rows, whatever the month length
  const DS_TOTAL = DS_LAST + 1
  for (let d = 0; d < 31; d++) {
    const r = FIRST + d
    const row = ds.getRow(r)
    if (d < days) {
      row.getCell(1).value = utc(y, m - 1, d + 1)
      row.getCell(1).numFmt = 'dd/mm/yyyy'
      for (const [col, [tab, valCol, dateCol]] of Object.entries(sums)) {
        ds.getCell(`${col}${r}`).value = { formula: `SUMIFS(${R(tab, valCol)},${R(tab, dateCol)},$A${r})` }
      }
    }
    for (let i = 1; i <= dsHead.length; i++) {
      const c = row.getCell(i)
      c.border = border
      if (i >= 10 && d < days) {
        c.protection = { locked: false }
        c.fill = fill(ORANGE_LIGHT)
      }
    }
  }
  const tot = ds.getRow(DS_TOTAL)
  tot.getCell(1).value = 'TOTAL'
  for (let i = 2; i <= 11; i++) tot.getCell(i).value = { formula: `SUM(${colLetter(i - 1)}${FIRST}:${colLetter(i - 1)}${DS_LAST})` }
  for (let i = 1; i <= dsHead.length; i++) {
    tot.getCell(i).font = { bold: true }
    tot.getCell(i).fill = fill(GREEN_LIGHT)
    tot.getCell(i).border = border
  }
  ds.protect('', { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true })

  // ---- Monthly Summary: the labels the dashboard's Workbook check looks for.
  const ms = wb.addWorksheet('Monthly Summary')
  titleRows(ms, 'OKUMKOM BIODIGITAL BSF FARM - MONTHLY SUMMARY DASHBOARD', 'Calculated from the Daily Summary; locked.', 3)
  ms.getCell('A3').value = `Month/Year: ${monthName}`
  ms.getCell('A3').font = { bold: true }
  ms.getColumn(1).width = 32
  ms.getColumn(2).width = 18
  const T = (col) => `'Daily Summary'!${col}${DS_TOTAL}`
  const rows = [
    ['Total Eggs Collected (g)', T('B')],
    ['Total Larvae Hatched', T('D')],
    ['Total Feed Used (kg)', T('E')],
    ['Total Waste Received (kg)', T('F')],
    ['Total Larvae Harvested (kg)', T('G')],
    ['Total Frass Collected (kg)', T('H')],
    ['Total Frass Packaged (kg)', T('I')],
    ['Total Sales (kg)', T('J')],
    ['Total Revenue (GHS)', T('K')],
    ['Avg. Hatch Rate (%)', `IFERROR(ROUND(AVERAGE(${R('Incubation', 'H')}),1),"")`],
    ['Feed Conversion Ratio', `IFERROR(ROUND(${T('E')}/${T('G')},2),"")`],
  ]
  rows.forEach(([label, formula], i) => {
    const r = 5 + i
    ms.getCell(`A${r}`).value = label
    ms.getCell(`B${r}`).value = { formula }
    ms.getCell(`A${r}`).border = border
    ms.getCell(`B${r}`).border = border
    ms.getCell(`A${r}`).fill = fill(GREEN_LIGHT)
  })
  ms.getCell('A17').value = 'Feed Conversion Ratio = feed used ÷ larvae harvested (lower is better), the same as on the dashboard.'
  ms.getCell('A17').font = { italic: true, size: 9, color: { argb: GREY } }
  ms.protect('', { selectLockedCells: true, selectUnlockedCells: true })

  return wb
}

export const templateFileName = (month) => downloadName('BSF', month)
