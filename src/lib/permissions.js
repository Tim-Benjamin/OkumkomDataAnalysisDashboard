// Every permission the app understands. Keep in sync with supabase/migrations/001_auth_roles.sql
export const PERMISSIONS = [
  { key: 'bsf.view', group: 'Okumkom BSF Farm', label: 'View workspace and reports' },
  { key: 'bsf.edit', group: 'Okumkom BSF Farm', label: 'Add and edit records' },
  { key: 'bsf.import', group: 'Okumkom BSF Farm', label: 'Import spreadsheets' },
  { key: 'ffaa.view', group: 'Food For All Africa', label: 'View workspace and reports' },
  { key: 'ffaa.edit', group: 'Food For All Africa', label: 'Add and edit records' },
  { key: 'ffaa.import', group: 'Food For All Africa', label: 'Import spreadsheets' },
  { key: 'quality.edit', group: 'Data quality', label: 'Manage data sources and the KPI tracker' },
  { key: 'admin.manage', group: 'Administration', label: 'Approve users and manage roles' },
]

export function hasPermission(profile, perm) {
  if (!profile || profile.status !== 'approved') return false
  const perms = profile.role?.permissions || []
  return perms.includes('admin.manage') || perms.includes(perm)
}
