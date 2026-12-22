import { isEventKind, isLane, isStatus, MAX_EVENTS, MAX_PROMPT, type Doc, type Event, type EventKind, type Lane, type Link, type Node, type Note, type Status } from './types.js'

/*
 * Every operation here is pure: it takes a Doc and returns a new one, leaving
 * the old one untouched, which is what lets the shell keep an undo history by
 * just holding on to old Docs. Structure changes run through `normalize`, so a
 * node's status and loose flag always agree with where it sits in the tree.
 */

function clone(doc: Doc): Doc {
  const next: Doc = {
    // Never a field put in to be deleted again: that leaves every row a slow object, read a dozen times a key.
    nodes: doc.nodes.map((n) => (n.links ? { ...n, links: n.links.map((l) => ({ ...l })) } : { ...n })),
    notes: doc.notes.map((n) => ({ ...n })),
    // A trail line is never changed once written, so every copy holds the same ones.
    events: doc.events.slice(),
  }
  // Counted before anything is taken out of the copy.
  const high = highId(doc)
  if (high) next.seq = high
  if (doc.lastSeen != null) next.lastSeen = doc.lastSeen
  return next
}

/** Ids stay small whole numbers, whatever an import claims. */
export const MAX_ID = 1_000_000_000
/** The highest id a saved row, counter or trail line is believed about: one nearer MAX_ID would leave no room for new rows, and a board with an id past it cannot be read back. */
const MAX_SEQ = MAX_ID - 1_000_000
/** No tree goes deeper than this; an import that does is cut at this depth. */
export const MAX_DEPTH = 64

/*
 * A finished Doc is frozen (its arrays), so it can never change under a cached
 * index. Docs still being built inside an operation are not frozen, and are
 * read the slow way. The id counter is brought up to the rows here, so every
 * finished Doc carries one.
 */
function freeze(doc: Doc): Doc {
  const high = highId(doc)
  if (high && doc.seq !== high) doc.seq = high
  Object.freeze(doc.nodes)
  Object.freeze(doc.notes)
  Object.freeze(doc.events)
  return Object.freeze(doc)
}

type Index = { ids: Map<number, Node>; kids?: Map<number | null, Node[]> }
const indexes = new WeakMap<Doc, Index>()

function indexOf(doc: Doc): Index | null {
  if (!Object.isFrozen(doc.nodes)) return null
  let ix = indexes.get(doc)
  if (!ix) {
    ix = { ids: new Map(doc.nodes.map((n) => [n.id, n])) }
    indexes.set(doc, ix)
  }
  return ix
}

/* ----------------------------------------------------------------- reading */

export function byId(doc: Doc, id: number | null | undefined): Node | undefined {
  if (id == null) return undefined
  const ix = indexOf(doc)
  return ix ? ix.ids.get(id) : doc.nodes.find((n) => n.id === id)
}

export function childrenOf(doc: Doc, parent: number | null): Node[] {
  const ix = indexOf(doc)
  if (!ix) return doc.nodes.filter((n) => n.parent === parent)
  if (!ix.kids) {
    const kids = new Map<number | null, Node[]>()
    for (const n of doc.nodes) {
      const list = kids.get(n.parent)
      if (list) list.push(n)
      else kids.set(n.parent, [n])
    }
    ix.kids = kids
  }
  return ix.kids.get(parent) ?? []
}

export function projectsOf(doc: Doc): Node[] {
  return childrenOf(doc, null)
}

export function depthOf(doc: Doc, id: number): number {
  let depth = 0
  let node = byId(doc, id)
  const seen = new Set<number>()
  while (node && node.parent != null && !seen.has(node.id)) {
    seen.add(node.id)
    depth += 1
    node = byId(doc, node.parent)
  }
  return depth
}

/** The project (root) a node hangs under, or itself when it is one. */
export function projectOf(doc: Doc, id: number): Node | undefined {
  let node = byId(doc, id)
  const seen = new Set<number>()
  while (node && node.parent != null && !seen.has(node.id)) {
    seen.add(node.id)
    node = byId(doc, node.parent)
  }
  return node
}

export type Kind = 'project' | 'task' | 'subtask'

export function kindOf(doc: Doc, id: number): Kind {
  const depth = depthOf(doc, id)
  return depth === 0 ? 'project' : depth === 1 ? 'task' : 'subtask'
}

/** A node gets a card of its own when it is a task, or a subtask pulled loose. */
export function isCard(doc: Doc, node: Node): boolean {
  if (node.parent == null) return false
  return node.loose === true || byId(doc, node.parent)?.parent == null
}

/** The card a node is shown inside: itself if it is one, else the nearest ancestor that is. */
export function cardOf(doc: Doc, id: number): Node | undefined {
  let node = byId(doc, id)
  const seen = new Set<number>()
  while (node && !seen.has(node.id)) {
    if (isCard(doc, node)) return node
    seen.add(node.id)
    node = byId(doc, node.parent)
  }
  return undefined
}

