import { sessionText } from './brief.js'
import { byId, logEvent, updateNode } from './doc.js'
import type { Doc } from './types.js'

/*
 * The session clock's booking: one task at a time, from when it was started.
 * The clock itself lives in localStorage (`vault:session`, src/session/useSession.ts),
 * shared by the home and /classic/; the seconds reach the board only when it
 * stops, here, written as the old board's stopSession wrote them.
 */

export type Session = { id: number; startedAt: number }

/**
 * Adds the seconds, rounded to the nearest whole one (as /classic/'s
 * `useSession.stop` rounds them, so both book the same time for the one shared
 * clock), to the task's `spent`, touches it, and leaves the `note` line
 * `session 1h 02m` the timesheet reads (in the month it stopped). Same doc and
 * 0 when the task is gone or the time rounds to nothing (under half a second).
 */
export function bookSession(doc: Doc, s: Session, at: number): { doc: Doc; seconds: number } {
  const node = byId(doc, s.id)
  const seconds = Math.round((at - s.startedAt) / 1000)
  if (!node || !(seconds >= 1)) return { doc, seconds: 0 }
  const spent = updateNode(doc, s.id, { spent: (node.spent ?? 0) + seconds, touched: at })
  return { doc: logEvent(spent, 'note', sessionText(seconds), s.id, at), seconds }
}

/** The running time: `0:42:10`, `26:03:10` (whole seconds; the hours are never wrapped). */
export function clockFace(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`
}

/** A bridge merge that moved the clocked task's id: the clock goes with it, from the same start. Else the same session. */
export function followSession(s: Session | null, moved: ReadonlyMap<number, number> | undefined): Session | null {
  const to = s && moved?.get(s.id)
  return s && to != null ? { id: to, startedAt: s.startedAt } : s
}
