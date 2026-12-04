import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Plus, Save, Trash2, Lock } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { PERMISSIONS } from '../../lib/permissions'
import { PageHeader } from '../../components/ui'

const GROUPS = [...new Set(PERMISSIONS.map((p) => p.group))]

export default function Roles() {
  const { refreshProfile } = useAuth()
  const [roles, setRoles] = useState([])
  const [draft, setDraft] = useState({}) // roleId -> permissions[] being edited
  const [newRole, setNewRole] = useState({ name: '', description: '' })
  const [message, setMessage] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('roles').select('*').order('is_system', { ascending: false }).order('name')
    if (error) setMessage({ tone: 'error', text: error.message })
    setRoles(data || [])
    setDraft({})
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const permsOf = (r) => draft[r.id] ?? r.permissions
  const toggle = (r, key) => {
    const current = permsOf(r)
    setDraft((d) => ({ ...d, [r.id]: current.includes(key) ? current.filter((k) => k !== key) : [...current, key] }))
  }

  const run = async (fn, okText) => {
    setBusy(true)
    setMessage(null)
    const { error } = await fn()
    setBusy(false)
    if (error) return setMessage({ tone: 'error', text: error.message })
    setMessage({ tone: 'ok', text: okText })
    await load()
    refreshProfile()
  }

  const save = (r) => run(() => supabase.from('roles').update({ permissions: permsOf(r) }).eq('id', r.id), `Saved ${r.name}.`)
  const remove = (r) => {
    if (!window.confirm(`Delete the role "${r.name}"? Users with this role lose their access until they get a new role.`)) return
    run(() => supabase.from('roles').delete().eq('id', r.id), `Deleted ${r.name}.`)
  }
  const create = (e) => {
    e.preventDefault()
    if (!newRole.name.trim()) return
    run(
      () => supabase.from('roles').insert({ name: newRole.name.trim(), description: newRole.description.trim() || null, permissions: [] }),
      `Created ${newRole.name}. Tick its permissions below and save.`,
    ).then(() => setNewRole({ name: '', description: '' }))
  }

  return (
    <div>
      <PageHeader eyebrow="Admin" title="Roles" subtitle="A role is a set of permissions. Give each user one role on the Users page." />

      <AnimatePresence>
        {message && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className={`mb-4 rounded-xl px-4 py-3 text-sm ${message.tone === 'error' ? 'bg-red-100 text-red-800' : 'bg-brand-green/10 text-brand-green'}`}
          >
            {message.text}
          </motion.div>
        )}
      </AnimatePresence>

      <form onSubmit={create} className="card mb-6 flex flex-col gap-3 p-5 md:flex-row md:items-end">
        <label className="flex-1">
          <span className="mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-brand-muted">New role name</span>
          <input className="input" value={newRole.name} onChange={(e) => setNewRole((r) => ({ ...r, name: e.target.value }))} placeholder="e.g. Farm Supervisor" />
        </label>
        <label className="flex-[2]">
          <span className="mb-1 block text-xs font-bold uppercase tracking-[0.12em] text-brand-muted">Description</span>
          <input className="input" value={newRole.description} onChange={(e) => setNewRole((r) => ({ ...r, description: e.target.value }))} placeholder="What this person does" />
        </label>
        <button className="btn-orange" disabled={busy || !newRole.name.trim()}><Plus size={16} /> Add role</button>
      </form>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {roles.map((r, i) => {
          const dirty = draft[r.id] !== undefined
          return (
            <motion.div key={r.id} className="card p-5" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="flex items-center gap-2 text-lg font-bold">
                    {r.name} {r.is_system && <Lock size={14} className="text-brand-muted" title="System role" />}
                  </p>
                  <p className="text-sm text-brand-muted">{r.description || 'No description'}</p>
                </div>
                <div className="flex gap-2">
                  {!r.is_system && (
                    <button className="btn-ghost px-3" onClick={() => remove(r)} disabled={busy} aria-label={`Delete ${r.name}`}><Trash2 size={15} /></button>
                  )}
                  <button className="btn-primary" onClick={() => save(r)} disabled={busy || !dirty}><Save size={15} /> Save</button>
                </div>
              </div>

              {GROUPS.map((g) => (
                <div key={g} className="mb-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-brand-green">{g}</p>
                  <div className="flex flex-wrap gap-2">
                    {PERMISSIONS.filter((p) => p.group === g).map((p) => {
                      const on = permsOf(r).includes(p.key)
                      const locked = r.is_system && r.name === 'Admin' && p.key === 'admin.manage'
                      return (
                        <button
                          key={p.key}
                          type="button"
                          disabled={locked}
                          onClick={() => toggle(r, p.key)}
                          className={`rounded-pill border px-3 py-1.5 text-xs font-semibold transition-colors ${
                            on ? 'border-brand-ink bg-brand-ink text-white' : 'border-brand-line bg-white text-brand-muted hover:border-brand-ink/40'
                          } ${locked ? 'cursor-not-allowed opacity-70' : ''}`}
                        >
                          {p.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </motion.div>
          )
        })}
      </div>
    </div>
  )
}