export function subtreeIds(doc: Doc, id: number): number[] {
  const out: number[] = []
  const walk = (at: number) => {
    out.push(at)
    for (const child of childrenOf(doc, at)) walk(child.id)
  }
  walk(id)
  return out
}

/**
 * Of `ids`, the ones that still exist and have no ancestor among them, in doc
 * order: what a batch delete or move acts on, so a row inside a marked folder
 * rides with the folder and is acted on once.
 */
export function topRows(doc: Doc, ids: readonly number[]): number[] {
  const want = new Set(ids)
  const top = (n: Node): boolean => {
    const seen = new Set<number>([n.id])
    for (let up = byId(doc, n.parent); up && !seen.has(up.id); up = byId(doc, up.parent)) {
      if (want.has(up.id)) return false
      seen.add(up.id)
    }
    return true
  }
  return doc.nodes.filter((n) => want.has(n.id) && top(n)).map((n) => n.id)
}

export function inSubtree(doc: Doc, rootId: number, id: number): boolean {
  return subtreeIds(doc, rootId).includes(id)
}

/** The lines inside a card: its children that have not been pulled out as cards of their own. */
export function subtasksOf(doc: Doc, id: number): Node[] {
  return childrenOf(doc, id).filter((n) => !n.loose)
}

export type Line = { node: Node; depth: number }

/** Every line inside a card, nested lines included, in tree order. A pulled-out (loose) line and what is under it belong to its own card. */
export function linesOf(doc: Doc, id: number): Line[] {
  const out: Line[] = []
  const walk = (at: number, depth: number) => {
    for (const child of subtasksOf(doc, at)) {
      out.push({ node: child, depth })
      walk(child.id, depth + 1)
    }
  }
  walk(id, 1)
  return out
}

export function progressOf(doc: Doc, id: number): { done: number; total: number } {
  const lines = linesOf(doc, id)
  return { done: lines.filter((l) => l.node.status === 'done').length, total: lines.length }
}

export function laneOf(status: Status): Lane {
  return status === 'none' ? 'pending' : status
}

/** Every card on the board, in document order, optionally narrowed to one project. */
export function boardCards(doc: Doc, projectId: number | null): Node[] {
  return doc.nodes.filter((n) => isCard(doc, n) && (projectId == null || projectOf(doc, n.id)?.id === projectId))
}

/** Loose cards on the board, each of which gets a cable back to its parent. */
export function satellitesOf(doc: Doc, projectId: number | null): Node[] {
  return boardCards(doc, projectId).filter((n) => n.loose)
}

/* ------------------------------------------------------------------ search */

export function matchesQuery(node: Node, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return false
  return node.title.toLowerCase().includes(q) || (node.body ?? '').toLowerCase().includes(q)
}

/** Ids of every node whose title or description holds the query. */
export function searchIds(doc: Doc, query: string): Set<number> {
  return new Set(doc.nodes.filter((n) => matchesQuery(n, query)).map((n) => n.id))
}

/** A card is a hit if it, or any line inside it, is. */
export function cardHits(doc: Doc, query: string): Set<number> {
  const out = new Set<number>()
  for (const id of searchIds(doc, query)) {
    const card = cardOf(doc, id)
    if (card) out.add(card.id)
  }
  return out
}

/** Hits plus every ancestor of a hit, which is what the directory keeps on screen while searching. */
export function searchPaths(doc: Doc, query: string): Set<number> {
  const out = new Set<number>()
  for (const id of searchIds(doc, query)) {
    let node = byId(doc, id)
    while (node && !out.has(node.id)) {
      out.add(node.id)
      node = byId(doc, node.parent)
    }
  }
  return out
}

/* ---------------------------------------------------------------- shaping */

/** The highest id this doc knows of: its counter, its rows, and what its trail names. */
export function highId(doc: Doc): number {
  let high = doc.seq ?? 0
  for (const n of doc.nodes) if (n.id > high) high = n.id
  for (const e of doc.events) if (e.node !== undefined && e.node > high) high = e.node
  return high
}

/** The id the next new row takes: one never handed out before. */
export function nextId(doc: Doc): number {
  return highId(doc) + 1
}

/** The doc with its id counter at least at `atLeast`: the same doc when it is already there, else a frozen copy (which shares its lists). */
export function withSeq(doc: Doc, atLeast: number): Doc {
  return (doc.seq ?? 0) >= atLeast ? doc : freeze({ ...doc, seq: atLeast })
}

/**
 * Makes a node's flags agree with where it sits: a task or subtask always has a
 * lane, and only a subtask can be loose (a task is already a card). A project's
 * lane is simply not shown — it is kept, so a task outdented to a project and
 * back comes back in the lane it left. Runs after every structural change.
 */
