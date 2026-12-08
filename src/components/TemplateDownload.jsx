import { useState } from 'react'
import { Download, FileSpreadsheet, Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formatMonth, monthRange } from '../lib/dates'
import { buildBsfTemplate, templateFileName } from '../lib/template/bsfTemplate'
import { beneficiaryFileName, buildFfaaBeneficiaryTemplate, buildFfaaInventoryTemplate, inventoryFileName } from '../lib/template/ffaaTemplates'

const distinct = (rows, field) => [...new Set((rows || []).map((r) => (r[field] ?? '').toString().trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b))
const names = (res) => (res.data || []).map((r) => r.name).filter(Boolean)

// What each template needs from the app's own lists, and how it is built.
const TEMPLATES = {
  bsf_monthly: {
    label: 'BSF monthly workbook',
    fileName: templateFileName,
    build: buildBsfTemplate,
    lists: async (month) => {
      const [from] = monthRange(month)
      const since = new Date(`${from}T00:00:00Z`)
      since.setUTCDate(since.getUTCDate() - 75) // batches still rearing come from the last ~2.5 months
      const [batches, suppliers, feed, env, waste] = await Promise.all([
        supabase.from('bsf_batches').select('batch_code').gte('start_date', since.toISOString().slice(0, 10)).order('start_date', { ascending: false }).limit(300),
        supabase.from('ref_partners').select('name').eq('workspace', 'bsf').eq('kind', 'supplier').order('name').limit(500),
        supabase.from('bsf_feedings').select('feed_type').order('fed_on', { ascending: false }).limit(2000),
        supabase.from('bsf_env_readings').select('area').order('read_on', { ascending: false }).limit(2000),
        supabase.from('bsf_waste_receipts').select('waste_type').order('received_on', { ascending: false }).limit(2000),
      ])
      return {
        batches: (batches.data || []).map((b) => b.batch_code).filter(Boolean),
        suppliers: names(suppliers),
        feedTypes: distinct(feed.data, 'feed_type'),
        areas: distinct(env.data, 'area'),
        wasteTypes: distinct(waste.data, 'waste_type'),
      }
    },
  },
  ffaa_inventory: {
    label: 'Food received (inventory)',
    fileName: inventoryFileName,
    build: buildFfaaInventoryTemplate,
    lists: async () => {
      const [donors, suppliers, sectors, categories, products, units, programmes, recipients] = await Promise.all([
        supabase.from('ref_partners').select('name').eq('workspace', 'ffaa').eq('kind', 'donor').order('name').limit(1000),
        supabase.from('ref_partners').select('name').eq('workspace', 'ffaa').eq('kind', 'supplier').order('name').limit(1000),
        supabase.from('ffaa_sectors').select('name').eq('active', true).order('sort'),
        supabase.from('ffaa_categories').select('name').order('sort'),
        supabase.from('ffaa_products').select('name').eq('active', true).order('name').limit(3000),
        supabase.from('ffaa_stock_receipts').select('unit').order('received_on', { ascending: false }).limit(2000),
        supabase.from('ffaa_programmes').select('name').eq('active', true).order('sort'),
        supabase.from('ref_partners').select('name').eq('workspace', 'ffaa').in('kind', ['agency', 'school']).order('name').limit(1000),
      ])
      return {
        donors: names(donors), suppliers: names(suppliers), sectors: names(sectors), categories: names(categories), products: names(products),
        units: distinct(units.data, 'unit'), programmes: names(programmes), recipients: names(recipients),
      }
    },
  },
  ffaa_beneficiary: {
    label: 'Beneficiary weekly record',
    fileName: beneficiaryFileName,
    build: buildFfaaBeneficiaryTemplate,
    lists: async () => {
      const programmes = await supabase.from('ffaa_programmes').select('name').eq('active', true).order('sort')
      return { programmes: names(programmes) }
    },
  },
}

const BY_WORKSPACE = {
  bsf: ['bsf_monthly'],
  ffaa: ['ffaa_inventory', 'ffaa_beneficiary'],
}

const ABOUT = {
  bsf: 'summaries that add up the logs by formula and are locked, and dropdowns for batches, feed types, suppliers and areas.',
  ffaa: 'a tab for food given out, total weights and prices worked out by formula, a warning when expiry is before the date received, week blocks laid out for the month, locked totals, and dropdowns for donors, products, categories, sectors and programmes.',
}

// Download a month's workbook, with dropdowns filled from the app's own lists.
export default function TemplateDownload({ workspace, month }) {
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const keys = BY_WORKSPACE[workspace] || []
  if (!keys.length) return null

  const download = async (key) => {
    const t = TEMPLATES[key]
    setBusy(key)
    setError(null)
    try {
      const [lists, ExcelJS] = await Promise.all([t.lists(month), import('exceljs').then((m) => m.default || m)])
      const wb = t.build(ExcelJS, { month, lists })
      const buf = await wb.xlsx.writeBuffer()
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      const a = document.createElement('a')
      a.href = url
      a.download = t.fileName(month)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 2000)
    } catch (e) {
      setError(e.message)
    }
    setBusy(null)
  }

  return (
    <div className="card mt-4 flex flex-wrap items-center justify-between gap-3 p-5">
      <div className="max-w-xl">
        <p className="flex items-center gap-2 font-bold"><FileSpreadsheet size={16} className="text-brand-green" /> Monthly workbook {keys.length > 1 ? 'templates' : 'template'}</p>
        <p className="text-xs text-brand-muted">
          Ready for {formatMonth(month)}, with safeguards: only {formatMonth(month)} dates accepted (no more swapped days and months), {ABOUT[workspace]}
        </p>
        {error && <p className="mt-1 text-xs font-semibold text-red-700">Could not make the template: {error}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {keys.map((k) => (
          <button key={k} className="btn-green" onClick={() => download(k)} disabled={!!busy}>
            {busy === k ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} {keys.length > 1 ? TEMPLATES[k].label : `Download ${formatMonth(month)}`}
          </button>
        ))}
      </div>
    </div>
  )
}
