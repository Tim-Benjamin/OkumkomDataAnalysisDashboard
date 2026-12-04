import { useCallback, useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Check, X, Ban, RotateCcw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Avatar, PageHeader, StatusBadge } from '../../components/ui'

const TABS = [
  { key: 'pending', label: 'Waiting', match: (s) => s === 'pending' },
  { key: 'approved', label: 'Active', match: (s) => s === 'approved' },
  { key: 'other', label: 'Rejected / disabled', match: (s) => s === 'rejected' || s === 'disabled' },
]

export default function Users() {
  const { profile: me, refreshProfile } = useAuth()
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [tab, setTab] = useState('pending')
  const [picked, setPicked] = useState({}) // userId -> roleId chosen in the dropdown
  const [busy, setBusy] = useState(null)
  const [message, setMessage] = useState(null)

  const load = useCallback(async () => {
    const [{ data: u, error: e1 }, { data: r, error: e2 }] = await Promise.all([
      supabase.from('profiles').select('id, email, full_name, avatar_url, status, role_id, created_at, approved_at').order('created_at', { ascending: false }),
      supabase.from('roles').select('id, name').order('name'),
    ])
    if (e1 || e2) setMessage({ tone: 'error', text: (e1 || e2).message })
    setUsers(u || [])
    setRoles(r || [])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const counts = useMemo(() => Object.fromEntries(TABS.map((t) => [t.key, users.filter((u) => t.match(u.status)).length])), [users])
  const visible = users.filter((u) => TABS.find((t) => t.key === tab).match(u.status))

  const update = async (user, changes, doneText) => {
    setBusy(user.id)
    setMessage(null)
    const { error } = await supabase.from('profiles').update(changes).eq('id', user.id)
    setBusy(null)
    if (error) {
      setMessage({ tone: 'error', text: error.message })
      return
    }
    setMessage({ tone: 'ok', text: doneText })
    await load()
    if (user.id === me.id) refreshProfile()
  }

  const roleFor = (u) => picked[u.id] ?? u.role_id ?? ''

  const approve = (u) => {
    const roleId = roleFor(u)
    if (!roleId) {
      setMessage({ tone: 'error', text: 'Choose a role before approving.' })
      return
    }
    update(u, { status: 'approved', role_id: roleId, approved_by: me.id, approved_at: new Date().toISOString() }, `${u.email} can now sign in.`)
  }

  return (
    <div>
      <PageHeader eyebrow="Admin" title="Users" subtitle="Approve new Google sign-ins, set each person's role, or turn access off." />

      <div className="mb-5 inline-flex flex-wrap gap-1 rounded-pill bg-brand-paper p-1 shadow-card">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`relative rounded-pill px-4 py-1.5 text-sm font-semibold ${tab === t.key ? 'text-white' : 'text-brand-muted hover:text-brand-ink'}`}
          >
            {tab === t.key && <motion.span layoutId="users-tab" className="absolute inset-0 rounded-pill bg-brand-ink" transition={{ type: 'spring', stiffness: 420, damping: 34 }} />}
            <span className="relative z-10">
              {t.label} <span className={tab === t.key ? 'text-brand-orange' : ''}>{counts[t.key]}</span>
            </span>
          </button>
        ))}
      </div>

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

      <div className="card overflow-hidden">
        {visible.length === 0 ? (
          <p className="p-8 text-center text-sm text-brand-muted">No one here.</p>
        ) : (
          <ul className="divide-y divide-brand-line/70">
            {visible.map((u, i) => {
              const isMe = u.id === me.id
              return (
                <motion.li
                  key={u.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                  className="flex flex-col gap-3 p-4 md:flex-row md:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar profile={u} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {u.full_name || 'No name'} {isMe && <span className="text-xs text-brand-muted">(you)</span>}
                      </p>
                      <p className="truncate text-sm text-brand-muted">{u.email}</p>
                    </div>
                    <StatusBadge status={u.status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      className="input w-48"
                      value={roleFor(u)}
                      disabled={isMe || busy === u.id}
                      onChange={(e) => {
                        const roleId = e.target.value
                        setPicked((p) => ({ ...p, [u.id]: roleId }))
                        if (u.status === 'approved' && roleId) update(u, { role_id: roleId }, `Role updated for ${u.email}.`)
                      }}
                    >
                      <option value="">Choose a role…</option>
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>

                    {!isMe && u.status === 'pending' && (
                      <>
                        <button className="btn-green" disabled={busy === u.id} onClick={() => approve(u)}><Check size={15} /> Approve</button>
                        <button className="btn-ghost" disabled={busy === u.id} onClick={() => update(u, { status: 'rejected' }, `${u.email} was rejected.`)}><X size={15} /> Reject</button>
                      </>
                    )}
                    {!isMe && u.status === 'approved' && (
                      <button className="btn-ghost" disabled={busy === u.id} onClick={() => update(u, { status: 'disabled' }, `${u.email} can no longer sign in.`)}><Ban size={15} /> Disable</button>
                    )}
                    {!isMe && (u.status === 'rejected' || u.status === 'disabled') && (
                      <button className="btn-green" disabled={busy === u.id} onClick={() => approve(u)}><RotateCcw size={15} /> Approve</button>
                    )}
                  </div>
                </motion.li>
              )
            })}
          </ul>
        )}
      </div>
      <p className="mt-3 text-xs text-brand-muted">You can't change your own role or status. Another admin has to do it, so the system is never left without an admin.</p>
    </div>
  )
}
