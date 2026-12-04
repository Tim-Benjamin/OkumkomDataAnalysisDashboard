// Data quality: discrepancy register, data-source register and the 20 monthly KPIs
// from the Data Analyst job offer (sections 4 and 5C).
import { addDays } from './periods'

// Working days (Mon–Fri). Public holidays are not excluded.
export function addWorkingDays(iso, n) {
  let d = iso
  let left = n
  while (left > 0) {
    d = addDays(d, 1)
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay()
    if (dow !== 0 && dow !== 6) left--
  }
  return d
}

const WS_FIELD = {
  name: 'workspace',
  label: 'Workspace',
  type: 'select',
  required: true,
  options: [
    { value: 'bsf', label: 'Okumkom BSF Farm' },
    { value: 'ffaa', label: 'Food For All Africa' },
  ],
}

export const DISCREPANCY_STATUS = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'awaiting_approval', label: 'Awaiting approval' },
  { value: 'resolved', label: 'Resolved' },
]

export const DISCREPANCY_TYPE = {
  key: 'discrepancies',
  table: 'dq_discrepancies',
  label: 'Discrepancy',
  dateField: 'identified_on',
  description: 'Log every material data discrepancy. The follow-up is due 2 working days after it was identified (KPI 12).',
  fields: [
    { name: 'identified_on', label: 'Date identified', type: 'date', required: true },
    WS_FIELD,
    { name: 'dataset', label: 'Dataset or system affected', type: 'suggest', required: true, placeholder: 'e.g. Larvae Rearing, FFAA inventory' },
    { name: 'description', label: 'Description of the discrepancy', type: 'textarea', required: true, wide: true },
    { name: 'likely_cause', label: 'Likely source or cause', type: 'text' },
    { name: 'responsible', label: 'Responsible team or person', type: 'suggest' },
    { name: 'follow_up_due', label: 'Follow-up due', type: 'date', allowFuture: true, help: 'Set to 2 working days after the date identified.' },
    { name: 'follow_up_assigned_on', label: 'Follow-up assigned on', type: 'date', help: 'When an action was assigned or recommended.' },
    { name: 'corrective_action', label: 'Corrective action', type: 'textarea', wide: true },
    { name: 'status', label: 'Status', type: 'select', required: true, defaultValue: 'open', options: DISCREPANCY_STATUS },
    { name: 'resolved_on', label: 'Resolution date', type: 'date', help: 'Required when the status is Resolved.' },
    { name: 'remarks', label: 'Remarks', type: 'textarea', wide: true },
  ],
  onRefPick: (name, _row, values) => {
    const patch = {}
    if (name === 'identified_on' && values.identified_on) patch.follow_up_due = addWorkingDays(values.identified_on, 2)
    if (name === 'responsible' && values.responsible && !values.follow_up_assigned_on) patch.follow_up_assigned_on = new Date().toLocaleDateString('en-CA')
    if (name === 'status' && values.status === 'resolved' && !values.resolved_on) patch.resolved_on = new Date().toLocaleDateString('en-CA')
    return Object.keys(patch).length ? patch : null
  },
}

export const SOURCE_TYPE = {
  key: 'sources',
  table: 'dq_data_sources',
  label: 'Data source',
  dateField: 'last_received',
  description: 'Where each dataset comes from, how often it is updated and who submits it.',
  fields: [
    { name: 'name', label: 'Dataset or source', type: 'text', required: true },
    WS_FIELD,
    { name: 'origin', label: 'Origin (system, site or document)', type: 'text' },
    { name: 'responsible', label: 'Responsible for submitting', type: 'suggest' },
    { name: 'frequency', label: 'Update frequency', type: 'select', options: ['Live', 'Daily', 'Weekly', 'Monthly', 'Per delivery', 'Ad hoc'].map((v) => ({ value: v, label: v })) },
    { name: 'format', label: 'Format', type: 'suggest', placeholder: 'Excel workbook, paper register, app form…' },
    {
      name: 'access_status',
      label: 'Access',
      type: 'select',
      required: true,
      defaultValue: 'requested',
      options: [
        { value: 'requested', label: 'Requested' },
        { value: 'approved', label: 'Approved' },
        { value: 'not_available', label: 'Not available' },
      ],
    },
    { name: 'last_received', label: 'Last received', type: 'date' },
    { name: 'remarks', label: 'Notes (gaps, quirks, definitions)', type: 'textarea', wide: true },
  ],
}

