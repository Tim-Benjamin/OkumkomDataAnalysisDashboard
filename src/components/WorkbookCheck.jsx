import { Fragment } from 'react'
import { CheckCircle2, ClipboardList, Scale } from 'lucide-react'
import { fmt } from './charts'
import { formatMonth } from '../lib/dates'

const rowList = (rows) => (rows.length > 6 ? `${rows.slice(0, 6).join(', ')} and ${rows.length - 6} more` : rows.join(', '))
const n = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// Plain-words reasons for one difference, from the breakdown in workbookCheck.js.
function Explanation({ line, month }) {
  const p = line.parts || {}
  const u = line.unit
  const items = []
  if (p.ignored)
    items.push(
      <>
        <strong>Not counted: {fmt(p.ignored.amount, 2)} {u}</strong> in {n(p.ignored.rows.length, 'row')} the importer skipped ({p.ignored.reasons.join('; ')}): {rowList(p.ignored.rows)}. Give each one its date and batch or name in the file (or move it above the TOTAL row), then upload again.
      </>,
    )
  if (p.needsFix)
    items.push(
      <>
        <strong>Counted, but not imported until fixed: {fmt(p.needsFix.amount, 2)} {u}</strong> in {n(p.needsFix.rows.length, 'row')} marked "Needs fixing" below: {rowList(p.needsFix.rows)}.
      </>,
    )
  if (p.otherMonth)
    items.push(
      <>
        <strong>Counted, but dated outside {month ? formatMonth(month) : 'the month you chose'}: {fmt(p.otherMonth.amount, 2)} {u}</strong> in {n(p.otherMonth.rows.length, 'row')}: {rowList(p.otherMonth.rows)}. The summary tab may only cover this month, or these dates may be typing mistakes.
      </>,
    )
  if (!line.explained)
    items.push(
      items.length ? (
        <>The rows above don't account for the whole difference. Check the summary tab against the log tab: its formula may cover different rows, or the figure may be typed by hand.</>
      ) : (
        <>No skipped or problem rows explain this. Check the summary tab against the log tab: its formula may cover different rows, or the figure may be typed by hand.</>
      ),
    )
  return (
    <ul className="list-disc space-y-1 pl-5 text-xs text-brand-ink/80">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  )
}

// "Does the workbook's own total match its rows?" shown on the import screen.
export default function WorkbookCheck({ check, logged, month, compact = false }) {
  if (!check) return null
  const diffs = check.lines.filter((l) => !l.ok)
  return (
    <div className={`card mb-4 p-5 text-left ${diffs.length ? 'border-[#B4441B]/30' : ''}`}>
      <p className="flex items-center gap-2 font-bold">
        <Scale size={16} className={diffs.length ? 'text-[#B4441B]' : 'text-brand-green'} /> Workbook check
        {check.lines.length > 0 && (
          <span className={`badge ${diffs.length ? 'bg-red-100 text-red-700' : 'bg-brand-green/[0.12] text-brand-green'}`}>
            {diffs.length ? `${diffs.length} difference${diffs.length === 1 ? '' : 's'}` : 'Totals match'}
          </span>
        )}
      </p>
      <p className="text-xs text-brand-muted">
        {check.note ||
          (check.source
            ? `The "${check.source}" tab compared with what the importer read from the log tabs of this same file. Both columns come from this upload; records already in the app are not part of this check.`
            : "Each tab's TOTAL row compared with the rows above it.")}{' '}
        {!compact && diffs.length > 0 && 'Differences are logged in the discrepancy register when you import.'}
      </p>
      {check.lines.length > 0 && !compact && (
        <div className="mt-3 overflow-x-auto" data-lenis-prevent>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-brand-line text-left text-[11px] font-bold uppercase tracking-[0.08em] text-brand-muted">
                <th className="px-3 py-2">Figure</th>
                <th className="px-3 py-2 text-right">Workbook says</th>
                <th className="px-3 py-2 text-right">Rows add up to</th>
                <th className="px-3 py-2 text-right">Difference</th>
              </tr>
            </thead>
            <tbody>
              {check.lines.map((l) => (
                <Fragment key={l.label + l.where}>
                <tr className={`border-b border-brand-line/50 last:border-0 ${l.ok ? '' : 'bg-red-50/60'}`}>
                  <td className="px-3 py-2">
                    {l.label}
                    <span className="block text-[11px] text-brand-muted">{l.where}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(l.workbook, 2)} {l.unit}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(l.rows, 2)} {l.unit}</td>
                  <td className={`px-3 py-2 text-right font-semibold tabular-nums ${l.ok ? 'text-brand-green' : 'text-red-700'}`}>
                    {l.ok ? <CheckCircle2 size={15} className="ml-auto" /> : `${l.diff > 0 ? '+' : ''}${fmt(l.diff, 2)} ${l.unit}`}
                  </td>
                </tr>
                {!l.ok && l.parts && (
                  <tr className="border-b border-brand-line/50 bg-red-50/30 last:border-0">
                    <td colSpan={4} className="px-3 pb-3 pt-1">
                      <Explanation line={l} month={month} />
                    </td>
                  </tr>
                )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {logged && (
        <p className={`mt-3 flex items-center gap-2 text-xs font-semibold ${logged.error ? 'text-red-700' : 'text-brand-green'}`}>
          <ClipboardList size={14} />
          {logged.error
            ? `Could not log the differences: ${logged.error}`
            : logged.added
              ? `${logged.added} difference${logged.added === 1 ? '' : 's'} logged in the discrepancy register (Data quality page), follow-up due in 2 working days.`
              : logged.existing
                ? 'These differences were already in the discrepancy register.'
                : null}
        </p>
      )}
    </div>
  )
}
