// All dates are handled as plain 'YYYY-MM-DD' strings in local (Accra) time.

export const todayISO = () => new Date().toLocaleDateString('en-CA')

export const thisMonth = () => todayISO().slice(0, 7)

export function monthRange(month) {
  const [y, m] = month.split('-').map(Number)
  const start = `${month}-01`
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`
  return [start, next]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function formatDate(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.slice(0, 10).split('-')
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`
}

export function formatMonth(month) {
  const [y, m] = month.split('-')
  return `${MONTHS[Number(m) - 1]} ${y}`
}
