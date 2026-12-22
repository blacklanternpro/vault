import { byId, childrenOf, isCard, isWaiting, laneOf, progressOf, projectOf, projectsOf } from './doc.js'
import { LANES, LANE_LABEL } from './types.js'
import type { Doc, Lane, Node } from './types.js'

/** The most cards the ACTIVE lane is meant to hold at once. */
export const ACTIVE_CAP = 3
/** The lanes the board lays out as columns; done and dusted are read elsewhere. */
export const BOARD_LANES = ['pending', 'rnd', 'active'] as const

export type LaneGroup = { project: Node; cards: Node[] }

/**
 * Cards of one lane, grouped by project in directory order; honours project
 * focus; leaves out rows that are waiting. One pass over the nodes: cards are
 * bucketed by project, then emitted in the order the projects are listed.
 */
export function laneGroups(doc: Doc, lane: Lane, cwd: number | null, today: string): LaneGroup[] {
  const byProject = new Map<number, Node[]>()
  for (const n of doc.nodes) {
    if (laneOf(n.status) !== lane || isWaiting(n, today) || !isCard(doc, n)) continue
    const project = projectOf(doc, n.id)
    if (!project || (cwd != null && project.id !== cwd)) continue
    const list = byProject.get(project.id)
    if (list) list.push(n)
    else byProject.set(project.id, [n])
  }
  const groups: LaneGroup[] = []
  if (byProject.size === 0) return groups
  for (const project of projectsOf(doc)) {
    const cards = byProject.get(project.id)
    if (cards) groups.push({ project, cards })
  }
  return groups
}

/**
 * Every lane's groups at once, in one pass over the nodes: what laneGroups
 * gives for each lane, for a board that lays out all its lanes on each change.
 */
export function allLaneGroups(doc: Doc, cwd: number | null, today: string): Record<Lane, LaneGroup[]> {
  const byLane = new Map<Lane, Map<number, Node[]>>(LANES.map((l) => [l, new Map()]))
  for (const n of doc.nodes) {
    if (isWaiting(n, today) || !isCard(doc, n)) continue
    const project = projectOf(doc, n.id)
    if (!project || (cwd != null && project.id !== cwd)) continue
    const byProject = byLane.get(laneOf(n.status))!
    const list = byProject.get(project.id)
    if (list) list.push(n)
    else byProject.set(project.id, [n])
  }
  const projects = projectsOf(doc)
  const out = {} as Record<Lane, LaneGroup[]>
  for (const lane of LANES) {
    const byProject = byLane.get(lane)!
    const groups: LaneGroup[] = []
    if (byProject.size) {
      for (const project of projects) {
        const cards = byProject.get(project.id)
        if (cards) groups.push({ project, cards })
      }
    }
    out[lane] = groups
  }
  return out
}

export function laneCount(doc: Doc, lane: Lane, cwd: number | null, today: string): number {
  let sum = 0
  for (const g of laneGroups(doc, lane, cwd, today)) sum += g.cards.length
  return sum
}

/** A trail line that says a card changed lane: the app writes `→ DONE` (or `pulled → DONE`), vault-agent `moved to DONE` (`moved to DUSTED (was DONE)`). */
const LANE_MOVE = new RegExp(`^(?:(?:pulled )?→|moved to) (${Object.values(LANE_LABEL).join('|')})(?: \\(was [^)]*\\))?$`)
const LANE_OF_LABEL = new Map(Object.entries(LANE_LABEL).map(([lane, label]) => [label, lane as Lane]))

/**
 * Each row's last lane move in the trail: the lane it went to and when. The
 * one reader of lane moves (`doneToday`, the weekly review): it knows every
 * writer's words, and goes by when a move happened, not where it sits, since a
 * merged trail need not be in time order.
 */
export function lastLaneMoves(doc: Doc): Map<number, { at: number; lane: Lane }> {
  const last = new Map<number, { at: number; lane: Lane }>()
  for (const e of doc.events) {
    if (e.kind !== 'moved' || e.node == null) continue
    const lane = LANE_OF_LABEL.get(LANE_MOVE.exec(e.text)?.[1] ?? '')
    if (lane === undefined) continue
    const seen = last.get(e.node)
    if (!seen || e.at >= seen.at) last.set(e.node, { at: e.at, lane })
  }
  return last
}

