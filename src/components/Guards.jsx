import { Navigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { WORKSPACES, WORKSPACE_KEYS } from '../lib/workspaces'
import { Spinner } from './ui'

// Signed in AND approved by an admin.
export function RequireApproved({ children }) {
  const { session, profile, loading } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <Spinner label="Setting up your account…" />
  if (profile.status !== 'approved') return <Navigate to="/pending" replace />
  return children
}

// The workspace in the URL exists and the user may use this section of it.
export function RequireWorkspace({ need = 'view', children }) {
  const { workspace } = useParams()
  const { can } = useAuth()
  if (!WORKSPACES[workspace]) return <Navigate to="/" replace />
  if (!can(`${workspace}.${need}`)) return <NoAccess />
  return children
}

// perm: one permission, or a list where any one is enough.
export function RequirePermission({ perm, children }) {
  const { can } = useAuth()
  const ok = Array.isArray(perm) ? perm.some((p) => can(p)) : can(perm)
  return ok ? children : <NoAccess />
}

export function HomeRedirect() {
  const { can } = useAuth()
  const first = WORKSPACE_KEYS.find((k) => can(`${k}.view`))
  if (first) return <Navigate to={`/${first}/overview`} replace />
  if (can('admin.manage')) return <Navigate to="/admin/users" replace />
  return <NoAccess />
}

export function NoAccess() {
  return (
    <div className="card mx-auto mt-16 max-w-md p-8 text-center">
      <p className="text-lg font-bold">You don't have access to this page</p>
      <p className="mt-2 text-sm text-brand-muted">Ask an admin to add this permission to your role.</p>
    </div>
  )
}
