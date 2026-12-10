import { byId, childrenOf, isCard, isWaiting, laneOf, projectOf, projectsOf } from './doc'
import { LANES, LANE_LABEL } from './types'
import type { Doc, Lane, Node } from './types'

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

/** A trail line that says a card changed lane: the app writes `→ DONE` (or `pulled → DONE`), vault-agent `moved to DONE`. */
const LANE_MOVE = new RegExp(`^(?:(?:pulled )?→|moved to) (${Object.values(LANE_LABEL).join('|')})$`)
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
  const last = lastLaneMoves(doc)
  return doc.nodes.filter((n) => {
    if (!isCard(doc, n) || n.status !== 'done') return false
    const move = last.get(n.id)
    const at = move?.lane === 'done' ? move.at : n.touched
    return at !== undefined && at >= midnight
  }).length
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