/**
 * Cards that went to DONE since local midnight. When a card went is its trail's
 * last lane move, if that move was to DONE (the registry, the old board, the
 * chute and vault-agent all write one). A done card whose last lane move went
 * somewhere else, or that has none (a writer that keeps no trail), counts by
 * its `touched` stamp. A done card only renamed today, done long before, does
 * not count.
 */
export function doneToday(doc: Doc, now: number): number {
  const d = new Date(now)
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return doneCards(doc).filter((c) => c.at >= midnight).length
}

/** Every done card with when it went to DONE (its last lane move when that was to DONE, else its `touched` stamp); none for a card with neither. */
function doneCards(doc: Doc): Array<{ node: Node; at: number }> {
  const last = lastLaneMoves(doc)
  const out: Array<{ node: Node; at: number }> = []
  for (const n of doc.nodes) {
    if (!isCard(doc, n) || n.status !== 'done') continue
    const move = last.get(n.id)
    const at = move?.lane === 'done' ? move.at : n.touched
    if (at !== undefined) out.push({ node: n, at })
  }
  return out
}

/** What a finished card's task card says of it: when it went to DONE, how that sat against its due date, the time clocked, its subtasks. */
export type DoneReceipt = { at: number; due?: { iso: string; early: number }; spent: number; lines: { done: number; total: number } }

/**
 * The receipt of a done card, or null for a row that is not one (or has no
 * stamp to go by). `due.early` is whole local days: 2 finished two days
 * early, 0 on the day, -1 a day late.
 */
export function doneReceipt(doc: Doc, id: number): DoneReceipt | null {
  const card = doneCards(doc).find((c) => c.node.id === id)
  if (!card) return null
  const { node, at } = card
  const day = new Date(at)
  const [y, m, d] = (node.due ?? '').split('-').map(Number)
  const early = node.due && d ? Math.round((new Date(y, m - 1, d).getTime() - new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()) / 86_400_000) : null
  return { at, ...(early == null ? {} : { due: { iso: node.due!, early } }), spent: node.spent ?? 0, lines: progressOf(doc, id) }
}

/** One day of the done stack: how many days ago (0 is today) and its cards, the newest first. */
export type DoneDay = { ago: number; day: number; cards: Array<{ node: Node; at: number }> }

/**
 * The done stack: the cards that went to DONE this week (since Monday, local
 * midnight), a group a day, today first, the newest card first in each. `cwd`
 * narrows it to one folder, as it narrows the lanes. `day` is the weekday
 * (0 Sunday … 6 Saturday).
 */
export function doneThisWeek(doc: Doc, now: number, cwd: number | null = null): DoneDay[] {
  const d = new Date(now)
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime()
  const days = new Map<number, DoneDay>()
  for (const c of doneCards(doc)) {
    if (c.at < monday) continue
    if (cwd != null && projectOf(doc, c.node.id)?.id !== cwd) continue
    const at = new Date(c.at)
    // Whole local days back from today (a card stamped ahead of the clock sits with today).
    const ago = Math.max(0, Math.round((midnight - new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()) / 86_400_000))
    const day = days.get(ago) ?? { ago, day: ago === 0 ? d.getDay() : at.getDay(), cards: [] }
    day.cards.push(c)
    days.set(ago, day)
  }
  return [...days.values()].sort((a, b) => a.ago - b.ago).map((g) => ({ ...g, cards: g.cards.sort((a, b) => b.at - a.at || b.node.id - a.node.id) }))
}

/** A tucked pile: the card to show on top (`lift` when it is in the pile, else the first) and how many lie under it. */
export function pile(doc: Doc, lane: Lane, cwd: number | null, today: string, lift: number | null): { top: Node | null; under: number } {
  const cards = laneGroups(doc, lane, cwd, today).flatMap((g) => g.cards)
  if (cards.length === 0) return { top: null, under: 0 }
  const top = (lift != null && cards.find((c) => c.id === lift)) || cards[0]
  return { top, under: cards.length - 1 }
}

/** Loose subtasks pulled out of this card that have cards of their own. */
export function pulledFrom(doc: Doc, id: number): Node[] {
  if (!byId(doc, id)) return []
  return childrenOf(doc, id).filter((n) => n.loose === true && isCard(doc, n))
}
