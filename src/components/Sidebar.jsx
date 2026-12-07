import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, PenLine, Upload, BarChart3, Users, ShieldCheck, ChevronRight, LogOut, X, ClipboardCheck, Layers, Gift, FileText, History, GitMerge } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { WORKSPACES, WORKSPACE_KEYS } from '../lib/workspaces'
import { Avatar, LogoMark } from './ui'

export const SIDEBAR_COLLAPSED = 72
export const SIDEBAR_EXPANDED = 236

const SECTIONS = [
  { key: 'overview', label: 'Overview', icon: LayoutDashboard, perm: 'view' },
  { key: 'entry', label: 'Data entry', icon: PenLine, perm: 'edit' },
  { key: 'import', label: 'Import', icon: Upload, perm: 'import' },
  { key: 'reports', label: 'Reports', icon: BarChart3, perm: 'view' },
  { key: 'batches', label: 'Batches', icon: Layers, perm: 'view', only: 'bsf' },
  { key: 'donors', label: 'Donors', icon: Gift, perm: 'view', only: 'ffaa' },
]
const sectionsFor = (ws) => SECTIONS.filter((s) => !s.only || s.only === ws)

const ADMIN_LINKS = [
  { to: '/admin/users', label: 'Users', icon: Users },
  { to: '/admin/roles', label: 'Roles', icon: ShieldCheck },
  { to: '/admin/names', label: 'Names and duplicates', icon: GitMerge },
]

const spring = { type: 'spring', stiffness: 420, damping: 34 }

