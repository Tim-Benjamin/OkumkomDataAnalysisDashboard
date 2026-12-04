// Importer for the "FFAA inventory" workbook: one DONATED and one PURCHASED tab per month.
// The column layout changes from month to month, so columns are found by their header words.
import { findCol, findHeaderRow, isBlank, monthOf, norm, text, toDate, toNumber } from './clean.js'

const MONTH_PREFIX = { jan: 1, feb: 2, mar: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 }

// Which tabs hold receipts, and for which month
export function listInventorySheets(names) {
  return names
    .map((name) => {
      const n = norm(name)
      const kind = n.includes('donated') ? 'donated' : n.includes('purchased') ? 'purchased' : null
      const m = MONTH_PREFIX[n.split(/[\s_]/)[0]]
      return kind ? { name, kind, monthNumber: m || null } : null
    })
    .filter(Boolean)
}

// Spelling variations seen in the files, mapped to the standard lists.
export const CATEGORY_ALIASES = {
  diary: 'Dairy Products',
  dairy: 'Dairy Products',
  'dairy products': 'Dairy Products',
  'fat oil': 'Fats & Oils',
  'fat & oil': 'Fats & Oils',
  'fats oils': 'Fats & Oils',
  protein: 'Proteins',
  proteins: 'Proteins',
  vegetables: 'Fruits & Vegetables',
  fruits: 'Fruits & Vegetables',
  'fruits vegetables': 'Fruits & Vegetables',
  sauce: 'Sauces',
  sauces: 'Sauces',
  grain: 'Grains',
  cereals: 'Cereals/Cereal Products',
  'cereals cereal products': 'Cereals/Cereal Products',
  beverage: 'Beverages',
  'sweeteners inc honey sugar': 'Sweeteners (inc honey & sugar)',
  sweeteners: 'Sweeteners (inc honey & sugar)',
  'ready to eat savories': 'Ready-to-eat savories',
  'prepared food': 'Prepared Food',
  'personal care': 'Personal Care',
  'home care': 'Home Care',
  'non food': 'Non-Food',
}

export const SECTOR_ALIASES = {
  'food drive': 'Food Drives',
  'food drives': 'Food Drives',
  agriculture: 'Agriculture',
  'processing manufacturing': 'Processing / Manufacturing',
  'retail wholesale markets': 'Retail/Wholesale/Markets',
}

