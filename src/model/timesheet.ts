import { sessionsByProject, spentByProject } from './brief.js'
import { projectsOf } from './doc.js'
import type { Doc, Node } from './types.js'

/*
 * The timesheet's month and its rows, lifted from the old board's modal: the
 * session clock's sessions on the trail, added up by folder, beside everything
 * ever logged. Pure.
 */

/** `key` is `YYYY-MM`, `label` `dec 2026`; `from` (inclusive) and `to` (exclusive) are local bounds, ms. */
export type Month = { key: string; label: string; from: number; to: number }

const NAMES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const monthAt = (year: number, month: number): Month => ({
  key: `${year}-${String(month + 1).padStart(2, '0')}`,
  label: `${NAMES[month]} ${year}`,
  from: new Date(year, month, 1).getTime(),
  to: new Date(year, month + 1, 1).getTime(),
})

/** No word: this month. `nov`: the latest November not after this month. `2026-11`: that month. Anything else: null. */
export function monthOf(word: string | undefined, now: number): Month | null {
  const d = new Date(now)
  if (word === undefined) return monthAt(d.getFullYear(), d.getMonth())
  const w = word.trim().toLowerCase()
  const ym = /^(\d{4})-(\d{2})$/.exec(w)
  if (ym) {
    const m = Number(ym[2])
    return m >= 1 && m <= 12 && Number(ym[1]) >= 1000 ? monthAt(Number(ym[1]), m - 1) : null
  }
  const at = FULL.includes(w) ? FULL.indexOf(w) : NAMES.indexOf(w)
  if (at < 0) return null
  return monthAt(at > d.getMonth() ? d.getFullYear() - 1 : d.getFullYear(), at)
}

/** Seconds, in the month and in all. */
export type TimeRow = { project: Node; month: number; all: number }

/** One row per folder that has time in the month or ever, in directory order, with the totals. */
export function timesheetRows(doc: Doc, m: Month): { rows: TimeRow[]; month: number; all: number } {
  const month = new Map(sessionsByProject(doc, m.from, m.to).map((t) => [t.project.id, t.seconds]))
  const all = new Map(spentByProject(doc).map((t) => [t.project.id, t.seconds]))
  const rows = projectsOf(doc)
    .map((project) => ({ project, month: month.get(project.id) ?? 0, all: all.get(project.id) ?? 0 }))
    .filter((r) => r.month > 0 || r.all > 0)
  return { rows, month: rows.reduce((s, r) => s + r.month, 0), all: rows.reduce((s, r) => s + r.all, 0) }
}

/** Hours to a decimal, the way an invoice wants them: `1.03`; `—` for none. */
export function hoursOf(seconds: number): string {
  return seconds ? (seconds / 3600).toFixed(2) : '—'
}