export function normalize(doc: Doc): Doc {
  for (const node of doc.nodes) {
    const depth = depthOf(doc, node.id)
    if (depth === 0) {
      delete node.loose
      delete node.tonight
    } else {
      if (node.status === 'none') node.status = 'pending'
      if (depth === 1) delete node.loose
    }
  }
  const live = new Set(doc.nodes.map((n) => n.id))
  for (const note of doc.notes) if (note.node != null && !live.has(note.node)) delete note.node
  return doc
}

function placeBefore(doc: Doc, id: number, beforeId: number | null | undefined) {
  if (beforeId === undefined) return
  const from = doc.nodes.findIndex((n) => n.id === id)
  if (from < 0) return
  const [node] = doc.nodes.splice(from, 1)
  const to = beforeId == null ? -1 : doc.nodes.findIndex((n) => n.id === beforeId)
  if (to < 0) doc.nodes.push(node)
  else doc.nodes.splice(to, 0, node)
}

/* ----------------------------------------------------------------- writing */

export type NewNode = {
  parent: number | null
  title: string
  status?: Status
  body?: string
  urgent?: boolean
  due?: string
  next?: string
  start?: string
  by?: 'claude'
  /** Insert before this sibling; null or missing appends. */
  before?: number | null
}

export function addNode(doc: Doc, spec: NewNode): { doc: Doc; id: number } {
  const next = clone(doc)
  if (spec.parent != null && !byId(next, spec.parent)) return { doc, id: -1 }
  const id = nextId(next)
  const node: Node = { id, title: spec.title, status: spec.status ?? (spec.parent == null ? 'none' : 'pending'), parent: spec.parent }
  if (spec.body?.trim()) node.body = spec.body
  if (spec.urgent) node.urgent = true
  if (isIsoDate(spec.due)) node.due = spec.due
  if (spec.next?.trim()) node.next = spec.next
  if (isIsoDate(spec.start)) node.start = spec.start
  if (spec.by === 'claude') node.by = 'claude'
  next.nodes.push(node)
  if (spec.before != null) placeBefore(next, id, spec.before)
  return { doc: freeze(normalize(next)), id }
}

/**
 * A row to make, with what is under it: what a yank holds (src/model/clip.ts)
 * and a pasted tree reads as. No id, no parent, no stamps, nobody's mark: the
 * rows it makes are new, and yours. A folder's status is `none`.
 */
export type Seed = {
  title: string
  status?: Status
  body?: string
  urgent?: boolean
  due?: string
  start?: string
  next?: string
  leftOff?: string
  links?: Link[]
  prompt?: string
  kids?: Seed[]
}

/**
 * Whole subtrees in one pass (one clone, one normalize): new ids, top rows
 * under `parent` just before `before` (null or missing: last; a row not under
 * `parent` is last too). `ids` is every row made, top down; same doc and []
 * when `parent` is gone. Fields are kept as updateNode keeps them; a row that
 * would sit deeper than MAX_DEPTH is not made, nor what is under it.
 */
export function addTrees(doc: Doc, seeds: readonly Seed[], parent: number | null, before?: number | null): { doc: Doc; ids: number[] } {
  if (parent != null && !byId(doc, parent)) return { doc, ids: [] }
  const top = parent == null ? 0 : depthOf(doc, parent) + 1
  if (!seeds.length || top > MAX_DEPTH) return { doc, ids: [] }
  const next = clone(doc)
  let id = nextId(next)
  const made: Node[] = []
  const make = (seed: Seed, up: number | null, depth: number) => {
    const node: Node = { id: id++, title: String(seed.title ?? ''), status: isStatus(seed.status) ? seed.status : up == null ? 'none' : 'pending', parent: up }
    const { body, urgent, due, start, next: nextStep, leftOff, links, prompt } = seed
    patchNode(node, { body, urgent: urgent === true || undefined, due, start, next: nextStep, leftOff, links, prompt })
    made.push(node)
    if (depth < MAX_DEPTH) for (const kid of seed.kids ?? []) make(kid, node.id, depth + 1)
  }
  for (const seed of seeds) make(seed, parent, top)
  const at = before != null && byId(doc, before)?.parent === parent ? next.nodes.findIndex((n) => n.id === before) : -1
  next.nodes = at < 0 ? [...next.nodes, ...made] : [...next.nodes.slice(0, at), ...made, ...next.nodes.slice(at)]
  // Frozen first, so normalizing reads by the index.
  return { doc: normalize(freeze(next)), ids: made.map((n) => n.id) }
}

export type NodePatch = {
  title?: string
  body?: string
  urgent?: boolean
  /** ISO YYYY-MM-DD; empty string clears. */
  due?: string
  next?: string
  /** ISO YYYY-MM-DD; empty string clears. */
  start?: string
  /** At most MAX_PROMPT characters kept; empty string clears. */
  prompt?: string
  leftOff?: string
  links?: Link[]
  tonight?: boolean
  touched?: number
  spent?: number
}