export function parseFfaaInventory(sheets, { month, sheetNames }) {
  const items = []
  const used = []
  const skipped = []
  const known = listInventorySheets(Object.keys(sheets))

  for (const name of Object.keys(sheets)) {
    const info = known.find((k) => k.name === name)
    if (!info) {
      skipped.push({ sheet: name, reason: /dashboard/i.test(name) ? 'Dashboards are calculated by the app' : 'Not a DONATED or PURCHASED tab' })
      continue
    }
    if (sheetNames && !sheetNames.includes(name)) continue

    const rows = sheets[name]
    const h = findHeaderRow(rows, ['quantity'])
    if (h < 0) {
      skipped.push({ sheet: name, reason: 'Could not find the header row' })
      continue
    }
    const header = rows[h]
    const taken = new Set()
    const col = (field, tests) => {
      const i = findCol(header, tests, taken)
      if (i >= 0) taken.add(i)
      return i
    }
    // Order matters: the most specific headers are claimed first.
    const c = {
      totalWeight: col('totalWeight', ['total weight', (h2) => h2.includes('total') && h2.includes('kg')]),
      unitPrice: col('unitPrice', ['unit price', 'price per unit']),
      kgPerUnit: col('kgPerUnit', ['uom kg', 'uom', (h2) => h2.includes('weight') && (h2.includes('unit') || h2.includes('per'))]),
      price: col('price', ['price', 'value', (h2) => h2.includes('estimat'), 'cost', 'amount']),
      dateIn: col('dateIn', ['date of donation', 'date of purchase', 'date received', 'date']),
      expiry: col('expiry', ['expiry', (h2) => h2.includes('expir') || h2.includes('best before')]),
      partner: col('partner', ['name of donor', 'donor', 'supplier', 'source']),
      sector: col('sector', ['sector']),
      product: col('product', ['product', 'item', 'description']),
      category: col('category', ['category', 'product category']),
      quantity: col('quantity', ['quantity', 'qty']),
      unit: col('unit', ['unit', 'units']),
    }
    if (c.product < 0 || c.quantity < 0) {
      skipped.push({ sheet: name, reason: 'Product or Quantity column not found' })
      continue
    }
    used.push(name)

    let lastDate = ''
    let lastRow = -10
    for (let r = h + 1; r < rows.length; r++) {
      const row = rows[r] || []
      const product = text(row[c.product])
      if (!product) continue
      if (norm(row[0]).startsWith('total') || norm(product).startsWith('total')) break

      const item = {
        typeKey: 'receipts',
        sheet: name,
        row: r + 1,
        values: { receipt_type: info.kind, value_basis: 'total', expiry_type: 'unknown' },
        refNames: { product_id: product },
        refExtra: {},
        warnings: [],
        errors: [],
      }
      const notes = []

      // Date received
      let d = toDate(row[c.dateIn], month, { unswap: true })
      if (!d.value && !d.error && lastDate && lastRow === r - 1) d = { value: lastDate, warn: 'Date was blank; copied from the row above' }
      if (d.value) lastDate = d.value
      item.values.received_on = d.value
      if (d.warn) item.warnings.push(`Date: ${d.warn}`)
      if (d.error) item.errors.push(`Date: ${d.error}`)

      // Donor / supplier, sector, category
      const partner = text(row[c.partner])
      if (partner) item.refNames.partner_id = partner
      item.refExtra.partner_kind = info.kind === 'donated' ? 'donor' : 'supplier'

      const sector = text(row[c.sector])
      if (sector) item.refNames.sector_id = SECTOR_ALIASES[norm(sector)] || sector

      const category = text(row[c.category])
      if (category) {
        const std = CATEGORY_ALIASES[norm(category)]
        item.refNames.category_id = std || category
        if (std && norm(std) !== norm(category)) item.warnings.push(`Category "${category}" read as "${std}"`)
      }

      // Weights and quantity
      const qty = toNumber(row[c.quantity])
      const kg = toNumber(row[c.kgPerUnit])
      const total = toNumber(row[c.totalWeight])
      if (qty.error) item.errors.push(`Quantity: ${qty.error}`)
      item.values.quantity = qty.value
      let kgPerUnit = kg.value
      if (kgPerUnit === '' && total.value !== '' && qty.value !== '' && Number(qty.value) > 0) {
        kgPerUnit = String(Number(total.value) / Number(qty.value))
        item.warnings.push('Weight per unit worked out from total weight ÷ quantity')
      }
      if (kg.value !== '' && kg.unit === 'g') {
        kgPerUnit = String(Number(kg.value) / 1000)
        item.warnings.push(`"${text(row[c.kgPerUnit])}" converted to kg`)
      }
      item.values.kg_per_unit = kgPerUnit
      if (kgPerUnit !== '' && qty.value !== '' && total.value !== '') {
        const calc = Number(kgPerUnit) * Number(qty.value)
        if (Math.abs(calc - Number(total.value)) > Math.max(0.01, Number(total.value) * 0.01)) {
          item.warnings.push(`File total weight ${total.value} kg ≠ ${calc.toFixed(3)} kg calculated; the calculated value is used`)
        }
      }
      if (row[c.unit] && c.unit >= 0) item.values.unit = text(row[c.unit])

      // Value
      if (c.unitPrice >= 0 && !isBlank(row[c.unitPrice])) {
        const up = toNumber(row[c.unitPrice])
        item.values.value_ghs = up.value
        item.values.value_basis = 'per_unit'
      } else {
        const p = toNumber(row[c.price])
        item.values.value_ghs = p.value
        if (p.error) item.warnings.push(`Price: ${p.error}; left empty`)
      }

      // Expiry
      if (c.expiry >= 0 && !isBlank(row[c.expiry])) {
        const e = toDate(row[c.expiry], month)
        if (e.value) {
          item.values.expiry_date = e.value
          if (item.values.received_on && e.value < item.values.received_on) item.warnings.push('Expiry/best-before date is before the date received')
        } else {
          notes.push(`expiry in file: "${text(row[c.expiry])}"`)
          item.warnings.push(`Expiry "${text(row[c.expiry])}" is not a full date; kept in remarks`)
        }
      }

      if (notes.length) item.values.remarks = notes.join(' · ')
      if (month && item.values.received_on && monthOf(item.values.received_on) !== month) item.warnings.push(`Date ${item.values.received_on} is outside the month you chose`)
      items.push(item)
      lastRow = r
    }
  }
  return { items, used, skipped }
}
