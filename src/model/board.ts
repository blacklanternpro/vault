import { byId, childrenOf, isCard, isWaiting, laneOf, projectOf, projectsOf } from './doc'
import type { Doc, Lane, Node } from './types'

/** The most cards the ACTIVE lane is meant to hold at once. */
export const ACTIVE_CAP = 3
/** The lanes the board lays out as columns; done and dusted are read elsewhere. */
export const BOARD_LANES = ['pending', 'rnd', 'active'] as const

export type LaneGroup = { project: Node; cards: Node[] }

/** Cards of one lane, grouped by project in directory order; honours project focus; leaves out rows that are waiting. */
export function laneGroups(doc: Doc, lane: Lane, cwd: number | null, today: string): LaneGroup[] {
  const groups: LaneGroup[] = []
  for (const project of projectsOf(doc)) {
    if (cwd != null && project.id !== cwd) continue
    const cards = doc.nodes.filter(
      (n) => isCard(doc, n) && laneOf(n.status) === lane && !isWaiting(n, today) && projectOf(doc, n.id)?.id === project.id,
    )
    if (cards.length > 0) groups.push({ project, cards })
  }
  return groups
}

export function laneCount(doc: Doc, lane: Lane, cwd: number | null, today: string): number {
  return laneGroups(doc, lane, cwd, today).reduce((sum, g) => sum + g.cards.length, 0)
}

/** Cards finished today: status done and `touched` at or after local midnight. */
export function doneToday(doc: Doc, now: number): number {
  const d = new Date(now)
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return doc.nodes.filter((n) => isCard(doc, n) && n.status === 'done' && n.touched !== undefined && n.touched >= midnight).length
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
