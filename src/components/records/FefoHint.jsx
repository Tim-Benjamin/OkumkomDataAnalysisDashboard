import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowDownWideNarrow, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fefoLots } from '../../lib/ffaa'
import { formatDate, todayISO } from '../../lib/dates'
import { fmt } from '../charts'

// Shown in the "Food going out" form: which stock of this product to give out first.
export default function FefoHint({ productId, date, editingId, reason }) {
  const [state, setState] = useState(null)

  useEffect(() => {
    if (!productId || String(productId).startsWith('new:')) return setState(null)
    let alive = true
    const day = date || todayISO()
    setState({ loading: true })
    ;(async () => {
      let issuesQ = supabase.from('ffaa_stock_issues').select('id, total_kg').eq('product_id', productId).lte('issued_on', day)
      if (editingId) issuesQ = issuesQ.neq('id', editingId)
      const [rec, iss] = await Promise.all([
        supabase.from('ffaa_stock_receipts').select('id, received_on, expiry_date, total_kg, unit, kg_per_unit, partner_id__ref:ref_partners(name)').eq('product_id', productId).lte('received_on', day),
        issuesQ,
      ])
      if (!alive) return
      if (rec.error || iss.error) return setState({ error: (rec.error || iss.error).message })
      setState(fefoLots(rec.data || [], iss.data || [], day))
    })()
    return () => {
      alive = false
    }
  }, [productId, date, editingId])

  if (!state) return null
  if (state.loading) return <p className="mt-4 flex items-center gap-2 text-xs text-brand-muted"><Loader2 size={13} className="animate-spin" /> Checking stock of this product…</p>
  if (state.error) return null

  const expired = state.lots.filter((l) => l.daysLeft != null && l.daysLeft < 0)
  const shown = state.lots.slice(0, 5)

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-5 rounded-2xl border border-brand-line bg-brand-cream/60 p-4">
      <p className="flex items-center gap-2 text-sm font-bold"><ArrowDownWideNarrow size={15} className="text-brand-green" /> Give out first</p>
      {state.lots.length === 0 ? (
        <p className="mt-1 text-xs text-brand-muted">
          No stock of this product on record{state.overIssuedKg ? `: ${fmt(state.overIssuedKg, 1)} kg more has gone out than was received` : ''}. Check that its receipts were entered.
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-brand-muted">{fmt(state.onHandKg, 1)} kg on hand, soonest date first. Earlier issues are counted from the soonest-dated stock.</p>
          <div className="mt-3 flex flex-col gap-1.5">
            {shown.map((l, i) => {
              const bad = l.daysLeft != null && l.daysLeft < 0
              const soon = l.daysLeft != null && l.daysLeft >= 0 && l.daysLeft < 30
              return (
                <div key={l.id} className={`flex flex-wrap items-baseline justify-between gap-2 rounded-xl px-3 py-2 text-sm ${i === 0 && !bad ? 'bg-brand-green/10' : bad ? 'bg-red-50' : 'bg-white'}`}>
                  <span>
                    {i === 0 && !bad && <span className="mr-1.5 font-bold text-brand-green">First:</span>}
                    <strong className="tabular-nums">{fmt(l.left, 1)} kg</strong>
                    <span className="text-brand-muted"> received {formatDate(l.received_on)}{l.partner ? ` from ${l.partner}` : ''}</span>
                  </span>
                  <span className={`text-xs font-semibold ${bad ? 'text-red-700' : soon ? 'text-[#B4441B]' : 'text-brand-muted'}`}>
                    {l.expiry_date ? `${bad ? 'Expired' : 'Date'} ${formatDate(l.expiry_date)}${l.daysLeft != null ? ` (${bad ? `${-l.daysLeft} days ago` : `${l.daysLeft} days left`})` : ''}` : 'No date'}
                  </span>
                </div>
              )
            })}
            {state.lots.length > shown.length && <p className="text-xs text-brand-muted">+ {state.lots.length - shown.length} more lot(s)</p>}
          </div>
          {expired.length > 0 && reason === 'distribution' && (
            <p className="mt-3 flex items-start gap-2 text-xs font-semibold text-red-700">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {fmt(expired.reduce((a, l) => a + l.left, 0), 1)} kg is past its date. Don't distribute it: record it as spoilage (or check the date if it's best-before).
            </p>
          )}
        </>
      )}
    </motion.div>
  )
}