/** Writes the fields given onto `node` (a node of a copy being made). Empty strings, false and empty lists clear a field. */
function patchNode(node: Node, patch: NodePatch): void {
  if (patch.title !== undefined) node.title = patch.title
  const text = (key: 'body' | 'next' | 'leftOff' | 'due' | 'start' | 'prompt', value: string | undefined) => {
    if (value === undefined) return
    if (value.trim()) node[key] = value
    else delete node[key]
  }
  text('body', patch.body)
  text('next', patch.next)
  text('leftOff', patch.leftOff)
  if (patch.due !== undefined) text('due', isIsoDate(patch.due) ? patch.due : '')
  if (patch.start !== undefined) text('start', isIsoDate(patch.start) ? patch.start : '')
  if (patch.prompt !== undefined) text('prompt', patch.prompt.slice(0, MAX_PROMPT))
  const flag = (key: 'urgent' | 'tonight', value: boolean | undefined) => {
    if (value === undefined) return
    if (value) node[key] = true
    else delete node[key]
  }
  flag('urgent', patch.urgent)
  flag('tonight', patch.tonight)
  if (patch.links !== undefined) {
    const clean = patch.links.filter((l) => isSafeUrl(l.url)).map((l) => ({ label: l.label.trim() || hostOf(l.url), url: l.url.trim() }))
    if (clean.length) node.links = clean.slice(0, 20)
    else delete node.links
  }
  if (patch.touched !== undefined) node.touched = patch.touched
  if (patch.spent !== undefined) {
    if (patch.spent > 0) node.spent = Math.round(patch.spent)
    else delete node.spent
  }
}

/** Changes the fields given. Empty strings, false and empty lists clear a field. */
export function updateNode(doc: Doc, id: number, patch: NodePatch): Doc {
  const next = clone(doc)
  const node = byId(next, id)
  if (!node) return doc
  patchNode(node, patch)
  return freeze(next)
}

/** Jake has touched a row Claude wrote: it is his now. Returns the same Doc when there is no mark to remove. */
export function claim(doc: Doc, id: number): Doc {
  if (byId(doc, id)?.by === undefined) return doc
  const next = clone(doc)
  delete byId(next, id)!.by
  return freeze(next)
}

/** A row with a start date later than today is not on the board yet (ISO dates compare as text). */
export function isWaiting(node: Node, today: string): boolean {
  return node.start !== undefined && node.start > today
}

export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
}

export function isSafeUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    const u = new URL(value.trim())
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** The cards on tonight's shelf, in document order. */
export function tonightOf(doc: Doc): Node[] {
  return doc.nodes.filter((n) => n.tonight && isCard(doc, n))
}

/* ------------------------------------------------------------------ trail */

/** Appends to the trail. Oldest entries fall off past MAX_EVENTS. */
export function logEvent(doc: Doc, kind: EventKind, text: string, node?: number, at = Date.now()): Doc {
  const next = clone(doc)
  const ev: Event = { at, kind, text }
  if (node != null) ev.node = node
  next.events.push(ev)
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(next.events.length - MAX_EVENTS)
  return freeze(next)
}

/** The trail of one task, newest first. */
export function trailOf(doc: Doc, id: number): Event[] {
  return doc.events.filter((e) => e.node === id).slice().reverse()
}

/** Everything that happened after `since`, newest first. */
export function eventsSince(doc: Doc, since: number): Event[] {
  return doc.events.filter((e) => e.at > since).slice().reverse()
}

/** Cards with a `touched` stamp older than `days`, excluding DONE and DUSTED. */
export function staleCards(doc: Doc, days: number, now = Date.now()): Node[] {
  const cutoff = now - days * 86_400_000
  return boardCards(doc, null).filter((n) => n.status !== 'done' && n.status !== 'dusted' && n.touched != null && n.touched < cutoff)
}

/** Days from today to a due date: negative is overdue, 0 is today. */
export function daysUntil(due: string, now = new Date()): number {
  const d = new Date(due + 'T00:00:00')
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((d.getTime() - today.getTime()) / 86_400_000)
}

/** Sets one node's status. Nothing else changes: subtasks keep their own ticks. */
export function setStatus(doc: Doc, id: number, status: Lane): Doc {
  const next = clone(doc)
  const node = byId(next, id)
  if (!node || node.parent == null) return doc
  node.status = status
  return freeze(next)
}

export function toggleDone(doc: Doc, id: number): Doc {
  const node = byId(doc, id)
  if (!node || node.parent == null) return doc
  return setStatus(doc, id, node.status === 'done' ? 'pending' : 'done')
}

