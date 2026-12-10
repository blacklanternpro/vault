import { byId, childrenOf, isCard, isWaiting, laneOf, projectOf, projectsOf } from './doc'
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

export function laneCount(doc: Doc, lane: Lane, cwd: number | null, today: string): number {
  let sum = 0
  for (const g of laneGroups(doc, lane, cwd, today)) sum += g.cards.length
  return sum
}

/**
 * Cards that went to DONE since local midnight. When a card went is its trail's
 * last `→ DONE` line (the registry, the old board and the chute all write
 * one); a done card with no such line (a writer that keeps no trail) counts by
 * its `touched` stamp. A done card only renamed today, done long before, does
 * not count.
 */
export function doneToday(doc: Doc, now: number): number {
  const d = new Date(now)
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const wentDone = new Map<number, number>()
  for (const e of doc.events) {
    if (e.kind === 'moved' && e.node != null && e.text.endsWith('→ DONE') && e.at > (wentDone.get(e.node) ?? -Infinity)) wentDone.set(e.node, e.at)
  }
  return doc.nodes.filter((n) => {
    if (!isCard(doc, n) || n.status !== 'done') return false
    const at = wentDone.get(n.id) ?? n.touched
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