// unit: pct (enter 0–100), count, workday (working day of the next month), zero (count that should be 0)
export const KPIS = [
  { no: 1, area: 'Data consolidation', target: 'Consolidate at least 95% of scheduled datasets received from assigned reporting sources by the agreed deadlines.', evidence: 'Consolidated data register', unit: 'pct', value: 95, dir: '>=' },
  { no: 2, area: 'Data completeness', target: 'At least 98% completeness for required fields in datasets submitted as final reports, excluding documented source-data gaps.', evidence: 'Data-quality checklist', unit: 'pct', value: 98, dir: '>=', auto: 'completeness' },
  { no: 3, area: 'Data accuracy', target: 'At least 98% agreement between reported totals and verified source records in sampled checks.', evidence: 'Reconciliation and validation records', unit: 'pct', value: 98, dir: '>=' },
  { no: 4, area: 'Data cleaning', target: 'Documented quality checks on 100% of datasets used in formal monthly management reports.', evidence: 'Cleaning logs and validation checks', unit: 'pct', value: 100, dir: '>=' },
  { no: 5, area: 'Production analysis', target: 'At least one consolidated monthly BSF production analysis covering waste input, larvae output, dried output and frass.', evidence: 'Production analysis report', unit: 'count', value: 1, dir: '>=' },
  { no: 6, area: 'Waste tracking', target: 'A monthly summary of organic waste received and processed for all assigned sites with verified records.', evidence: 'Waste tracking report', unit: 'count', value: 1, dir: '>=' },
  { no: 7, area: 'Inventory analysis', target: 'One monthly inventory movement and variance analysis with the Stock and Data Officer.', evidence: 'Inventory analysis report', unit: 'count', value: 1, dir: '>=' },
  { no: 8, area: 'Sales analysis', target: 'One monthly sales and product movement summary using verified records.', evidence: 'Sales analysis report', unit: 'count', value: 1, dir: '>=' },
  { no: 9, area: 'Dashboard maintenance', target: 'Maintain at least two agreed operational or commercial dashboards.', evidence: 'Updated dashboards and refresh logs', unit: 'count', value: 2, dir: '>=' },
  { no: 10, area: 'Weekly reporting', target: 'Four weekly data summaries per full working month, adjusted for the actual calendar.', evidence: 'Dated weekly reports', unit: 'count', value: 4, dir: '>=' },
  { no: 11, area: 'Monthly reporting', target: 'Submit the monthly data analysis report by the third working day of the following month.', evidence: 'Submitted management report', unit: 'workday', value: 3, dir: '<=' },
  { no: 12, area: 'Data discrepancy management', target: 'Log 100% of material discrepancies and assign or recommend a follow-up within two working days.', evidence: 'Data discrepancy register', unit: 'pct', value: 100, dir: '>=', auto: 'discrepancies' },
  { no: 13, area: 'Analytical traceability', target: 'Source references and calculation definitions for 100% of key indicators in formal reports.', evidence: 'Report methodology notes', unit: 'pct', value: 100, dir: '>=' },
  { no: 14, area: 'Report timeliness', target: 'Deliver at least 95% of assigned reports by agreed deadlines, subject to source data.', evidence: 'Reporting schedule and submission records', unit: 'pct', value: 95, dir: '>=' },
  { no: 15, area: 'Data request fulfilment', target: 'Complete at least 90% of routine, authorised data requests within the agreed turnaround.', evidence: 'Data request tracker', unit: 'pct', value: 90, dir: '>=' },
  { no: 16, area: 'Digital system collaboration', target: 'At least two documented data-quality or reporting improvement recommendations per quarter.', evidence: 'Recommendations and technical feedback', unit: 'count', value: 2, dir: '>=', quarterly: true },
  { no: 17, area: 'Forecasting and trend analysis', target: 'At least one trend analysis or forecasting exercise per quarter when adequate data exists.', evidence: 'Analytical report and stated assumptions', unit: 'count', value: 1, dir: '>=', quarterly: true },
  { no: 18, area: 'Confidentiality and data protection', target: 'Zero unauthorised disclosures of confidential data; escalate security or privacy concerns promptly.', evidence: 'Supervisor review and incident register', unit: 'zero', value: 0, dir: '<=' },
  { no: 19, area: 'Documentation', target: 'Documented definitions, formulas and data sources for all regularly produced management reports.', evidence: 'Reporting documentation', unit: 'pct', value: 100, dir: '>=' },
  { no: 20, area: 'Professional conduct', target: 'Meet at least 95% of agreed reporting and attendance requirements, subject to approved leave.', evidence: 'Attendance and supervisor records', unit: 'pct', value: 95, dir: '>=' },
]

export const UNIT_LABEL = { pct: '%', count: '', workday: 'working day', zero: 'incidents' }

export const isQuarterEnd = (month) => [3, 6, 9, 12].includes(Number(month.slice(5)))

export function kpiStatus(kpi, actual, month) {
  if (kpi.quarterly && !isQuarterEnd(month)) return 'quarterly'
  if (actual === null || actual === undefined || actual === '') return 'not_started'
  const a = Number(actual)
  return (kpi.dir === '>=' ? a >= kpi.value : a <= kpi.value) ? 'met' : 'below'
}

export function targetText(kpi) {
  if (kpi.unit === 'pct') return kpi.value === 100 ? '100%' : `≥ ${kpi.value}%`
  if (kpi.unit === 'workday') return `By working day ${kpi.value}`
  if (kpi.unit === 'zero') return '0'
  return `≥ ${kpi.value}${kpi.quarterly ? ' per quarter' : ''}`
}

// KPI 12: share of discrepancies identified in the month whose follow-up was assigned on time.
export function discrepancyKpi(rows) {
  if (!rows.length) return null
  const onTime = rows.filter((r) => r.follow_up_assigned_on && r.follow_up_due && r.follow_up_assigned_on <= r.follow_up_due).length
  return (onTime / rows.length) * 100
}
