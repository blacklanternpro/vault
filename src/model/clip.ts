import { byId, childrenOf, topRows, type Seed } from './doc.js'
import { treeText } from './tree.js'
import type { Doc, Node } from './types.js'

/*
 * What a yank holds: the rows as copies to make again (seeds, never ids, so a
 * clip stays good when the board it came from changes or is replaced), their
 * tree text for the clipboard, and how many top rows.
 */

export type Clip = { seeds: readonly Seed[]; text: string; count: number }

/** A row and what is under it, as a seed: what it says, never whose it is, where it sits, or its time. */
function seedOf(doc: Doc, node: Node): Seed {
  const seed: Seed = { title: node.title, status: node.parent == null ? 'none' : node.status }
  if (node.body !== undefined) seed.body = node.body
  if (node.urgent) seed.urgent = true
  if (node.due !== undefined) seed.due = node.due
  if (node.start !== undefined) seed.start = node.start
  if (node.next !== undefined) seed.next = node.next
  if (node.leftOff !== undefined) seed.leftOff = node.leftOff
  if (node.links?.length) seed.links = node.links.map((l) => ({ ...l }))
  if (node.prompt !== undefined) seed.prompt = node.prompt
  const kids = childrenOf(doc, node.id)
  if (kids.length) seed.kids = kids.map((k) => seedOf(doc, k))
  return seed
}

/** The top rows of `ids` (a row inside another one given rides with it); never id, parent, by, tonight, loose, spent or touched. */
export function clipOf(doc: Doc, ids: readonly number[]): Clip {
  const tops = topRows(doc, ids).map((id) => byId(doc, id)!)
  return { seeds: tops.map((n) => seedOf(doc, n)), text: tops.map((n) => treeText(doc, n.id)).join('\n'), count: tops.length }
}

/** Line ends as `\n`, one trailing line end dropped: the clipboard of an OS (Windows writes `\r\n`) gives the text back so. */
const plain = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\n$/, '')

/** Is a pasted text this clip's own tree text back from the clipboard? Line endings and one trailing newline aside, it must be the same. */
export function isClipText(clip: Clip | null, text: string): boolean {
  return clip != null && plain(text) === plain(clip.text)
}
