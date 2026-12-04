import { useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { useParams, useSearchParams } from 'react-router-dom'
import { CalendarDays } from 'lucide-react'
import { WORKSPACES } from '../lib/workspaces'
import { typesFor } from '../lib/recordTypes'
import { thisMonth } from '../lib/dates'
import { useAuth } from '../context/AuthContext'
import { PageHeader } from '../components/ui'
import RecordForm from '../components/records/RecordForm'
import RecordTable from '../components/records/RecordTable'

export default function DataEntry() {
  const { workspace } = useParams()
  const ws = WORKSPACES[workspace]
  const types = typesFor(workspace)
  const [params, setParams] = useSearchParams()
  const type = types.find((t) => t.key === params.get('type')) || types[0]
  const { can } = useAuth()

  const [month, setMonth] = useState(thisMonth())
  const [editing, setEditing] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const formRef = useRef(null)

  const pick = (key) => {
    setEditing(null)
    setParams({ type: key }, { replace: true })
  }

  const startEdit = (row) => {
    setEditing(row)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div>
      <PageHeader
        eyebrow={ws.name}
        title="Data entry"
        subtitle="Pick what you're recording. Each form matches a tab of the stock officer's spreadsheet, with dropdowns and checks added."
      />

      {/* Record type pills */}
      <div className="mb-6">
        <div className="inline-flex flex-wrap gap-1 rounded-[24px] bg-brand-paper p-1 shadow-card">
          {types.map((t) => (
            <button
              key={t.key}
              onClick={() => pick(t.key)}
              className={`relative whitespace-nowrap rounded-pill px-4 py-2 text-sm font-semibold ${type.key === t.key ? 'text-white' : 'text-brand-muted hover:text-brand-ink'}`}
            >
              {type.key === t.key && (
                <motion.span layoutId="entry-type" className="absolute inset-0 rounded-pill bg-brand-green" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />
              )}
              <span className="relative z-10">{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div ref={formRef} className="scroll-mt-6">
        <motion.div key={type.key} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
          <RecordForm
            type={type}
            editing={editing}
            onSaved={() => {
              setEditing(null)
              setRefreshKey((k) => k + 1)
            }}
            onCancelEdit={() => setEditing(null)}
          />
        </motion.div>
      </div>

      <div className="mb-3 mt-8 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-bold uppercase tracking-[0.12em] text-brand-green">Saved records</p>
        <label className="flex items-center gap-2 rounded-pill bg-brand-paper px-3 py-1.5 shadow-card">
          <CalendarDays size={16} className="text-brand-muted" />
          <span className="text-sm text-brand-muted">Month</span>
          <input type="month" className="bg-transparent text-sm font-semibold outline-none" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        </label>
      </div>

      <RecordTable
        type={type}
        month={month}
        refreshKey={refreshKey}
        editingId={editing?.id}
        onEdit={startEdit}
        canEdit={can(`${workspace}.edit`)}
        canDelete={can('admin.manage')}
      />
    </div>
  )
}
