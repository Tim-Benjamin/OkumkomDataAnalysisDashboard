import { motion } from 'framer-motion'

export function Logo({ className = 'h-10' }) {
  return <img src="/logo.png" alt="Okumkom Biodigital Investment Ltd" className={`${className} w-auto select-none`} draggable="false" />
}

export function LogoMark({ className = 'h-9 w-9' }) {
  return <img src="/logo-mark.png" alt="Okumkom" className={`${className} object-contain select-none`} draggable="false" />
}

export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-brand-cream">
      <motion.div
        className="h-12 w-12 rounded-full border-4 border-brand-line border-t-brand-orange"
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 0.9, ease: 'linear' }}
      />
      <p className="text-sm text-brand-muted">{label}</p>
    </div>
  )
}

export function PageHeader({ eyebrow, title, subtitle, actions }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between"
    >
      <div>
        {eyebrow && <p className="mb-1 text-xs font-bold uppercase tracking-[0.14em] text-brand-green">{eyebrow}</p>}
        <h1 className="text-2xl font-extrabold tracking-tight md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-brand-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </motion.div>
  )
}

// Staggered fade-up container for cards and sections.
export const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.07 } },
}
export const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } },
}

export function Avatar({ profile, size = 'h-9 w-9' }) {
  const name = profile?.full_name || profile?.email || '?'
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('')
  if (profile?.avatar_url) {
    return <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" className={`${size} shrink-0 rounded-full object-cover`} />
  }
  return (
    <div className={`${size} flex shrink-0 items-center justify-center rounded-full bg-brand-orange text-xs font-bold text-brand-ink`}>
      {initials}
    </div>
  )
}

const STATUS_STYLES = {
  pending: 'bg-brand-orange/15 text-[#8a5a00]',
  approved: 'bg-brand-green/[0.12] text-brand-green',
  rejected: 'bg-red-100 text-red-700',
  disabled: 'bg-brand-ink/10 text-brand-muted',
}

export function StatusBadge({ status }) {
  return <span className={`badge capitalize ${STATUS_STYLES[status] || ''}`}>{status}</span>
}

// Centered dialog. Click outside or press Escape to close.
export function Modal({ title, children, onClose, width = 'max-w-lg' }) {
  return (
    <motion.div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-brand-ink/40 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
      onKeyDown={(e) => e.key === 'Escape' && onClose?.()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8 }}
        className={`card w-full ${width} max-h-[90vh] overflow-y-auto p-6`}
        onClick={(e) => e.stopPropagation()}
        data-lenis-prevent
      >
        {title && <p className="mb-3 text-lg font-bold">{title}</p>}
        {children}
      </motion.div>
    </motion.div>
  )
}

// Green or red message line.
export function Notice({ message }) {
  if (!message) return null
  return (
    <motion.p
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      className={`mb-4 rounded-2xl px-4 py-3 text-sm ${message.tone === 'error' ? 'bg-red-100 text-red-800' : 'bg-brand-green/10 text-brand-green'}`}
    >
      {message.text}
    </motion.p>
  )
}