// Label bubble shown to the right of an icon when the sidebar is collapsed.
// Rendered in a portal so the scrollable nav doesn't clip it.
function Tip({ show, anchor, children }) {
  const [pos, setPos] = useState(null)
  useEffect(() => {
    if (show && anchor.current) {
      const r = anchor.current.getBoundingClientRect()
      setPos({ top: r.top + r.height / 2, left: r.right + 12 })
    }
  }, [show, anchor])
  return createPortal(
    <AnimatePresence>
      {show && pos && (
        <motion.div
          initial={{ opacity: 0, x: -6 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -4 }}
          transition={{ duration: 0.14 }}
          style={{ top: pos.top, left: pos.left }}
          className="pointer-events-none fixed z-[70] -translate-y-1/2 whitespace-nowrap rounded-pill bg-brand-ink px-3 py-1.5 text-xs font-semibold text-white shadow-lg"
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function NavItem({ to, icon: Icon, label, expanded, onNavigate, idPrefix }) {
  const ref = useRef(null)
  const [hover, setHover] = useState(false)
  return (
    <NavLink
      ref={ref}
      to={to}
      onClick={onNavigate}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-label={label}
      className="block outline-none"
    >
      {({ isActive }) => (
        <motion.div
          whileHover={{ scale: expanded ? 1 : 1.06 }}
          whileTap={{ scale: 0.95 }}
          className={`relative flex h-11 items-center rounded-pill text-sm font-semibold transition-colors ${
            expanded ? 'gap-3 px-3.5' : 'mx-auto w-11 justify-center'
          } ${isActive ? 'text-brand-ink' : 'text-white/80 hover:bg-white/10 hover:text-white'}`}
        >
          {isActive && <motion.div layoutId={`${idPrefix}-nav-active`} className="absolute inset-0 rounded-pill bg-brand-orange shadow-[0_6px_16px_rgba(255,169,1,0.35)]" transition={spring} />}
          <Icon size={19} className="relative z-10 shrink-0" />
          {expanded && (
            <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 }} className="relative z-10 whitespace-nowrap">
              {label}
            </motion.span>
          )}
          <Tip show={hover && !expanded} anchor={ref}>{label}</Tip>
        </motion.div>
      )}
    </NavLink>
  )
}

function WorkspaceButton({ ws, active, expanded, onClick, idPrefix }) {
  const ref = useRef(null)
  const [hover, setHover] = useState(false)
  const Icon = ws.icon
  return (
    <motion.button
      ref={ref}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      whileTap={{ scale: 0.94 }}
      aria-label={ws.name}
      className={`relative flex h-10 items-center justify-center gap-2 rounded-pill text-xs font-bold transition-colors ${
        expanded ? 'flex-1' : 'mx-auto w-10'
      } ${active ? 'text-brand-green' : 'text-white/70 hover:text-white'}`}
    >
      {active && <motion.div layoutId={`${idPrefix}-ws-active`} className="absolute inset-0 rounded-pill bg-brand-cream" transition={spring} />}
      <Icon size={17} className="relative z-10 shrink-0" />
      {expanded && <span className="relative z-10">{ws.short}</span>}
      <Tip show={hover && !expanded} anchor={ref}>{ws.name}</Tip>
    </motion.button>
  )
}

function UserMenu({ expanded }) {
  const { profile, signOut } = useAuth()
  const ref = useRef(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)

  useEffect(() => {
    if (!open) return
    const r = ref.current.getBoundingClientRect()
    setPos({ bottom: window.innerHeight - r.bottom, left: r.right + 12 })
    const close = (e) => !ref.current?.contains(e.target) && !e.target.closest?.('[data-user-menu]') && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  if (expanded) {
    return (
      <div className="flex items-center gap-2.5 rounded-[20px] bg-brand-green-dark/60 p-1.5">
        <Avatar profile={profile} size="h-9 w-9" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold">{profile?.full_name || profile?.email}</p>
          <p className="truncate text-[11px] text-brand-orange">{profile?.role?.name}</p>
        </div>
        <button onClick={signOut} className="rounded-full p-2 text-white/75 hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
          <LogOut size={16} />
        </button>
      </div>
    )
  }

  return (
    <>
      <motion.button ref={ref} onClick={() => setOpen((o) => !o)} whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.94 }} className="mx-auto block rounded-full ring-2 ring-brand-orange/0 transition hover:ring-brand-orange" aria-label="Account">
        <Avatar profile={profile} size="h-10 w-10" />
      </motion.button>
      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              data-user-menu
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -4 }}
              style={{ bottom: pos.bottom, left: pos.left }}
              className="fixed z-[70] w-56 rounded-2xl bg-brand-ink p-3 text-white shadow-xl"
            >
              <p className="truncate text-sm font-semibold">{profile?.full_name || profile?.email}</p>
              <p className="truncate text-xs text-white/60">{profile?.email}</p>
              <p className="mt-1 text-xs text-brand-orange">{profile?.role?.name}</p>
              <button onClick={signOut} className="mt-3 flex w-full items-center gap-2 rounded-pill bg-white/10 px-3 py-2 text-sm font-semibold hover:bg-white/15">
                <LogOut size={15} /> Sign out
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

export default function Sidebar({ expanded, onToggle, mobileOpen, onCloseMobile, onHoverChange }) {
  const { can } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const parts = location.pathname.split('/').filter(Boolean)
  const currentWs = WORKSPACES[parts[0]] ? parts[0] : null
  const currentSection = currentWs ? parts[1] || 'overview' : 'overview'
  const allowedWs = WORKSPACE_KEYS.filter((k) => can(`${k}.view`))

  const switchTo = (ws) => {
    const section = sectionsFor(ws).find((s) => s.key === currentSection)
    navigate(`/${ws}/${section && can(`${ws}.${section.perm}`) ? currentSection : 'overview'}`)
    onCloseMobile?.()
  }

  const renderContent = (idPrefix, show) => (
    <div className="flex h-full flex-col rounded-[28px] bg-brand-green py-3 text-white shadow-[0_18px_40px_rgba(7,92,67,0.30)]">
      {/* Brand */}
      <div className={`flex h-12 shrink-0 items-center ${show ? 'gap-3 px-3' : 'justify-center'}`}>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-cream">
          <LogoMark className="h-7 w-7" />
        </div>
        {show && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="leading-tight">
            <p className="text-sm font-extrabold tracking-wide">OKUMKOM</p>
            <p className="text-[10px] font-semibold tracking-[0.12em] text-brand-orange">DATA DASHBOARD</p>
          </motion.div>
        )}
        {mobileOpen && (
          <button onClick={onCloseMobile} className="ml-auto rounded-full p-2 hover:bg-white/10" aria-label="Close menu">
            <X size={18} />
          </button>
        )}
      </div>

      {/* Workspace switch */}
      {allowedWs.length > 0 && (
        <div className={`mt-4 shrink-0 ${show ? 'px-3' : 'px-2'}`}>
          <div className={`rounded-[22px] bg-brand-green-dark/60 p-1 ${show ? 'flex gap-1' : 'flex flex-col gap-1'}`}>
            {allowedWs.map((k) => (
              <WorkspaceButton key={k} ws={WORKSPACES[k]} active={currentWs === k} expanded={show} onClick={() => switchTo(k)} idPrefix={idPrefix} />
            ))}
          </div>
        </div>
      )}

      {/* Scrollable links: the sidebar never overflows on short screens */}
      <div className={`mt-4 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overflow-x-hidden [scrollbar-width:none] ${show ? 'px-3' : 'px-0'}`} data-lenis-prevent>
        {currentWs &&
          sectionsFor(currentWs).filter((s) => can(`${currentWs}.${s.perm}`)).map((s) => (
            <NavItem key={s.key} to={`/${currentWs}/${s.key}`} icon={s.icon} label={s.label} expanded={show} onNavigate={onCloseMobile} idPrefix={idPrefix} />
          ))}

        {(can('bsf.view') || can('ffaa.view')) && (
          <>
            <div className={`my-2 h-px bg-white/15 ${show ? 'mx-2' : 'mx-4'}`} />
            <NavItem to="/report" icon={FileText} label="Monthly report" expanded={show} onNavigate={onCloseMobile} idPrefix={idPrefix} />
            <NavItem to="/quality" icon={ClipboardCheck} label="Data quality" expanded={show} onNavigate={onCloseMobile} idPrefix={idPrefix} />
          </>
        )}
        {can('quality.edit') && (
          <NavItem to="/history" icon={History} label="Edit history" expanded={show} onNavigate={onCloseMobile} idPrefix={idPrefix} />
        )}

        {can('admin.manage') && (
          <>
            <div className={`my-2 h-px bg-white/15 ${show ? 'mx-2' : 'mx-4'}`} />
            {show && <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white/55">Admin</p>}
            {ADMIN_LINKS.map((l) => (
              <NavItem key={l.to} to={l.to} icon={l.icon} label={l.label} expanded={show} onNavigate={onCloseMobile} idPrefix={idPrefix} />
            ))}
          </>
        )}
      </div>

      <div className={`mt-3 shrink-0 ${show ? 'px-3' : 'px-2'}`}>
        <UserMenu expanded={show} />
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop */}
      <motion.aside
        className="fixed bottom-4 left-4 top-4 z-30 hidden md:block"
        initial={false}
        animate={{ width: expanded ? SIDEBAR_EXPANDED : SIDEBAR_COLLAPSED }}
        transition={{ type: 'spring', stiffness: 320, damping: 34 }}
        onMouseEnter={() => onHoverChange?.(true)}
        onMouseLeave={() => onHoverChange?.(false)}
      >
        {renderContent('desk', expanded)}

        {/* Edge toggle */}
        <motion.button
          onClick={onToggle}
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.9 }}
          className="absolute -right-3 top-[76px] z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 border-brand-cream bg-brand-orange text-brand-ink shadow-md"
          aria-label={expanded ? 'Collapse menu' : 'Expand menu'}
          title={expanded ? 'Collapse' : 'Expand'}
        >
          <motion.span animate={{ rotate: expanded ? 180 : 0 }} transition={spring} className="flex">
            <ChevronRight size={15} strokeWidth={2.75} />
          </motion.span>
        </motion.button>
      </motion.aside>

      {/* Mobile */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-brand-ink/40 md:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onCloseMobile} />
            <motion.aside
              className="fixed bottom-3 left-3 top-3 z-50 md:hidden"
              style={{ width: SIDEBAR_EXPANDED }}
              initial={{ x: -280 }}
              animate={{ x: 0 }}
              exit={{ x: -280 }}
              transition={{ type: 'spring', stiffness: 320, damping: 34 }}
            >
              {renderContent('mob', true)}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  )
}
