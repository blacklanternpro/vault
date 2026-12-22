import { lastLaneMoves } from './board.js'
import { boardCards, byId, daysUntil, staleCards } from './doc.js'
import type { Doc, Node } from './types.js'

/*
 * The weekly review's four lists, lifted from the old board's Review: what got
 * done, what has stopped moving, what is coming due, what has been left to rot.
 * Pure.
 */

export const STUCK_DAYS = 7
export const ROT_DAYS = 28

const DAY = 86_400_000
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export type Review = { done: Array<{ node: Node; at: number }>; stuck: Node[]; due: Node[]; rotting: Node[] }

/**
 * done: cards whose last lane move went to DONE in the last seven days (the
 * app's `→ DONE` or the helper's `moved to DONE`), newest first, each once.
 * stuck: untouched 7 to 27 days. rotting: 28 or more.
 * due: live cards due within seven days, overdue first.
 */
export function reviewOf(doc: Doc, now: number): Review {
  const cutoff = now - 7 * DAY
  const done: Review['done'] = []
  for (const [id, move] of lastLaneMoves(doc)) {
    // The whole trail is read: a merged one may hold an old line after a newer one.
    if (move.lane !== 'done' || move.at < cutoff) continue
    const node = byId(doc, id)
    if (!node || node.status !== 'done') continue
    done.push({ node, at: move.at })
  }
  done.sort((a, b) => b.at - a.at)
  const idle = staleCards(doc, STUCK_DAYS, now)
  const rotAt = now - ROT_DAYS * DAY
  const today = new Date(now)
  const due = boardCards(doc, null)
    .filter((n) => n.due && n.status !== 'done' && n.status !== 'dusted' && daysUntil(n.due, today) <= 7)
    .sort((a, b) => a.due!.localeCompare(b.due!))
  return { done, stuck: idle.filter((n) => n.touched! > rotAt), due, rotting: idle.filter((n) => n.touched! <= rotAt) }
}

/** `left to rot since 2 Oct`: from the day it was last touched. */
export function rotLine(node: Node): string {
  const d = new Date(node.touched ?? 0)
  return `left to rot since ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** The week's key (its Sunday, ISO) to store when the Sunday offer is due; null on any other day or once offered. */
export function reviewOffer(now: Date, offered: string | null): string | null {
  if (now.getDay() !== 0) return null
  const p = (n: number) => String(n).padStart(2, '0')
  const key = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
  return offered === key ? null : key
}
