import { AlertTriangle, CheckCircle2, Search } from 'lucide-react'

// Gap alerts from lib/gaps.js. `empty` is shown when there are none (omit to hide the card).
export default function GapList({ gaps, title = 'Possible gaps', subtitle, empty }) {
  if (!gaps) return null
  if (!gaps.length) {
    if (!empty) return null
    return (
      <div className="card mb-4 p-5">
        <p className="flex items-center gap-2 font-bold"><CheckCircle2 size={17} className="text-brand-green" /> {title}</p>
        <p className="mt-1 text-sm text-brand-muted">{empty}</p>
      </div>
    )
  }
  const warn = gaps.filter((g) => g.level === 'warn').length
  return (
    <div className="card mb-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="flex items-center gap-2 font-bold"><Search size={17} className="text-brand-orange-dark" /> {title}</p>
        {warn > 0 && <span className="badge bg-brand-orange/20 text-[#7a4f00]">{warn} likely missing</span>}
        {gaps.length - warn > 0 && <span className="badge bg-brand-cream text-brand-ink">{gaps.length - warn} to check</span>}
      </div>
      {subtitle && <p className="mt-1 text-xs text-brand-muted">{subtitle}</p>}
      <ul className="mt-3 flex flex-col gap-2">
        {gaps.map((g, i) => (
          <li key={i} className={`rounded-xl px-3 py-2 text-sm ${g.level === 'warn' ? 'bg-brand-orange/10' : 'bg-brand-cream/70'}`}>
            <p className="flex items-center gap-2 font-semibold">
              <AlertTriangle size={14} className={g.level === 'warn' ? 'text-[#C97A00]' : 'text-brand-muted'} /> {g.title}
            </p>
            <p className="pl-6 text-xs text-brand-ink/75">{g.detail}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
