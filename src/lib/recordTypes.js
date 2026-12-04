// Every record type the app can enter, described once.
// The form, the table, validation and the database query are all built from this file.
//
// Field types:
//   date, time, number, int, text, textarea, boolean, select (fixed options),
//   suggest (free text with suggestions from earlier entries),
//   ref (pick from another table, optionally "+ Add new")

const PARTNER_LABEL = 'name'

const bsfPartner = (kind, label, required = false) => ({
  type: 'ref',
  label,
  required,
  ref: {
    table: 'ref_partners',
    labelField: PARTNER_LABEL,
    filter: { workspace: 'bsf', kind: [kind] },
    add: { title: `New ${label.toLowerCase()}`, fields: [{ name: 'name', label: 'Name', type: 'text', required: true }], fixed: { workspace: 'bsf', kind } },
  },
})

const batchRef = (required = false) => ({
  type: 'ref',
  label: 'Batch ID',
  required,
  help: required ? 'Required, so larvae can be traced back to the batch and the feed it got.' : undefined,
  ref: { table: 'bsf_batches', labelField: 'batch_code', order: { column: 'start_date', ascending: false } },
})

const AGENCY_TYPES = ['Prison', 'Orphanage', 'Church / faith group', 'Hospital / clinic', 'Community group', 'Other']

const ffaaPartner = (kinds, label) => ({
  type: 'ref',
  label,
  help: kinds.includes('agency') ? 'Agencies are beneficiary organisations other than schools: prisons, orphanages and so on.' : undefined,
  ref: {
    table: 'ref_partners',
    labelField: PARTNER_LABEL,
    filter: { workspace: 'ffaa', kind: kinds },
    add: {
      title: `New ${label.toLowerCase()}`,
      fields: [
        { name: 'name', label: 'Name', type: 'text', required: true },
        { name: 'kind', label: 'Type', type: 'select', required: true, options: kinds.map((k) => ({ value: k, label: k[0].toUpperCase() + k.slice(1) })) },
        ...(kinds.includes('agency')
          ? [{ name: 'sub_type', label: 'Agency type (for agencies)', type: 'select', options: AGENCY_TYPES.map((t) => ({ value: t, label: t })) }]
          : []),
      ],
      fixed: { workspace: 'ffaa' },
    },
  },
})

const listRef = (table, label, required = false, extra = {}) => ({
  type: 'ref',
  label,
  required,
  ref: { table, labelField: 'name', order: { column: 'sort', ascending: true }, ...extra },
})

const productRef = {
  type: 'ref',
  label: 'Product',
  required: true,
  ref: {
    table: 'ffaa_products',
    labelField: 'name',
    columns: 'id, name, category_id, default_unit, default_kg_per_unit',
    order: { column: 'name', ascending: true },
    add: {
      title: 'New product',
      fields: [
        { name: 'name', label: 'Product name', type: 'text', required: true },
        { name: 'category_id', label: 'Category', ...listRef('ffaa_categories', 'Category') },
        { name: 'default_unit', label: 'Usual unit (box, bottle, pack…)', type: 'text' },
        { name: 'default_kg_per_unit', label: 'Usual kg per unit', type: 'number', min: 0 },
      ],
    },
  },
}

const remarks = { name: 'remarks', label: 'Remarks', type: 'textarea', wide: true }
const yesNo = (v) => (v === true ? 'Yes' : v === false ? 'No' : '')