/** A card moved to a lane (and optionally to a spot in it). Its subtasks keep their own state. */
export function moveCard(doc: Doc, id: number, lane: Lane, beforeId?: number | null): Doc {
  const next = clone(doc)
  const node = byId(next, id)
  if (!node || node.parent == null) return doc
  node.status = lane
  if (beforeId !== id) placeBefore(next, id, beforeId)
  return freeze(next)
}

/** A subtask pulled out of its card onto a lane: it stays in the tree but gets a card of its own. */
export function pullCard(doc: Doc, id: number, lane: Lane, beforeId?: number | null): Doc {
  if (depthOf(doc, id) < 2) return moveCard(doc, id, lane, beforeId)
  const next = clone(moveCard(doc, id, lane, beforeId))
  const node = byId(next, id)
  if (node) node.loose = true
  return freeze(next)
}

/** A card (or line) dropped onto another card becomes one of its subtasks. */
export function dockCard(doc: Doc, id: number, parentId: number): Doc {
  const node = byId(doc, id)
  const parent = byId(doc, parentId)
  if (!node || !parent || node.parent == null || id === parentId) return doc
  if (inSubtree(doc, id, parentId)) return doc
  const next = clone(doc)
  const n = byId(next, id)!
  n.parent = parentId
  delete n.loose
  return freeze(normalize(next))
}

/**
 * One row's change, as an action makes it (src/home/actions.ts): a single
 * action's, or one row's part in a batch. Applied in this order: where it
 * goes, its lane and flags, its fields, its place, then the stamps.
 */
export type RowEdit = {
  id: number
  /** As reparentNode: the row and everything under it go last, under this parent (null: a folder), a line no longer loose. */
  reparent?: number | null
  /** As dockCard: under this parent where it stands, no longer loose. */
  dock?: number
  /** Its new lane (a folder takes none). */
  status?: Lane
  /** Pulled out of its task onto the board, a card of its own. */
  loose?: true
  /** Fields, as updateNode writes them (urgent, tonight, due, start…). */
  patch?: NodePatch
  /** Then placed just above this row (null: last), as moveCard places a card. */
  before?: number | null
  /** Jake touched it: the claude mark goes. */
  claim?: true
  /** The rows stamped `touched` (the row, and its card). */
  touch?: readonly number[]
  /** Its trail line. */
  event?: { kind: EventKind; text: string; node?: number }
}

/**
 * Row edits made on one copy of the doc, the trail lines appended in one pass
 * after, the tree normalized once when anything moved: what making them one
 * at a time gives, without copying the board once per row. An edit to a row
 * that has gone is skipped.
 */
export function editRows(doc: Doc, edits: readonly RowEdit[], at: number): Doc {
  if (!edits.length) return doc
  const next = clone(doc)
  const ids = new Map(next.nodes.map((n) => [n.id, n]))
  // Who is under whom, kept as rows move, for the blocks that move with them.
  let kids: Map<number | null, Set<number>> | null = null
  const kidsOf = () => {
    if (!kids) {
      kids = new Map()
      for (const n of next.nodes) {
        if (!kids.has(n.parent)) kids.set(n.parent, new Set())
        kids.get(n.parent)!.add(n.id)
      }
    }
    return kids
  }
  const hang = (node: Node, parent: number | null) => {
    const map = kidsOf()
    map.get(node.parent)?.delete(node.id)
    if (!map.has(parent)) map.set(parent, new Set())
    map.get(parent)!.add(node.id)
    node.parent = parent
    delete node.loose
  }
  let moved = false
  const lines: Event[] = []
  for (const e of edits) {
    const node = ids.get(e.id)
    if (!node) continue
    if (e.reparent !== undefined) {
      const block = new Set<number>()
      const walk = (id: number) => {
        block.add(id)
        for (const k of kidsOf().get(id) ?? []) walk(k)
      }
      walk(e.id)
      next.nodes = next.nodes.filter((n) => !block.has(n.id)).concat(next.nodes.filter((n) => block.has(n.id)))
      hang(node, e.reparent)
      moved = true
    }
    if (e.dock !== undefined) {
      hang(node, e.dock)
      moved = true
    }
    if (e.status !== undefined && node.parent != null) node.status = e.status
    if (e.loose) node.loose = true
    if (e.patch) patchNode(node, e.patch)
    if (e.before !== undefined && e.before !== e.id) placeBefore(next, e.id, e.before)
    if (e.claim) delete node.by
    for (const id of e.touch ?? []) {
      const n = ids.get(id)
      if (n) n.touched = at
    }
    if (e.event) lines.push({ at, kind: e.event.kind, text: e.event.text, ...(e.event.node != null && { node: e.event.node }) })
  }
  next.events.push(...lines)
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(next.events.length - MAX_EVENTS)
  // Frozen first, so normalizing reads by the index; it changes fields on the rows, never the lists.
  const out = freeze(next)
  return moved ? normalize(out) : out
}

