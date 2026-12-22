import { byId, cardOf } from '../model/doc'
import { isDraft, readDraft } from '../model/draft'
import type { Doc, Node, Note } from '../model/types'

/*
 * What waits in inbox/, as one list of lines. A kind of line is a member of
 * `InboxLine`, gets its place in `inboxLines` and its look in `LINES`
 * (InboxLines.tsx); the spine's dot, `i`, `inbox/NAME` on the prompt line and
 * the step to the next line all read the list, so they need nothing more.
 * Pure: a report's words are only ever text here.
 */

/** A report an agent left, from the PC helper or from this browser's own inbox. `key` names it for good: the same report from both is one. */
export type Report = { key: string; at: number; taskId?: number; text: string }
type Words = Omit<Report, 'key'>

export type InboxLine = { kind: 'report'; id: string; report: Report; task: Node | undefined } | { kind: 'draft'; id: string; note: Note }

const REPORT = 'report:'

/** Is `ui.draft` on a report (else it is a note's id)? */
export const isReportKey = (id: string): boolean => id.startsWith(REPORT)

/** The report by what it says, for which task and when: an id would differ between the helper's copy and this browser's. */
export function reportKey(r: Words): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < r.text.length; i++) hash = Math.imul(hash ^ r.text.charCodeAt(i), 0x01000193)
  return `${REPORT}${r.at}:${r.taskId ?? 0}:${r.text.length}:${(hash >>> 0).toString(36)}`
}

/** Every report from both places that nobody has answered, each once, oldest first. */
export function waitingReports(local: readonly Words[], helper: ReadonlyArray<Words & { id?: string }>, answered: (key: string) => boolean): Report[] {
  const out = new Map<string, Report>()
  for (const { at, taskId, text } of [...helper, ...local]) {
    const r = { at, text, ...(taskId !== undefined && { taskId }) }
    const key = reportKey(r)
    if (!out.has(key) && !answered(key)) out.set(key, { key, ...r })
  }
  return [...out.values()].sort((a, b) => a.at - b.at)
}

export const sameReports = (a: readonly Report[], b: readonly Report[]): boolean => a.length === b.length && a.every((r, i) => r.key === b[i].key)

/** The card a report is for: none when it named no task, or one that is gone, or a folder. */
export function taskOf(doc: Doc, r: Report): Node | undefined {
  const node = byId(doc, r.taskId ?? null)
  return node && node.parent !== null ? (cardOf(doc, node.id) ?? node) : undefined
}

/** The lines of inbox/, top down: reports (a line each), then drafts (which show what they hold). */
export function inboxLines(doc: Doc, reports: readonly Report[]): InboxLine[] {
  return [
    ...reports.map((report): InboxLine => ({ kind: 'report', id: report.key, report, task: taskOf(doc, report) })),
    ...doc.notes.filter(isDraft).map((note): InboxLine => ({ kind: 'draft', id: note.id, note })),
  ]
}

/** What `inbox/NAME` on the prompt line calls it. VOICE `report-line`. */
export function lineName(line: InboxLine): string {
  if (line.kind === 'draft') return readDraft(line.note.text).name
  return line.task ? line.task.title.trim() || '_' : 'no task'
}

/** Where the keys go when a line leaves: the one below it, else the one above, else none. */
export function nextLine(lines: readonly InboxLine[], id: string): string | null {
  const at = lines.findIndex((l) => l.id === id)
  return at < 0 ? null : (lines[at + 1]?.id ?? lines[at - 1]?.id ?? null)
}

/** `now`, `4m`, `2h`, `3d`; nothing for a report that says no time. VOICE `report-line`. */
export function ageWord(at: number, now: number): string {
  if (!at) return ''
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  return minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`
}
