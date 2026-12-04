import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Outlet, useLocation } from 'react-router-dom'
import { Menu } from 'lucide-react'
import Sidebar, { SIDEBAR_COLLAPSED, SIDEBAR_EXPANDED } from './Sidebar'
import { Logo } from './ui'

// The sidebar folds itself away this long after being expanded (paused while the mouse is over it).
const AUTO_COLLAPSE_MS = 10_000

export default function AppLayout() {
  const [expanded, setExpanded] = useState(false)
  const [hovering, setHovering] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 768px)').matches)
  const location = useLocation()

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)')
    const onChange = (e) => setIsDesktop(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Auto-collapse: restart the 10 s countdown whenever the sidebar is expanded or the mouse leaves it.
  useEffect(() => {
    if (!expanded || hovering) return
    const t = setTimeout(() => setExpanded(false), AUTO_COLLAPSE_MS)
    return () => clearTimeout(t)
  }, [expanded, hovering])

  const toggle = () => setExpanded((v) => !v)

  const offset = isDesktop ? (expanded ? SIDEBAR_EXPANDED : SIDEBAR_COLLAPSED) + 32 : 0

  return (
    <div className="min-h-screen bg-brand-cream">
      <Sidebar expanded={expanded} onToggle={toggle} onHoverChange={setHovering} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      {/* Mobile top bar */}
      <div className="sticky top-0 z-20 flex items-center justify-between bg-brand-cream/90 px-4 py-3 backdrop-blur md:hidden">
        <Logo className="h-8" />
        <button onClick={() => setMobileOpen(true)} className="rounded-full bg-brand-ink p-2.5 text-white" aria-label="Open menu">
          <Menu size={18} />
        </button>
      </div>

      <motion.main
        initial={false}
        animate={{ paddingLeft: offset }}
        transition={{ type: 'spring', stiffness: 320, damping: 34 }}
        className="min-h-screen"
      >
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="mx-auto max-w-[1280px] px-4 pb-16 pt-4 md:px-6 md:pt-8"
        >
          <Outlet />
        </motion.div>
      </motion.main>
    </div>
  )
}