export const RECORD_TYPES = [
  // ===================== Okumkom BSF Farm =====================
  {
    key: 'waste',
    workspace: 'bsf',
    table: 'bsf_waste_receipts',
    label: 'Waste received',
    sheet: 'Waste Input',
    dateField: 'received_on',
    fields: [
      { name: 'received_on', label: 'Date', type: 'date', required: true },
      { name: 'supplier_id', ...bsfPartner('supplier', 'Supplier') },
      { name: 'waste_type', label: 'Waste type', type: 'suggest' },
      { name: 'quantity_kg', label: 'Quantity', type: 'number', unit: 'kg', required: true, min: 0, sum: true },
      { name: 'quality', label: 'Quality', type: 'suggest' },
      { name: 'contaminants', label: 'Contaminants', type: 'suggest' },
      { name: 'accepted', label: 'Accepted', type: 'boolean', defaultValue: true, format: yesNo },
      { name: 'payment_ghs', label: 'Payment', type: 'number', unit: 'GHS', min: 0, defaultValue: 0, sum: true },
      remarks,
    ],
    columns: ['received_on', 'supplier_id', 'waste_type', 'quantity_kg', 'accepted', 'payment_ghs'],
  },
  {
    key: 'eggs',
    workspace: 'bsf',
    table: 'bsf_egg_collections',
    label: 'Egg collection',
    sheet: 'Egg Collection',
    dateField: 'collected_on',
    fields: [
      { name: 'collected_on', label: 'Date', type: 'date', required: true },
      { name: 'cage_id', label: 'Cage ID', type: 'suggest', required: true },
      { name: 'time_collected', label: 'Time collected', type: 'time' },
      { name: 'clutches', label: 'No. of clutches', type: 'int', min: 0, sum: true },
      { name: 'weight_g', label: 'Weight', type: 'number', unit: 'g', min: 0, sum: true },
      { name: 'condition', label: 'Condition', type: 'suggest' },
      { name: 'transferred_to', label: 'Transferred to', type: 'suggest' },
      remarks,
    ],
    columns: ['collected_on', 'cage_id', 'time_collected', 'clutches', 'weight_g', 'condition', 'transferred_to'],
  },
  {
    key: 'batches',
    workspace: 'bsf',
    table: 'bsf_batches',
    label: 'Incubation batches',
    sheet: 'Incubation',
    dateField: 'start_date',
    fields: [
      { name: 'batch_code', label: 'Batch ID', type: 'text', required: true, uppercase: true, placeholder: 'OFF-20261007-01', help: 'One pattern for every batch: site, start date, number. Stored in capitals.' },
      { name: 'start_date', label: 'Start date', type: 'date', required: true },
      { name: 'egg_source', label: 'Egg source', type: 'suggest' },
      { name: 'initial_weight_g', label: 'Initial weight', type: 'number', unit: 'g', min: 0, sum: true },
      { name: 'temp_c', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 60 },
      { name: 'humidity_pct', label: 'Humidity', type: 'number', unit: '%', min: 0, max: 100 },
      { name: 'hatch_date', label: 'Hatch date', type: 'date', afterField: 'start_date' },
      { name: 'hatch_rate_pct', label: 'Hatch rate', type: 'number', unit: '%', min: 0, max: 100 },
      { name: 'hatch_rate_measured', label: 'Hatch rate was measured (not estimated)', type: 'boolean', defaultValue: false, format: (v) => (v ? 'Measured' : 'Estimated') },
      remarks,
    ],
    columns: ['batch_code', 'start_date', 'egg_source', 'initial_weight_g', 'hatch_date', 'hatch_rate_pct', 'hatch_rate_measured'],
  },
  {
    key: 'feedings',
    workspace: 'bsf',
    table: 'bsf_feedings',
    label: 'Larvae rearing',
    sheet: 'Larvae Rearing',
    dateField: 'fed_on',
    fields: [
      { name: 'fed_on', label: 'Date', type: 'date', required: true },
      { name: 'tray_id', label: 'Tray ID', type: 'suggest' },
      { name: 'batch_id', ...batchRef(false) },
      { name: 'day_of_rearing', label: 'Day of rearing', type: 'int', min: 0 },
      { name: 'feed_type', label: 'Feed type', type: 'suggest' },
      { name: 'feed_qty_kg', label: 'Feed quantity', type: 'number', unit: 'kg', required: true, min: 0, sum: true },
      { name: 'temp_c', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 60 },
      { name: 'humidity_pct', label: 'Humidity', type: 'number', unit: '%', min: 0, max: 100 },
      { name: 'larvae_condition', label: 'Larvae condition', type: 'suggest' },
      { name: 'est_weight_kg', label: 'Est. weight', type: 'number', unit: 'kg', min: 0 },
      remarks,
    ],
    columns: ['fed_on', 'tray_id', 'batch_id', 'day_of_rearing', 'feed_type', 'feed_qty_kg', 'larvae_condition'],
  },
  {
    key: 'harvests',
    workspace: 'bsf',
    table: 'bsf_harvests',
    label: 'Harvesting',
    sheet: 'Harvesting',
    dateField: 'harvested_on',
    fields: [
      { name: 'harvested_on', label: 'Date', type: 'date', required: true },
      { name: 'batch_id', ...batchRef(true) },
      { name: 'rearing_days', label: 'Rearing days', type: 'int', min: 0 },
      { name: 'larvae_kg', label: 'Larvae', type: 'number', unit: 'kg', required: true, min: 0, sum: true },
      { name: 'frass_kg', label: 'Frass', type: 'number', unit: 'kg', min: 0, defaultValue: 0, sum: true },
      { name: 'residue_kg', label: 'Residue', type: 'number', unit: 'kg', min: 0, defaultValue: 0, sum: true },
      { name: 'larvae_quality', label: 'Larvae quality', type: 'suggest' },
      { name: 'frass_quality', label: 'Frass quality', type: 'suggest' },
      { name: 'storage_location', label: 'Storage location', type: 'suggest' },
      remarks,
    ],
    columns: ['harvested_on', 'batch_id', 'rearing_days', 'larvae_kg', 'frass_kg', 'residue_kg', 'larvae_quality'],
    computed: (v) => [{ label: 'Total harvested', value: (num(v.larvae_kg) + num(v.frass_kg) + num(v.residue_kg)).toFixed(2), unit: 'kg' }],
  },
  {
    key: 'allocations',
    workspace: 'bsf',
    table: 'bsf_larvae_allocations',
    label: 'Larvae allocation',
    sheet: 'New',
    dateField: 'allocated_on',
    description: 'Where harvested larvae went: drying, live sale or internal use.',
    fields: [
      { name: 'allocated_on', label: 'Date', type: 'date', required: true },
      { name: 'batch_id', ...batchRef(false) },
      {
        name: 'destination',
        label: 'Destination',
        type: 'select',
        required: true,
        options: [
          { value: 'drying', label: 'Drying' },
          { value: 'live_sale', label: 'Live sale' },
          { value: 'internal_use', label: 'Internal use' },
          { value: 'other', label: 'Other' },
        ],
      },
      { name: 'quantity_kg', label: 'Quantity', type: 'number', unit: 'kg', required: true, min: 0, sum: true },
      remarks,
    ],
    columns: ['allocated_on', 'batch_id', 'destination', 'quantity_kg'],
  },
  {
    key: 'frass',
    workspace: 'bsf',
    table: 'bsf_frass_processing',
    label: 'Frass processing',
    sheet: 'Frass Processing',
    dateField: 'processed_on',
    fields: [
      { name: 'processed_on', label: 'Date', type: 'date', required: true },
      { name: 'batch_id', ...batchRef(false) },
      { name: 'raw_frass_kg', label: 'Raw frass', type: 'number', unit: 'kg', min: 0, sum: true },
      { name: 'dried_frass_kg', label: 'Dried frass', type: 'number', unit: 'kg', min: 0, sum: true },
      { name: 'moisture_pct', label: 'Moisture', type: 'number', unit: '%', min: 0, max: 100 },
      { name: 'packaged_kg', label: 'Packaged', type: 'number', unit: 'kg', min: 0, sum: true },
      { name: 'bags', label: 'No. of bags', type: 'int', min: 0, sum: true },
      { name: 'storage_location', label: 'Storage location', type: 'suggest' },
      remarks,
    ],
    columns: ['processed_on', 'batch_id', 'raw_frass_kg', 'dried_frass_kg', 'moisture_pct', 'packaged_kg', 'bags'],
    computed: (v) => (num(v.raw_frass_kg) > 0 && v.dried_frass_kg !== '' ? [{ label: 'Drying yield', value: ((num(v.dried_frass_kg) / num(v.raw_frass_kg)) * 100).toFixed(1), unit: '%' }] : []),
  },
  {
    key: 'env',
    workspace: 'bsf',
    table: 'bsf_env_readings',
    label: 'Environment',
    sheet: 'Environment',
    dateField: 'read_on',
    fields: [
      { name: 'read_on', label: 'Date', type: 'date', required: true },
      { name: 'read_at', label: 'Time', type: 'time' },
      { name: 'area', label: 'Area', type: 'suggest', required: true },
      { name: 'temp_c', label: 'Temperature', type: 'number', unit: '°C', min: 0, max: 60 },
      { name: 'humidity_pct', label: 'Humidity', type: 'number', unit: '%', min: 0, max: 100 },
      { name: 'ventilation', label: 'Ventilation', type: 'suggest' },
      { name: 'pest_observed', label: 'Pest observed', type: 'suggest' },
      { name: 'action_taken', label: 'Action taken', type: 'text' },
      { name: 'recorded_by', label: 'Recorded by', type: 'suggest' },
    ],
    columns: ['read_on', 'read_at', 'area', 'temp_c', 'humidity_pct', 'ventilation', 'pest_observed'],
  },
  {
    key: 'sales',
    workspace: 'bsf',
    table: 'bsf_sales',
    label: 'Sales',
    sheet: 'Daily Summary (Sales, Revenue)',
    dateField: 'sold_on',
    description: 'Only confirmed sales count in reports. Quotations are kept but not counted.',
    fields: [
      { name: 'sold_on', label: 'Date', type: 'date', required: true },
      { name: 'customer_id', ...bsfPartner('customer', 'Customer') },
      {
        name: 'product',
        label: 'Product',
        type: 'select',
        required: true,
        options: [
          { value: 'live_larvae', label: 'Live larvae' },
          { value: 'dried_larvae', label: 'Dried larvae' },
          { value: 'frass', label: 'Frass' },
          { value: 'other', label: 'Other' },
        ],
      },
      { name: 'quantity_kg', label: 'Quantity', type: 'number', unit: 'kg', required: true, min: 0, sum: true },
      { name: 'unit_price_ghs', label: 'Price per kg', type: 'number', unit: 'GHS', min: 0 },
      { name: 'total_ghs', label: 'Total', type: 'number', unit: 'GHS', readOnly: true, sum: true },
      { name: 'invoice_no', label: 'Invoice / receipt no.', type: 'text' },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        required: true,
        defaultValue: 'confirmed',
        options: [
          { value: 'confirmed', label: 'Confirmed sale' },
          { value: 'quotation', label: 'Quotation / enquiry' },
          { value: 'cancelled', label: 'Cancelled' },
        ],
      },
      remarks,
    ],
    columns: ['sold_on', 'customer_id', 'product', 'quantity_kg', 'unit_price_ghs', 'total_ghs', 'status'],
    computed: (v) => [{ label: 'Total', value: (num(v.quantity_kg) * num(v.unit_price_ghs)).toFixed(2), unit: 'GHS' }],
  },

  // ===================== Food For All Africa =====================
  {
    key: 'receipts',
    workspace: 'ffaa',
    table: 'ffaa_stock_receipts',
    label: 'Food received',
    sheet: 'DONATED / PURCHASED',
    dateField: 'received_on',
    fields: [
      { name: 'received_on', label: 'Date received', type: 'date', required: true },
      {
        name: 'receipt_type',
        label: 'Donated or purchased',
        type: 'select',
        required: true,
        defaultValue: 'donated',
        options: [
          { value: 'donated', label: 'Donated' },
          { value: 'purchased', label: 'Purchased' },
        ],
      },
      { name: 'partner_id', ...ffaaPartner(['donor', 'supplier'], 'Donor / supplier') },
      { name: 'sector_id', ...listRef('ffaa_sectors', 'Sector of supply chain') },
      { name: 'product_id', ...productRef },
      { name: 'category_id', ...listRef('ffaa_categories', 'Category') },
      { name: 'unit', label: 'Unit', type: 'suggest', placeholder: 'box, bottle, pack, bag, kg' },
      { name: 'kg_per_unit', label: 'Weight per unit', type: 'number', unit: 'kg', required: true, min: 0, help: 'The old "UoM" column: how many kg one unit weighs.' },
      { name: 'quantity', label: 'Quantity (units)', type: 'number', required: true, min: 0 },
      { name: 'total_kg', label: 'Total weight', type: 'number', unit: 'kg', readOnly: true, sum: true },
      { name: 'value_ghs', label: 'Price estimation', type: 'number', unit: 'GHS', min: 0 },
      {
        name: 'value_basis',
        label: 'Price is…',
        type: 'select',
        required: true,
        defaultValue: 'total',
        options: [
          { value: 'total', label: 'Total for this row' },
          { value: 'per_unit', label: 'Per unit' },
        ],
      },
      { name: 'value_total_ghs', label: 'Total value', type: 'number', unit: 'GHS', readOnly: true, sum: true },
      { name: 'expiry_date', label: 'Expiry / best-before date', type: 'date', allowFuture: true },
      {
        name: 'expiry_type',
        label: 'That date is…',
        type: 'select',
        required: true,
        defaultValue: 'unknown',
        options: [
          { value: 'expiry', label: 'Expiry date (use by)' },
          { value: 'best_before', label: 'Best before' },
          { value: 'unknown', label: 'Not sure' },
        ],
      },
      remarks,
    ],
    columns: ['received_on', 'receipt_type', 'partner_id', 'product_id', 'category_id', 'quantity', 'total_kg', 'value_total_ghs', 'expiry_date'],
    // When a product is picked, fill in its usual category, unit and weight (only empty fields).
    onRefPick: (fieldName, row, values) => {
      if (fieldName !== 'product_id' || !row) return null
      const patch = {}
      if (!values.category_id && row.category_id) patch.category_id = row.category_id
      if (!values.unit && row.default_unit) patch.unit = row.default_unit
      if ((values.kg_per_unit === '' || values.kg_per_unit == null) && row.default_kg_per_unit != null) patch.kg_per_unit = String(row.default_kg_per_unit)
      return patch
    },
    computed: (v) => {
      const kg = num(v.kg_per_unit) * num(v.quantity)
      const value = v.value_basis === 'per_unit' ? num(v.value_ghs) * num(v.quantity) : num(v.value_ghs)
      const out = [
        { label: 'Total weight', value: kg.toFixed(3), unit: 'kg' },
        { label: 'Total value', value: value.toFixed(2), unit: 'GHS' },
        { label: 'Meals equivalent', value: Math.round((kg * 1000) / 125).toLocaleString(), unit: 'meals at 125 g' },
      ]
      if (v.expiry_date && v.received_on && v.expiry_date < v.received_on) {
        out.push({ label: 'Warning', value: 'Date is before the day received', tone: 'warn' })
      }
      return out
    },
  },
  {
    key: 'issues',
    workspace: 'ffaa',
    table: 'ffaa_stock_issues',
    label: 'Food going out',
    sheet: 'New',
    dateField: 'issued_on',
    description: 'Food distributed, spoiled or transferred. This is what makes stock on hand possible.',
    fields: [
      { name: 'issued_on', label: 'Date', type: 'date', required: true },
      { name: 'product_id', ...productRef },
      { name: 'quantity', label: 'Quantity (units)', type: 'number', min: 0 },
      { name: 'total_kg', label: 'Total weight', type: 'number', unit: 'kg', required: true, min: 0, sum: true },
      {
        name: 'reason',
        label: 'Reason',
        type: 'select',
        required: true,
        defaultValue: 'distribution',
        options: [
          { value: 'distribution', label: 'Distributed' },
          { value: 'spoilage', label: 'Spoiled / expired' },
          { value: 'transfer', label: 'Transferred' },
          { value: 'other', label: 'Other' },
        ],
      },
      { name: 'programme_id', ...listRef('ffaa_programmes', 'Programme') },
      { name: 'partner_id', ...ffaaPartner(['agency', 'school'], 'Agency / school') },
      remarks,
    ],
    columns: ['issued_on', 'product_id', 'quantity', 'total_kg', 'reason', 'programme_id', 'partner_id'],
  },
  {
    key: 'people',
    workspace: 'ffaa',
    table: 'ffaa_beneficiary_counts',
    label: 'People served',
    sheet: 'Beneficiary Weekly Record',
    dateField: 'week_start',
    description: 'One line per programme, per channel, per week.',
    fields: [
      { name: 'week_start', label: 'Week starting (Monday)', type: 'date', required: true },
      { name: 'programme_id', ...listRef('ffaa_programmes', 'Programme', true) },
      {
        name: 'channel',
        label: 'Channel',
        type: 'select',
        required: true,
        options: [
          { value: 'agency', label: 'Agency' },
          { value: 'school', label: 'School' },
          { value: 'direct', label: 'Direct' },
        ],
      },
      { name: 'partner_id', ...ffaaPartner(['agency', 'school'], 'Agency / school') },
      { name: 'people_count', label: 'Number of people', type: 'int', required: true, min: 0, sum: true },
      {
        name: 'count_type',
        label: 'This number counts…',
        type: 'select',
        required: true,
        defaultValue: 'visits',
        options: [
          { value: 'visits', label: 'Visits (same person can count each week)' },
          { value: 'unique', label: 'Unique people' },
        ],
      },
      remarks,
    ],
    columns: ['week_start', 'programme_id', 'channel', 'partner_id', 'people_count', 'count_type'],
  },
]

export function num(v) {
  const n = parseFloat(v)
  return Number.isFinite(n) ? n : 0
}

export function typesFor(workspace) {
  return RECORD_TYPES.filter((t) => t.workspace === workspace)
}

export function getType(workspace, key) {
  return RECORD_TYPES.find((t) => t.workspace === workspace && t.key === key)
}

// Supabase select string: all columns plus the label of every referenced row.
export function selectFor(type) {
  const embeds = type.fields
    .filter((f) => f.type === 'ref')
    .map((f) => `${f.name}__ref:${f.ref.table}(${f.ref.labelField})`)
  return ['*', ...embeds].join(', ')
}
