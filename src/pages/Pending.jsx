import { motion } from 'framer-motion'
import { Navigate } from 'react-router-dom'
import { Clock, XCircle, Ban, RefreshCw } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { Avatar, Logo, Spinner } from '../components/ui'

const MESSAGES = {
  pending: {
    icon: Clock,
    title: 'Waiting for approval',
    text: 'Your account has been created. An admin needs to approve it and give you a role before you can enter. Check back once they let you know.',
    tone: 'bg-brand-orange/15 text-[#8a5a00]',
  },
  rejected: {
    icon: XCircle,
    title: 'Access not approved',
    text: 'An admin did not approve this account. If you think this is a mistake, contact your supervisor.',
    tone: 'bg-red-100 text-red-700',
  },
  disabled: {
    icon: Ban,
    title: 'Account disabled',
    text: 'Your access has been turned off by an admin. Contact your supervisor to have it restored.',
    tone: 'bg-brand-ink/10 text-brand-ink',
  },
}

export default function Pending() {
  const { session, profile, loading, signOut, refreshProfile } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <Spinner label="Setting up your account…" />
  if (profile.status === 'approved') return <Navigate to="/" replace />

  const m = MESSAGES[profile.status] || MESSAGES.pending
  const Icon = m.icon

  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-cream p-6">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="card w-full max-w-md p-8 text-center"
      >
        <Logo className="mx-auto h-12" />
        <div className={`mx-auto mt-8 flex h-14 w-14 items-center justify-center rounded-full ${m.tone}`}>
          <Icon size={26} />
        </div>
        <h1 className="mt-4 text-xl font-extrabold">{m.title}</h1>
        <p className="mt-2 text-sm text-brand-muted">{m.text}</p>

        <div className="mt-6 flex items-center justify-center gap-3 rounded-pill bg-brand-cream px-4 py-2">
          <Avatar profile={profile} size="h-8 w-8" />
          <span className="truncate text-sm font-semibold">{profile.email}</span>
        </div>

        <div className="mt-6 flex justify-center gap-2">
          <button onClick={refreshProfile} className="btn-ghost"><RefreshCw size={15} /> Check again</button>
          <button onClick={signOut} className="btn-primary">Sign out</button>
        </div>
      </motion.div>
    </div>
  )
}