/**
 * Rows and everything under them gone, on one copy, each row's trail line
 * (`line`) written in one pass after: what removing them one at a time gives.
 * A row inside another one given goes with it; a row that has gone is skipped.
 */
export function removeRows(doc: Doc, ids: readonly number[], at: number, line: (node: Node) => string): Doc {
  const tops = topRows(doc, ids).map((id) => byId(doc, id)!)
  if (!tops.length) return doc
  const gone = new Set<number>()
  for (const n of tops) for (const id of subtreeIds(doc, n.id)) gone.add(id)
  const next = clone(doc)
  next.nodes = next.nodes.filter((n) => !gone.has(n.id))
  next.events.push(...tops.map((n): Event => ({ at, kind: 'deleted', text: line(n) })))
  if (next.events.length > MAX_EVENTS) next.events = next.events.slice(next.events.length - MAX_EVENTS)
  return normalize(freeze(next))
}

/** Removes a node and everything under it. Notes hitched to any of it come loose. */
export function removeNode(doc: Doc, id: number): Doc {
  if (!byId(doc, id)) return doc
  const gone = new Set(subtreeIds(doc, id))
  const next = clone(doc)
  next.nodes = next.nodes.filter((n) => !gone.has(n.id))
  return freeze(normalize(next))
}

/** Under the sibling above, as its last child. Returns the same Doc when there is no sibling above. */
export function indentNode(doc: Doc, id: number): Doc {
  const node = byId(doc, id)
  if (!node) return doc
  const siblings = childrenOf(doc, node.parent)
  const at = siblings.findIndex((s) => s.id === id)
  if (at <= 0) return doc
  const next = clone(doc)
  const n = byId(next, id)!
  n.parent = siblings[at - 1].id
  // Last child of its new parent, which in a flat list means after everything already there.
  placeBefore(next, id, null)
  return freeze(normalize(next))
}

/** Out to sit right after its old parent. Returns the same Doc for a project. */
export function outdentNode(doc: Doc, id: number): Doc {
  const node = byId(doc, id)
  if (!node || node.parent == null) return doc
  const parent = byId(doc, node.parent)
  if (!parent) return doc
  const next = clone(doc)
  const n = byId(next, id)!
  n.parent = parent.parent
  const from = next.nodes.indexOf(n)
  next.nodes.splice(from, 1)
  // After the old parent's whole subtree, so the outdented node does not land inside it.
  const tail = subtreeIds(next, parent.id)
  const lastAt = Math.max(...tail.map((t) => next.nodes.findIndex((x) => x.id === t)))
  next.nodes.splice(lastAt + 1, 0, n)
  return freeze(normalize(next))
}

/* ---------------------------------------------------- hellish directory: mv */

/**
 * Moves a node, and everything under it, to be the last child of `parentId`
 * (or the last project, when null). Refuses to move a node into itself or
 * its own subtree, and returns the same Doc when nothing would change. The
 * shell's `mv path dest/` runs through here; a pulled satellite docks as it goes.
 */
export function reparentNode(doc: Doc, id: number, parentId: number | null): Doc {
  const node = byId(doc, id)
  if (!node) return doc
  if (parentId != null) {
    if (!byId(doc, parentId) || parentId === id || inSubtree(doc, id, parentId)) return doc
  }
  if (node.parent === parentId && !node.loose) return doc
  const next = clone(doc)
  const block = new Set(subtreeIds(next, id))
  const moving = next.nodes.filter((n) => block.has(n.id))
  next.nodes = next.nodes.filter((n) => !block.has(n.id)).concat(moving)
  const n = byId(next, id)!
  n.parent = parentId
  delete n.loose
  return freeze(normalize(next))
}

/** Moves a node one place up or down among its siblings. */
export function shiftNode(doc: Doc, id: number, dir: -1 | 1): Doc {
  const node = byId(doc, id)
  if (!node) return doc
  const siblings = childrenOf(doc, node.parent)
  const at = siblings.findIndex((s) => s.id === id)
  const swap = siblings[at + dir]
  if (!swap) return doc
  const next = clone(doc)
  if (dir < 0) placeBefore(next, id, swap.id)
  else {
    const after = siblings[at + 2]
    placeBefore(next, id, after ? after.id : null)
  }
  return freeze(next)
}

/* ------------------------------------------------------------------- notes */

export function tapeDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}.${p(d.getDate())}.${p(d.getFullYear() % 100)}`
}

export function noteId(): string {
  return `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

export function addNote(doc: Doc, text = '', date = tapeDate()): { doc: Doc; id: string } {
  const next = clone(doc)
  const note: Note = { id: noteId(), date, text }
  next.notes.push(note)
  return { doc: freeze(next), id: note.id }
}

export function setNoteText(doc: Doc, id: string, text: string): Doc {
  const next = clone(doc)
  const note = next.notes.find((n) => n.id === id)
  if (!note) return doc
  note.text = text
  return freeze(next)
}

