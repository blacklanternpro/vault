import { byId } from './doc.js'
import { merge, mergeFresh, sameDoc } from './merge.js'
import type { Doc } from './types.js'

/*
 * What to do with a board another tab saved. Pure: the shell reads the
 * storage and shows the answer.
 *
 * Word of a save comes a moment after it, and two tabs can save in that
 * moment. The one that saved last put its board over the other's without
 * having seen it, and it is the one that can tell: when word comes, the board
 * on disk is already its own. It puts the two together, against what was on
 * disk before the other tab saved, and saves that; the other tab takes it. So
 * does a tab with an edit it has not got onto the disk.
 */

export type TabSave = {
  /** The board on screen here. */
  mine: Doc
  /** True when `mine` is not on disk yet (a save about to run, or refused). */
  unsaved: boolean
  /** The board the other tab saved. */
  theirs: Doc
  /** What was on disk before it did; null when there was nothing readable. */
  before: Doc | null
  /** What is on disk now, when that is no longer `theirs`; else null. */
  since: Doc | null
}

/** `take`: show `doc`. `clash`: something of theirs lost to an edit here, so it belongs in snapshots. `wait`: a later save has word of its own coming. */
export type TabPlan = { act: 'take'; doc: Doc; moved?: ReadonlyMap<number, number>; clash?: true } | { act: 'wait' }

/**
 * Rows the other tab's merge gave a new id: here the id names one task, there
 * another, and the task it named here is there under an id not seen before.
 * Without it, a card open here on that id would be showing the other task.
 */
function movedBetween(mine: Doc, theirs: Doc): Map<number, number> {
  const moved = new Map<number, number>()
  for (const n of mine.nodes) {
    const there = byId(theirs, n.id)
    if (!there || there.title === n.title) continue
    const now = theirs.nodes.find((t) => t.title === n.title && !byId(mine, t.id))
    if (now) moved.set(n.id, now.id)
  }
  return moved
}

export function planTab({ mine, unsaved, theirs, before, since }: TabSave): TabPlan {
  if (since && !sameDoc(since, mine)) return { act: 'wait' }
  if (!since && !unsaved) {
    const moved = movedBetween(mine, theirs)
    return { act: 'take', doc: theirs, ...(moved.size && { moved }) }
  }
  const { doc, remapped, conflicts } = before ? merge(before, mine, theirs) : mergeFresh(mine, theirs)
  return { act: 'take', doc, ...(remapped.size && { moved: remapped }), ...(conflicts.some((c) => c.kept === 'mine') && { clash: true }) }
}