export function removeNote(doc: Doc, id: string): Doc {
  if (!doc.notes.some((n) => n.id === id)) return doc
  const next = clone(doc)
  next.notes = next.notes.filter((n) => n.id !== id)
  return freeze(next)
}

export function moveNote(doc: Doc, from: number, to: number): Doc {
  if (from < 0 || from >= doc.notes.length) return doc
  const clamped = Math.max(0, Math.min(doc.notes.length - 1, to))
  if (from === clamped) return doc
  const next = clone(doc)
  const [note] = next.notes.splice(from, 1)
  next.notes.splice(clamped, 0, note)
  return freeze(next)
}

export function hitchNote(doc: Doc, id: string, nodeId: number | null): Doc {
  const next = clone(doc)
  const note = next.notes.find((n) => n.id === id)
  if (!note) return doc
  if (nodeId == null || !byId(next, nodeId)) delete note.node
  else note.node = nodeId
  return freeze(next)
}

/* ------------------------------------------------------------- validation */

/**
 * Which fields `sanitizeDoc` keeps, as one number: 1 the Phase 1 board, 2 adds
 * the new home's `start`, `prompt` and `by`, 3 the id counter `seq`. vault-agent's `/health` reports
 * it, so a helper started before a field existed can be told apart (a helper
 * on an older schema strips the newer fields from every copy it writes).
 */
export const DOC_SCHEMA = 3

/**
 * Turns anything that claims to be a Doc into one that is safe to render:
 * unknown fields dropped, bad statuses repaired, duplicate and huge ids
 * renumbered (what pointed at a huge one follows), missing parents and cycles broken. The id counter starts above every id the
 * raw doc names, trail lines about rows long gone included. Throws only when
 * there is nothing recognisable at all.
 */
export function sanitizeDoc(raw: unknown): Doc {
  if (!raw || typeof raw !== 'object') throw new Error('not a document')
  const src = raw as { nodes?: unknown; notes?: unknown }
  if (!Array.isArray(src.nodes)) throw new Error('document has no nodes list')

  const nodes: Node[] = []
  const seen = new Set<number>()
  let maxId = 0
  const count = (id: unknown) => {
    if (isSafeId(id)) maxId = Math.max(maxId, id)
  }
  for (const item of src.nodes) if (item && typeof item === 'object') count((item as Node).id)
  const { seq: rawSeq, events: rawEvents } = raw as { seq?: unknown; events?: unknown }
  count(rawSeq)
  // Before the lines are read: one that points at a missing row loses its pointer below.
  if (Array.isArray(rawEvents)) for (const e of rawEvents) if (e && typeof e === 'object') count((e as Event).node)
  /** Ids too big to keep (another tool's, a time stamp's), old → new. */
  const shrunk = new Map<unknown, number>()
  for (const item of src.nodes) {
    const id = item && typeof item === 'object' ? (item as Node).id : undefined
    if (typeof id === 'number' && id > MAX_SEQ && !shrunk.has(id)) shrunk.set(id, ++maxId)
  }
  const idOf = (id: unknown): number | undefined => shrunk.get(id) ?? (isSafeId(id) ? id : undefined)
  for (const item of src.nodes) {
    if (!item || typeof item !== 'object') continue
    const n = item as Record<string, unknown>
    let id = idOf(n.id) ?? 0
    if (!id || seen.has(id)) id = ++maxId
    if (id > MAX_ID) throw new Error('document has too many items')
    seen.add(id)
    const node: Node = {
      id,
      title: typeof n.title === 'string' ? n.title : String(n.title ?? ''),
      status: n.status === 'none' || isLane(n.status) ? (n.status as Status) : 'pending',
      parent: idOf(n.parent) ?? null,
    }
    if (typeof n.body === 'string' && n.body.trim()) node.body = n.body
    if (n.urgent === true) node.urgent = true
    if (n.loose === true) node.loose = true
    if (isIsoDate(n.due)) node.due = n.due
    if (typeof n.next === 'string' && n.next.trim()) node.next = n.next
    if (isIsoDate(n.start)) node.start = n.start
    if (typeof n.prompt === 'string' && n.prompt.trim()) node.prompt = n.prompt.slice(0, MAX_PROMPT)
    if (n.by === 'claude') node.by = 'claude'
    if (typeof n.leftOff === 'string' && n.leftOff.trim()) node.leftOff = n.leftOff
    if (Array.isArray(n.links)) {
      const links: Link[] = []
      for (const l of n.links) {
        if (l && typeof l === 'object' && isSafeUrl((l as Link).url)) {
          const url = String((l as Link).url).trim()
          links.push({ label: typeof (l as Link).label === 'string' && (l as Link).label.trim() ? (l as Link).label.trim() : hostOf(url), url })
        }
      }
      if (links.length) node.links = links.slice(0, 20)
    }
    if (n.tonight === true) node.tonight = true
    if (typeof n.touched === 'number' && Number.isFinite(n.touched) && n.touched > 0) node.touched = Math.round(n.touched)
    if (typeof n.spent === 'number' && Number.isFinite(n.spent) && n.spent > 0) node.spent = Math.round(n.spent)
    nodes.push(node)
  }
  const ids = new Set(nodes.map((n) => n.id))
  for (const node of nodes) {
    if (node.parent != null && !ids.has(node.parent)) node.parent = null
  }
  // Break cycles: walk up from each node; if it comes back round, cut it loose at the top.
  const parentOf = new Map(nodes.map((n) => [n.id, n.parent]))
  for (const node of nodes) {
    const path = new Set<number>([node.id])
    let at = node.parent
    while (at != null) {
      if (path.has(at)) {
        node.parent = null
        parentOf.set(node.id, null)
        break
      }
      path.add(at)
      at = parentOf.get(at) ?? null
    }
  }

  // Cut anything nested deeper than MAX_DEPTH loose at that depth, so no walk can run away.
  const byKey = new Map(nodes.map((n) => [n.id, n]))
  for (const node of nodes) {
    let steps = 0
    let at = node.parent
    while (at != null && steps <= MAX_DEPTH) {
      steps += 1
      at = byKey.get(at)?.parent ?? null
    }
    if (steps > MAX_DEPTH) node.parent = null
  }

  const notes: Note[] = []
  const noteIds = new Set<string>()
  if (Array.isArray(src.notes)) {
    for (const item of src.notes) {
      if (!item || typeof item !== 'object') continue
      const n = item as Record<string, unknown>
      let id = typeof n.id === 'string' && n.id ? n.id : noteId()
      if (noteIds.has(id)) id = noteId()
      noteIds.add(id)
      const note: Note = { id, date: typeof n.date === 'string' ? n.date : '', text: typeof n.text === 'string' ? n.text : '' }
      const node = idOf(n.node)
      if (node !== undefined && ids.has(node)) note.node = node
      notes.push(note)
    }
  }
  const events: Event[] = []
  if (Array.isArray(rawEvents)) {
    for (const item of rawEvents) {
      if (!item || typeof item !== 'object') continue
      const e = item as Record<string, unknown>
      if (typeof e.at !== 'number' || !Number.isFinite(e.at) || !isEventKind(e.kind) || typeof e.text !== 'string') continue
      const ev: Event = { at: Math.round(e.at), kind: e.kind, text: e.text }
      const node = idOf(e.node)
      if (node !== undefined && ids.has(node)) ev.node = node
      events.push(ev)
    }
  }
  const doc: Doc = { nodes, notes, events: events.slice(-MAX_EVENTS) }
  if (maxId) doc.seq = maxId
  const lastSeenRaw = (raw as { lastSeen?: unknown }).lastSeen
  if (typeof lastSeenRaw === 'number' && Number.isFinite(lastSeenRaw) && lastSeenRaw > 0) doc.lastSeen = Math.round(lastSeenRaw)
  return freeze(normalize(doc))
}

function isSafeId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_SEQ
}

/* ---------------------------------------------------------------- restoring */

/**
 * Puts back nodes that a delete removed, into whatever the doc is now — so
 * "Undo" on a delete brings that back without also undoing anything done since.
 * Each comes back after the node it followed; one whose parent has since gone
 * comes back as a project. Notes that were hitched to them are hitched again.
 */
export function restoreRemoved(current: Doc, before: Doc, removedIds: readonly number[]): Doc {
  const wanted = new Set(removedIds)
  const next = clone(current)
  const have = new Set(next.nodes.map((n) => n.id))
  before.nodes.forEach((node, at) => {
    if (!wanted.has(node.id) || have.has(node.id)) return
    const prevId = before.nodes[at - 1]?.id
    const prevAt = prevId == null ? -1 : next.nodes.findIndex((n) => n.id === prevId)
    next.nodes.splice(prevId == null ? 0 : prevAt < 0 ? next.nodes.length : prevAt + 1, 0, { ...node })
    have.add(node.id)
  })
  for (const node of next.nodes) if (node.parent != null && !have.has(node.parent)) node.parent = null
  for (const note of next.notes) {
    const old = before.notes.find((x) => x.id === note.id)
    if (note.node == null && old?.node != null && wanted.has(old.node)) note.node = old.node
  }
  return freeze(normalize(next))
}

/** Puts back a note that was removed, where it was. */
export function restoreNote(current: Doc, before: Doc, id: string): Doc {
  if (current.notes.some((n) => n.id === id)) return current
  const at = before.notes.findIndex((n) => n.id === id)
  if (at < 0) return current
  const next = clone(current)
  next.notes.splice(Math.min(at, next.notes.length), 0, { ...before.notes[at] })
  return freeze(next)
}
