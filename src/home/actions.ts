import { ACTIVE_CAP, BOARD_LANES, allLaneGroups, laneCount, laneGroups } from '../model/board'
import { addressRefused } from '../model/bridge'
import { briefOf, formatDuration } from '../model/brief'
import { UNSORTED, folderNamed, parseCapture, splitFolder } from '../model/capture'
import { clipOf } from '../model/clip'
import { coworkHandoff } from '../model/cowork'
import { NOT_A_DATE, parseDate } from '../model/dates'
import {
  addNode,
  addTrees,
  byId,
  cardOf,
  childrenOf,
  claim,
  depthOf,
  editRows,
  hostOf,
  inSubtree,
  indentNode,
  isCard,
  isSafeUrl,
  kindOf,
  laneOf,
  logEvent,
  moveCard,
  outdentNode,
  projectOf,
  removeNote,
  removeRows,
  reparentNode,
  shiftNode,
  subtreeIds,
  tonightOf,
  topRows,
  updateNode,
  type RowEdit,
} from '../model/doc'
import { addDraft, fileDraft, isDraft, parseTree } from '../model/draft'
import { fileNote, plainNotes } from '../model/note'
import { nestOrder } from '../model/nest'
import { applyPlan, type PlanRow } from '../model/report'
import { bookSession, type Session } from '../model/session'
import { NOT_A_MONTH, findLink, pathOf, withoutLink } from '../model/shell'
import { monthOf } from '../model/timesheet'
import { exportFileName, exportText, importText, sizeLabel, snapStamp, type Backup } from '../model/store'
import type { Change } from '../model/since'
import { treeText } from '../model/tree'
import { LANE_LABEL, type Doc, type EventKind, type Lane, type Node } from '../model/types'
import { leftOffByClaude } from '../model/verbs'
import { dueDate } from '../session/time'
import type { BridgeStatus } from '../session/useBridge'
import { inboxLines, nextLine, shownLines, taskOf, type Report } from './inbox'
import { keyName, matches, type KeyLike } from './keys'
import { takeLotBack, takeOneBack } from './sinceWords'
import type { Edit, Say, Ui, UiEvent } from './state'
import { answer, onWaiting } from './waiting'

/*
 * The one action registry. Every key press, right-click menu item and drag in
 * the home goes through `perform`, so a thing done by key, by mouse or by
 * command reads the same and lands the same. The ids, keys and focus are the
 * rows of docs/ACTIONS.md (a test holds them to it); the strings are
 * docs/VOICE.md's. Pure: a run takes the doc and the UI state and returns what
 * should change; it never writes anything itself.
 *
 * Conventions a caller needs:
 *   - `t.id` defaults to the cursor; `t.id: null` is "no row" (focus-project clears).
 *   - Text-taking actions run twice: without `t.text` they open the field
 *     (`ui: [{type:'edit'}]`), with it they apply it.
 *   - Actions that depend on which of their keys was pressed read it from
 *     `t.text`, as ACTIONS.md writes it or as KeyboardEvent.key spells it:
 *     cursor-move (`j` `k` `↓` `↑` `g` `G` `Home` `End`), cursor-lane (`h` `l`),
 *     reorder (`↑` `↓`), shove (`Shift+H` `Shift+L`), mark (`Space` `J` `K`
 *     `Shift+↓` `Shift+↑` `Ctrl+A`, or `range` for a Shift+click), put (`p`,
 *     or `P` for inside). cursor-move and mark also take `t.id`.
 *   - While rows are marked, a BATCH action from a key, or aimed at a marked
 *     row, is `performBatch`'s: it acts on every marked row (`batches` says when).
 *   - A drop that means nothing returns no doc (so no undo step).
 *   - `command: true` is a prompt-line command (src/home/commands.ts): it names
 *     its row, so the keys' "tree only" rule does not hold it back.
 *   - The side effects an outcome asks for (`copy`, `open`, `file`, `pick`,
 *     `swap`, `wire`, `offer`, `paste`, `clock`, `booked`) are `apply`'s to carry out (src/home/useVault.ts).
 *   - The inbox actions name their line (a draft's note id, a report's key) by
 *     `t.text`, the line the keys are on (`ui.draft`) by default.
 */

/** `name`: a file's name, with `text` its contents (import-file). `report`: the waiting report the `rows` came from. */
export type Target = { rows?: PlanRow[]; report?: string; at?: number; id?: number | null; parent?: number | null; before?: number | null; lane?: Lane; text?: string; name?: string; command?: true }
export type Ctx = {
  doc: Doc
  ui: Ui
  today: string
  now: number
  /** The saved snapshots, newest first; read only when an action asks. */
  snaps?: () => readonly Backup[]
  /** The PC helper's bridge: switched on or not, how it answers, where, and whether a token is saved. */
  wire?: WireState
  /** The session clock running now (`vault:session`); null or absent: none. */
  clock?: Session | null
  /** The reports waiting in inbox/, oldest first, as they are now; read only when an action asks. */
  reports?: () => readonly Report[]
  /** What Claude did, as `since` lists it; read only when an action asks. */
  since?: () => readonly Change[]
}

/** The bridge as the wire sheet tells it. `token` says only whether one is saved: the token itself is never shown. */
export type WireState = { on: boolean; status: BridgeStatus; url: string; token: boolean }
export type Outcome = {
  doc?: Doc
  ui?: UiEvent[]
  say?: Say
  copy?: string
  open?: string
  history?: 'undo' | 'redo'
  /** A file to hand the browser to save. */
  file?: { name: string; text: string }
  /** Ask for a file: the hidden picker for that action. */
  pick?: 'import'
  /** `doc` replaces the board: the outgoing one is snapshotted first, the swap is one undo step, then the ui resets. */
  swap?: true
  /** Switch the PC helper's bridge on or off (its settings, never the board). */
  wire?: 'on' | 'off'
  /** Answer the standing offer: run its action. */
  offer?: 'take'
  /** Read the clipboard and paste what it holds as a tree (`paste-tree` with its text); refused, say so. */
  paste?: true
  /** This waiting report is answered: once `doc` is saved (or at once, with no `doc`) it leaves inbox/ and the helper. */
  answered?: Report
  /** The session clock from here on: a session starts (or moves) it, null stops it; absent leaves it as it is. */
  clock?: Session | null
  /**
   * The board `doc` is made from, set first without an undo step of its own,
   * so undo of `doc` comes back to it: a delete that takes the clock's task
   * books the time here, and undo brings the task back with its time.
   */
  booked?: Doc
}

export type ActionDef = {
  /** The ACTIONS.md id. */
  id: string
  /** As ACTIONS.md writes them. */
  keys: readonly string[]
  /** `notice`: only while an offer stands on the prompt line, and nothing else holds the keys. `inbox`: while the keys are on a line in inbox/. `sheet`: a line of the open sheet has the keys, and the sheet hands them on itself. */
  focus: 'tree' | 'board' | 'field' | 'drawer' | 'any' | 'all' | 'notice' | 'inbox' | 'sheet'
  /** The verb column, for the menu. */
  label: string
  /** Does it apply to this row? `key` is the key pressed, when a key is what asks. */
  when?: (ctx: Ctx, id: number | null, key?: string) => boolean
  run: (ctx: Ctx, t: Target) => Outcome
}

/* ----------------------------------------------------------------- helpers */

const name = (n: Node): string => n.title.trim() || '_'
const quoted = (title: string): string => `“${title.trim() || '_'}”`
const ok = (text: string): Say => ({ text, code: 0 })
/** A command or batch that would change nothing: the change is already so. VOICE `no-change`. */
export const NO_CHANGE = 'nothing changed.'
const refuse = (text: string): Outcome => ({ say: { text, code: 1 } })
const NOTHING: Outcome = {}

/** The row an action is about: `t.id` when given (null included), else the cursor. */
const rowOf = (ctx: Ctx, t: Target): number | null => (t.id !== undefined ? t.id : ctx.ui.cursor)
const nodeOf = (ctx: Ctx, t: Target): Node | undefined => byId(ctx.doc, rowOf(ctx, t))

/** `homepage/SITE REDESIGN` — a path as the status line echoes it. */
const where = (doc: Doc, id: number | null): string => pathOf(doc, id).replace(/^~\/?/, '')
/** `brand/`, or `~` for the top: the name the shell's `mv` echoes. */
const dest = (doc: Doc, id: number | null): string => {
  const node = byId(doc, id)
  return node ? `${name(node)}/` : '~'
}

const isFolder = (n: Node | undefined): n is Node & { parent: null } => n !== undefined && n.parent === null
const isRow = (n: Node | undefined): n is Node => n !== undefined && n.parent !== null

/** The tree is what the keys act on: the tree zone, or the drawer/prompt over the tree side. */
const onTree = (ui: Ui): boolean => ui.zone === 'tree' || (ui.face === 'tree' && ui.zone !== 'board')

/** The card a change is written against: the row itself when it is one, else its card. */
const cardIdOf = (doc: Doc, id: number): number => cardOf(doc, id)?.id ?? id

/** The trail stamp: the line goes on the row's card, and the row and its card are touched. */
function stamp(doc: Doc, id: number, kind: EventKind, text: string, at: number): Doc {
  const target = cardIdOf(doc, id)
  let next = byId(doc, id) ? updateNode(doc, id, { touched: at }) : doc
  if (target !== id && byId(next, target)) next = updateNode(next, target, { touched: at })
  return logEvent(next, kind, text, byId(next, target) ? target : undefined, at)
}

type Line = { kind: EventKind; text: string; on?: number }

/** A row Jake changed: his now (no `by`), touched now, with a trail line when it writes one. */
function mine(doc: Doc, id: number, at: number, line?: Line): Doc {
  let next = claim(doc, id)
  if (line) next = stamp(next, line.on ?? id, line.kind, line.text, at)
  return byId(next, id)?.touched === at ? next : updateNode(next, id, { touched: at })
}

function sameNode(a: Node, b: Node): boolean {
  const ka = Object.keys(a) as (keyof Node)[]
  if (ka.length !== Object.keys(b).length) return false
  return ka.every((k) => (k === 'links' ? JSON.stringify(a.links) === JSON.stringify(b.links) : a[k] === b[k]))
}

/** Nothing about any row changed (order included). */
function same(a: Doc, b: Doc): boolean {
  return a === b || (a.nodes.length === b.nodes.length && a.nodes.every((n, i) => sameNode(n, b.nodes[i])))
}

/** Rows the tree shows, in cursor order. The directory tucked beside the board hides subtasks. */
function treeOrder(ctx: Ctx): number[] {
  return nestOrder(ctx.doc, { folded: ctx.ui.folded, tucked: ctx.ui.face === 'board', dusted: ctx.ui.dusted })
}

/** Children the tree shows under a row. */
function shownKids(ctx: Ctx, id: number): Node[] {
  if (ctx.ui.face === 'board' && depthOf(ctx.doc, id) >= 1) return []
  return childrenOf(ctx.doc, id).filter((k) => ctx.ui.dusted || k.status !== 'dusted')
}

/** Board lanes as the cursor walks them: each lane's cards in group order. */
function boardLanes(ctx: Ctx): number[][] {
  const all = allLaneGroups(ctx.doc, ctx.ui.cwd, ctx.today)
  return BOARD_LANES.map((lane) => all[lane].flatMap((g) => g.cards.map((c) => c.id)))
}

/** Where the cursor is on the board: its lane and place, or null when it is on no card shown. */
function boardSpot(ctx: Ctx): { lane: number; at: number } | null {
  const lanes = boardLanes(ctx)
  for (let lane = 0; lane < lanes.length; lane += 1) {
    const at = ctx.ui.cursor == null ? -1 : lanes[lane].indexOf(ctx.ui.cursor)
    if (at >= 0) return { lane, at }
  }
  return null
}

const cursorTo = (ctx: Ctx, id: number | undefined): Outcome => (id === undefined || id === ctx.ui.cursor ? NOTHING : { ui: [{ type: 'cursor', id }] })

/** After a delete: the next row still shown, else the one before. */
function cursorAfterRemove(ctx: Ctx, gone: ReadonlySet<number>, after: Doc): UiEvent[] {
  if (ctx.ui.cursor == null || !gone.has(ctx.ui.cursor)) return []
  const order = ctx.ui.zone === 'board' ? (boardLanes(ctx)[boardSpot(ctx)?.lane ?? 0] ?? []) : treeOrder(ctx)
  const at = order.indexOf(ctx.ui.cursor)
  const alive = (id: number) => !gone.has(id) && byId(after, id) !== undefined
  const next = order.slice(at + 1).find(alive) ?? order.slice(0, Math.max(at, 0)).reverse().find(alive)
  return [{ type: 'cursor', id: next ?? null }]
}

/* ---------------------------------------------------------------- the runs */

function cursorMove(ctx: Ctx, t: Target): Outcome {
  if (t.id !== undefined) return t.id === ctx.ui.cursor ? NOTHING : { ui: [{ type: 'cursor', id: t.id }] }
  const key = keyName(t.text ?? 'j')
  const { ui, doc } = ctx
  let order: number[]
  if (ui.zone === 'board') {
    const lanes = boardLanes(ctx)
    const spot = boardSpot(ctx)
    order = spot ? lanes[spot.lane] : (lanes.find((l) => l.length > 0) ?? [])
  } else if (ui.zone === 'drawer' && ui.open != null) order = subtreeIds(doc, ui.open)
  else order = treeOrder(ctx)
  if (!order.length) return NOTHING
  const at = ui.cursor == null ? -1 : order.indexOf(ui.cursor)
  const last = order.length - 1
  const to =
    key === 'g' || key === 'Home' ? 0 : key === 'G' || key === 'End' ? last : at < 0 ? 0 : key === 'k' || key === 'ArrowUp' ? Math.max(at - 1, 0) : Math.min(at + 1, last)
  return cursorTo(ctx, order[to])
}

function cursorLane(ctx: Ctx, t: Target): Outcome {
  const key = keyName(t.text ?? 'l')
  const dir = key === 'h' || key === 'ArrowLeft' ? -1 : 1
  const lanes = boardLanes(ctx)
  const spot = boardSpot(ctx)
  if (!spot) return cursorTo(ctx, lanes.find((l) => l.length > 0)?.[0])
  for (let lane = spot.lane + dir; lane >= 0 && lane < lanes.length; lane += dir) {
    if (lanes[lane].length) return cursorTo(ctx, lanes[lane][Math.min(spot.at, lanes[lane].length - 1)])
  }
  return NOTHING
}

const TREE_ONLY = refuse('tree only. v')

function fold(ctx: Ctx, t: Target): Outcome {
  if (!onTree(ctx.ui)) return TREE_ONLY
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  if (shownKids(ctx, node.id).length && !ctx.ui.folded.includes(node.id)) return { ui: [{ type: 'fold', id: node.id, folded: true }] }
  return node.parent == null ? NOTHING : cursorTo(ctx, node.parent)
}

function unfold(ctx: Ctx, t: Target): Outcome {
  if (!onTree(ctx.ui)) return TREE_ONLY
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  const kids = shownKids(ctx, node.id)
  if (!kids.length) return NOTHING
  if (ctx.ui.folded.includes(node.id)) return { ui: [{ type: 'fold', id: node.id, folded: false }] }
  return cursorTo(ctx, kids[0].id)
}

function newFolder(ctx: Ctx, t: Target): Outcome {
  if (t.text === undefined) return { ui: [{ type: 'edit', edit: { kind: 'new', parent: null, before: null } }] }
  const title = t.text.trim()
  if (!title) return { ui: [{ type: 'edit', edit: null }] }
  const made = addNode(ctx.doc, { parent: null, title, before: t.before ?? null })
  return {
    doc: stamp(made.doc, made.id, 'created', 'created', ctx.now),
    say: ok(`mkdir ${title}/`),
    ui: [
      { type: 'edit', edit: null },
      { type: 'cursor', id: made.id },
    ],
  }
}

const nextSibling = (doc: Doc, node: Node): number | null => {
  const sibs = childrenOf(doc, node.parent)
  return sibs[sibs.findIndex((s) => s.id === node.id) + 1]?.id ?? null
}

/** `parent` null: no folder in scope, so the task goes to `unsorted/` (`lane` says it is a task, never a folder). */
type Place = { parent: number; before: number | null; lane?: Lane } | { parent: null; before: null; lane: Lane }

/** Where a new task goes: inside a folder, below a task, into the folder in scope, or (none) loose. */
function taskPlace(ctx: Ctx, t: Target): Place {
  if (t.parent === null) return { parent: null, before: null, lane: t.lane ?? 'pending' }
  if (t.parent != null) return { parent: t.parent, before: t.before ?? null, ...(t.lane && { lane: t.lane }) }
  const node = nodeOf(ctx, t)
  // A finished card's lane has no field to type in: its new neighbour is pending.
  const onLane = ctx.ui.zone === 'board' && node && isCard(ctx.doc, node) ? BOARD_LANES.find((l) => l === laneOf(node.status)) ?? 'pending' : undefined
  const lane = t.lane ?? onLane
  const withLane = (p: { parent: number; before: number | null }): Place => (lane ? { ...p, lane } : p)
  if (t.lane && ctx.ui.cwd != null && byId(ctx.doc, ctx.ui.cwd)) return withLane({ parent: ctx.ui.cwd, before: null })
  if (isFolder(node)) return withLane({ parent: node.id, before: null })
  if (node && kindOf(ctx.doc, node.id) === 'task') return withLane({ parent: node.parent!, before: nextSibling(ctx.doc, node) })
  if (node) return withLane({ parent: projectOf(ctx.doc, node.id)!.id, before: null })
  if (ctx.ui.cwd != null && byId(ctx.doc, ctx.ui.cwd)) return withLane({ parent: ctx.ui.cwd, before: null })
  return { parent: null, before: null, lane: lane ?? 'pending' }
}

/** Where a new subtask goes: inside a task, or below a subtask. */
function subtaskPlace(ctx: Ctx, t: Target): Place | null {
  if (t.parent != null) return { parent: t.parent, before: t.before ?? null }
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return null
  if (kindOf(ctx.doc, node.id) === 'task') return { parent: node.id, before: null }
  return { parent: node.parent!, before: nextSibling(ctx.doc, node) }
}

/**
 * A new task's folder: the one its line names (`harbour/ SEND THE INVOICE`),
 * else the one it was typed in, else `unsorted/`, made here in the same doc
 * (one undo step) the first time.
 */
function fileTask(ctx: Ctx, t: Target): Outcome {
  const place = taskPlace(ctx, t)
  if (!t.text?.trim()) return newRow(ctx, t, place)
  const named = splitFolder(ctx.doc, t.text.trim())
  // The folder alone names no task: refused as any line with no name is, and the field stays.
  if (!named.text) return refuse('needs a name.')
  if (named.parent != null) return newRow(ctx, { ...t, text: named.text }, { parent: named.parent, before: null, ...(place.lane && { lane: place.lane }) })
  if (place.parent !== null) return newRow(ctx, t, place)
  const there = folderNamed(ctx.doc, UNSORTED)
  if (there) return newRow(ctx, t, { ...place, parent: there.id })
  const made = addNode(ctx.doc, { parent: null, title: UNSORTED })
  return newRow({ ...ctx, doc: stamp(made.doc, made.id, 'created', 'created', ctx.now) }, t, { ...place, parent: made.id })
}

function newRow(ctx: Ctx, t: Target, place: Place | null): Outcome {
  if (!place) return NOTHING
  const parent = byId(ctx.doc, place.parent)
  if (t.text === undefined && (parent || place.parent === null)) {
    const edit: Edit = { kind: 'new', parent: place.parent, before: place.before, ...(place.lane && { lane: place.lane }) }
    return { ui: [{ type: 'edit', edit }] }
  }
  if (t.text === undefined) return NOTHING
  if (!t.text.trim()) return { ui: [{ type: 'edit', edit: null }] }
  if (!parent) return NOTHING
  const cap = parseCapture(t.text, new Date(ctx.now))
  if (!cap.ok) return refuse(cap.error)
  const status = parent.parent === null && place.lane ? place.lane : undefined
  const made = addNode(ctx.doc, { parent: parent.id, title: cap.title, due: cap.due, urgent: cap.urgent, next: cap.next, before: place.before, status })
  if (made.id < 0) return NOTHING
  const own = cardIdOf(made.doc, made.id) === made.id
  return {
    doc: stamp(made.doc, made.id, 'created', own ? 'created' : `added ${quoted(cap.title)}`, ctx.now),
    say: ok(`touch ${where(ctx.doc, parent.id)}/${cap.title}`),
    ui: [
      { type: 'edit', edit: null },
      { type: 'cursor', id: made.id },
    ],
  }
}

function capture(ctx: Ctx, t: Target): Outcome {
  const parent = t.parent != null ? byId(ctx.doc, t.parent) : nodeOf(ctx, t)
  const subtask = parent && (t.parent != null ? parent.parent !== null : kindOf(ctx.doc, parent.id) === 'subtask')
  return subtask ? newRow(ctx, t, subtaskPlace(ctx, t)) : fileTask(ctx, t)
}

function rename(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  if (t.text === undefined) return { ui: [{ type: 'edit', edit: { kind: 'rename', id: node.id } }] }
  const title = t.text.trim()
  const close: UiEvent[] = [{ type: 'edit', edit: null }]
  if (!title || title === node.title) return { ui: close }
  const own = cardIdOf(ctx.doc, node.id) === node.id
  const line = own ? `renamed from ${quoted(node.title)}` : `renamed ${quoted(node.title)} to ${quoted(title)}`
  return {
    doc: mine(updateNode(ctx.doc, node.id, { title }), node.id, ctx.now, { kind: 'renamed', text: line }),
    say: ok(`rename ${name(node)} → ${title}`),
    ui: close,
  }
}

type TextField = 'next' | 'leftOff' | 'body' | 'prompt'

function setText(field: TextField) {
  return (ctx: Ctx, t: Target): Outcome => {
    const node = nodeOf(ctx, t)
    if (!isRow(node)) return NOTHING
    const edit: UiEvent = { type: 'edit', edit: { kind: 'field', id: node.id, field } }
    if (t.text === undefined && (field === 'body' || field === 'prompt')) {
      // The long fields live on the task card: on a line inside a task, open that card (as drawer-open does) and edit it.
      const card = cardOf(ctx.doc, node.id) ?? node
      if (card.id === node.id) return { ui: [{ type: 'open', id: node.id }, edit] }
      return { ui: [{ type: 'open', id: card.id }, { type: 'cursor', id: node.id, zone: 'drawer' }, { type: 'edit', edit: { kind: 'field', id: card.id, field } }] }
    }
    if (t.text === undefined) return { ui: [edit] }
    const close: UiEvent[] = [{ type: 'edit', edit: null }]
    const value = field === 'next' || field === 'leftOff' ? t.text.trim() : t.text.trim() ? t.text : ''
    const was = node[field] ?? ''
    if (value === was) return { ui: close }
    const next = updateNode(ctx.doc, node.id, { [field]: value })
    if (same(ctx.doc, next)) return { ui: close }
    let line: Line | undefined
    if (field === 'leftOff' && value) line = { kind: 'leftoff', text: `left off: ${value}` }
    if (field === 'body') line = { kind: 'note', text: !value.trim() ? 'description cleared' : was.trim() ? 'description edited' : 'description added' }
    const said =
      field === 'next'
        ? value
          ? `${name(node)} > ${value}`
          : `${name(node)} next cleared`
        : field === 'leftOff'
          ? `${name(node)} left off ${value ? 'set' : 'cleared'}`
          : field === 'body'
            ? `${name(node)} body ${value ? 'set' : 'cleared'}`
            : `${name(node)} prompt ${value ? 'saved' : 'cleared'}`
    return { doc: mine(next, node.id, ctx.now, line), say: ok(said), ui: close }
  }
}

/* ------------------------------------------------------------ row edits */
/*
 * What one row's change is, worked out once for a single action and for a
 * batch alike, then made by doc.ts `editRows` (`removeRows` for a delete): a
 * single action reads the doc, a batch reads each row as the rows before it
 * left it, and every batch is one copy of the board, however many rows.
 */

/** The rows as the edits so far have left them (lane, loose, tonight; the order for placing), over the doc. */
type View = { doc: Doc; read: (id: number | null | undefined) => Node | undefined; order: () => number[]; put: (e: RowEdit) => void }

function viewOf(doc: Doc): View {
  const over = new Map<number, Node>()
  let ids: number[] | null = null
  const read = (id: number | null | undefined) => (id == null ? undefined : (over.get(id) ?? byId(doc, id)))
  const order = () => (ids ??= doc.nodes.map((n) => n.id))
  return {
    doc,
    read,
    order,
    put(e) {
      const n = read(e.id)
      if (!n) return
      const m: Node = { ...n }
      if (e.status !== undefined && m.parent != null) m.status = e.status
      if (e.loose) m.loose = true
      if (e.patch?.tonight !== undefined) {
        if (e.patch.tonight) m.tonight = true
        else delete m.tonight
      }
      over.set(e.id, m)
      if (e.before === undefined || e.before === e.id) return
      const list = order()
      list.splice(list.indexOf(e.id), 1)
      const to = e.before == null ? -1 : list.indexOf(e.before)
      if (to < 0) list.push(e.id)
      else list.splice(to, 0, e.id)
    },
  }
}

const cardIn = (v: View, node: Node): boolean => node.parent != null && (node.loose === true || v.read(node.parent)?.parent == null)

/** The card a row is shown inside: itself if it is one, else the nearest one above it. */
function cardAbove(v: View, id: number): Node | undefined {
  const seen = new Set<number>()
  for (let n = v.read(id); n && !seen.has(n.id); n = v.read(n.parent)) {
    if (cardIn(v, n)) return n
    seen.add(n.id)
  }
  return undefined
}

/** A card dropped where it already is: its lane, just above the card it already sits above. */
function samePlace(v: View, node: Node, lane: Lane, before: number | null): boolean {
  if (before === node.id) return true
  if (node.status !== lane) return false
  const order = v.order()
  for (let i = order.indexOf(node.id) + 1; i < order.length; i += 1) {
    const n = v.read(order[i])
    if (n && cardIn(v, n) && n.status === lane) return n.id === before
  }
  return before === null
}

/**
 * A row sent to a lane (placed above `before` when given), always the
 * same way: a card changes lane (done again on a done card is
 * undone, back to pending); a line inside a task is ticked or unticked for
 * done, else pulled out as its own card. Null: nothing would change.
 */
function laneEdit(v: View, node: Node, lane: Lane, before?: number | null): RowEdit | null {
  if (!isRow(node)) return null
  const id = node.id
  const place = before !== undefined ? { before } : {}
  if (!cardIn(v, node)) {
    if (lane === 'done') {
      const status: Lane = node.status === 'done' ? 'pending' : 'done'
      const card = cardAbove(v, id)?.id ?? id
      return { id, status, claim: true, touch: [id, card], event: { kind: 'ticked', text: `${status === 'done' ? 'ticked' : 'unticked'} ${quoted(node.title)}`, node: card } }
    }
    return { id, status: lane, loose: true, ...place, claim: true, touch: [id], event: { kind: 'moved', text: `pulled → ${LANE_LABEL[lane]}`, node: id } }
  }
  const to: Lane = lane === 'done' && before === undefined && node.status === 'done' ? 'pending' : lane
  if (before !== undefined ? samePlace(v, node, to, before) : node.status === to) return null
  const line = node.status !== to ? { event: { kind: 'moved' as const, text: `→ ${LANE_LABEL[to]}`, node: id } } : {}
  return { id, status: to, ...place, claim: true, touch: [id], ...line }
}

/** Urgent flipped. */
const urgentEdit = (node: Node): RowEdit => ({ id: node.id, patch: { urgent: !node.urgent }, claim: true, touch: [node.id] })

const TONIGHT_MAX = 3

/** The row's card on or off tonight's shelf; `full` for a fourth. Null: no card. */
function tonightEdit(v: View, node: Node, held: number): RowEdit | 'full' | null {
  const card = cardAbove(v, node.id)
  if (!card) return null
  const on = !card.tonight
  if (on && held >= TONIGHT_MAX) return 'full'
  return { id: card.id, patch: { tonight: on }, claim: true, touch: [card.id], event: { kind: 'tonight', text: on ? "on tonight's shelf" : "off tonight's shelf", node: card.id } }
}

/** A due or start date set (`''` clears); a due date writes the trail line on the row's card. Null: it is already so. */
function dateEdit(v: View, node: Node, field: 'due' | 'start', date: string, now: number): RowEdit | null {
  if ((node[field] ?? '') === date) return null
  const edit: RowEdit = { id: node.id, patch: { [field]: date }, claim: true, touch: [node.id] }
  if (field !== 'due') return edit
  const card = cardAbove(v, node.id)?.id ?? node.id
  return { ...edit, touch: [node.id, card], event: { kind: 'due', text: date ? `due ${dueDate(date, new Date(now))}` : 'due date cleared', node: card } }
}

/** A row docked under `parent` where it stands, a line again; the trail line goes on the parent's card. Null: it cannot go there, or is there. */
function dockEdit(doc: Doc, node: Node, parent: number): RowEdit | null {
  if (!byId(doc, parent) || node.parent == null || parent === node.id || inSubtree(doc, node.id, parent)) return null
  if (node.parent === parent && !node.loose) return null
  const card = cardOf(doc, parent)?.id ?? parent
  return { id: node.id, dock: parent, claim: true, touch: [parent, card, node.id], event: { kind: 'moved', text: `docked ${quoted(node.title)}`, node: card } }
}

/**
 * A row moved into `to` (null: a folder of its own), above `before` when that
 * is a row there; a loose card back onto the task it came out of docks.
 */
function moveEdit(doc: Doc, node: Node, to: number | null, before?: number | null): { edit: RowEdit } | { refuse: string } | null {
  if (to != null && !byId(doc, to)) return null
  if (to != null && (to === node.id || inSubtree(doc, node.id, to))) return { refuse: `can't move ${name(node)} into itself` }
  if (node.loose && to != null && node.parent === to) {
    const edit = dockEdit(doc, node, to)
    return edit ? { edit } : null
  }
  if (node.parent === to) return { refuse: `${name(node)} is already in ${dest(doc, to)}` }
  const at = before != null && byId(doc, before)?.parent === to ? { before } : {}
  return { edit: { id: node.id, reparent: to, ...at, claim: true, touch: [node.id] } }
}

/** The trail line a delete writes. */
const deletedLine = (n: Node): string => `deleted ${quoted(n.title)}`

/* ------------------------------------------------------- the runs, again */

function setDate(field: 'due' | 'start') {
  return (ctx: Ctx, t: Target): Outcome => {
    const node = nodeOf(ctx, t)
    if (!isRow(node)) return NOTHING
    if (t.text === undefined) return { ui: [{ type: 'edit', edit: { kind: 'field', id: node.id, field } }] }
    const typed = t.text.trim().toLowerCase()
    const clear = typed === '' || typed === '-'
    const date = clear ? '' : parseDate(typed, new Date(ctx.now))
    if (date === null) return refuse(NOT_A_DATE)
    const close: UiEvent[] = [{ type: 'edit', edit: null }]
    const edit = dateEdit(viewOf(ctx.doc), node, field, date, ctx.now)
    if (!edit) return { ui: close }
    const said = field === 'due' ? (clear ? 'no due' : `${name(node)} !${typed}`) : clear ? 'no wait' : `${name(node)} waits till ${typed}`
    return { doc: editRows(ctx.doc, [edit], ctx.now), say: ok(said), ui: close }
  }
}

function link(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  if (t.text === undefined) return { ui: [{ type: 'edit', edit: { kind: 'field', id: node.id, field: 'link' } }] }
  const [url, ...rest] = t.text.trim().split(/\s+/)
  if (!url) return { ui: [{ type: 'edit', edit: null }] }
  if (!isSafeUrl(url)) return refuse('not a link. http or https only.')
  const label = rest.join(' ') || hostOf(url)
  const next = updateNode(ctx.doc, node.id, { links: [...(node.links ?? []), { label, url }] })
  return { doc: mine(next, node.id, ctx.now), say: ok(`${name(node)} linked ${label}`), ui: [{ type: 'edit', edit: null }] }
}

/** The longest note a trail line holds. */
const MAX_NOTE = 500

/**
 * A note on a row: one line added to its card's trail, as typed (the task
 * card's note line, `n`, `note PATH "TEXT"`); a note on a subtask names it.
 * It is kept in the board and goes nowhere else: VAULT sends nothing. An
 * empty note is no note. It is said about the row, not done to it, so the
 * row itself is left as it was (still Claude's if it was, same `touched`).
 */
function note(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  if (t.text === undefined) return { ui: [{ type: 'edit', edit: { kind: 'field', id: node.id, field: 'note' } }] }
  const close: UiEvent[] = [{ type: 'edit', edit: null }]
  const text = t.text.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE)
  if (!text) return { ui: close }
  const card = cardIdOf(ctx.doc, node.id)
  const line = card === node.id ? text : `“${node.title.trim()}”: ${text}`
  return { doc: logEvent(ctx.doc, 'note', line, byId(ctx.doc, card) ? card : node.id, ctx.now), say: ok(`${name(node)} noted`), ui: close }
}

/** Takes one link off a row: `t.text` is its url or label (a unique prefix will do). */
function linkRemove(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node) || t.text === undefined) return NOTHING
  const found = findLink(node, t.text)
  if (!found.ok) return refuse(found.error)
  const label = node.links![found.at].label
  return { doc: mine(withoutLink(ctx.doc, node, found.at), node.id, ctx.now), say: ok(`${name(node)} unlinked ${label}`) }
}

function urgent(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  return { doc: editRows(ctx.doc, [urgentEdit(node)], ctx.now), say: ok(`${node.urgent ? 'no ' : ''}^ ${name(node)}`) }
}

function tonight(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  const held = tonightOf(ctx.doc).length
  const edit = tonightEdit(viewOf(ctx.doc), node, held)
  if (edit === 'full') return refuse('tonight holds three. drop one first.')
  if (!edit) return NOTHING
  return { doc: editRows(ctx.doc, [edit], ctx.now), say: ok(edit.patch!.tonight ? `→ tonight ${held + 1}/${TONIGHT_MAX}` : `off tonight ${held - 1}/${TONIGHT_MAX}`) }
}

function setLane(lane: Lane) {
  return (ctx: Ctx, t: Target): Outcome => {
    const node = nodeOf(ctx, t)
    if (!isRow(node)) return NOTHING
    const edit = laneEdit(viewOf(ctx.doc), node, lane, t.before)
    if (!edit) return NOTHING
    const after = editRows(ctx.doc, [edit], ctx.now)
    const to = edit.status!
    if (!isCard(ctx.doc, node)) return { doc: after, say: ok(edit.loose ? `${name(node)} → ${LANE_LABEL[to]} · own card now` : `[${to === 'done' ? 'x' : ' '}] ${name(node)}`) }
    let said = lane === 'done' && to !== 'done' ? `undone ${name(node)} → PENDING` : to === 'done' ? `done. ${name(node)} ↓` : to === 'dusted' ? `${name(node)} → .dusted/` : `${name(node)} → ${LANE_LABEL[to]}`
    if (to === 'active' && node.status !== 'active' && laneCount(after, 'active', null, ctx.today) > ACTIVE_CAP) said = 'no. finish something.'
    return { doc: after, say: ok(said) }
  }
}

const TRAVEL: Lane[] = ['pending', 'rnd', 'active', 'done']

/** The lane one along from `node`'s: back with `Shift+H`, on with `Shift+L`; none past the ends or from dusted. */
function shoveLane(node: Node, key: string | undefined): Lane | undefined {
  const at = TRAVEL.indexOf(laneOf(node.status))
  return at < 0 ? undefined : TRAVEL[at + (/^(shift\+)?h$/i.test(key ?? '') ? -1 : 1)]
}

function shove(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  const to = shoveLane(node, t.text)
  return to ? setLane(to)(ctx, { id: node.id }) : NOTHING
}

/** How a delete ends: `gone. undo`, or, when it took the clock's task, `clock off · gone. undo`. VOICE `deleted`, `delete-clock`. */
const goneSaid = (stopped: boolean): string => (stopped ? 'clock off · gone. undo' : 'gone. undo')

/** What a delete of one row says. VOICE `delete`, `delete-inside`, `delete-clock`. */
const rmSaid = (doc: Doc, node: Node, stopped = false): Say => {
  const inside = subtreeIds(doc, node.id).length - 1
  return ok(`${inside ? `rm -r ${name(node)} (+${inside})` : `rm ${name(node)}`} · ${goneSaid(stopped)}`)
}

/**
 * A delete that takes the clock's task (the task itself, or its folder) books
 * the session onto it first and stops the clock (ruling M1): real time never
 * goes silently. The booked board lies under the delete (`booked`), so undo
 * brings the task back with its time. Null when the clock is not on a row that goes.
 */
function clockGone(ctx: Ctx, gone: ReadonlySet<number>): { base: Doc; out: Pick<Outcome, 'booked' | 'clock'> } | null {
  const running = ctx.clock
  if (!running || !gone.has(running.id)) return null
  const booked = bookSession(ctx.doc, running, ctx.now).doc
  return { base: booked, out: { clock: null, ...(booked !== ctx.doc && { booked }) } }
}

function remove(ctx: Ctx, node: Node): Outcome {
  const gone = new Set(subtreeIds(ctx.doc, node.id))
  const stop = clockGone(ctx, gone)
  const after = removeRows(stop?.base ?? ctx.doc, [node.id], ctx.now, deletedLine)
  return { doc: after, ...stop?.out, say: rmSaid(ctx.doc, node, stop != null), ui: cursorAfterRemove(ctx, gone, after) }
}

function del(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  const count = subtreeIds(ctx.doc, node.id).length - 1
  if (node.parent === null && count > 0) return { ui: [{ type: 'confirm', confirm: { id: node.id, count } }] }
  return remove(ctx, node)
}

function rmRFolder(ctx: Ctx, t: Target): Outcome {
  const clear: UiEvent = { type: 'confirm', confirm: null }
  const id = t.id !== undefined ? t.id : (ctx.ui.confirm?.id ?? null)
  const node = byId(ctx.doc, id)
  if (t.text !== 'y' || !node) return { ui: [clear] }
  const out = remove(ctx, node)
  return { ...out, ui: [clear, ...(out.ui ?? [])] }
}

function move(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  if (t.parent === undefined) return { ui: [{ type: 'picker', id: node.id }] }
  const out = moveEdit(ctx.doc, node, t.parent, t.before)
  if (!out) return NOTHING
  if ('refuse' in out) return refuse(out.refuse)
  return { doc: editRows(ctx.doc, [out.edit], ctx.now), say: ok(`mv ${name(node)} → ${dest(ctx.doc, t.parent)}`), ui: [{ type: 'picker', id: null }] }
}

function dock(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  if (t.parent === undefined) return { ui: [{ type: 'picker', id: node.id }] }
  if (t.parent == null) return NOTHING
  const edit = dockEdit(ctx.doc, node, t.parent)
  if (!edit) return NOTHING
  return { doc: editRows(ctx.doc, [edit], ctx.now), say: ok(`mv ${name(node)} → ${dest(ctx.doc, t.parent)}`), ui: [{ type: 'picker', id: null }] }
}

/** Shift a row among its siblings until it sits just above `before` (null: last). */
function placeAbove(doc: Doc, id: number, before: number | null): Doc {
  const node = byId(doc, id)!
  const parent = before == null ? node.parent : (byId(doc, before)?.parent ?? node.parent)
  let cur = parent === node.parent ? doc : reparentNode(doc, id, parent)
  for (let i = 0; i < doc.nodes.length; i += 1) {
    const sibs = childrenOf(cur, parent)
    const a = sibs.findIndex((s) => s.id === id)
    const b = before == null ? sibs.length : sibs.findIndex((s) => s.id === before)
    if (a < 0 || b < 0 || b === a + 1) break
    const next = shiftNode(cur, id, b > a ? 1 : -1)
    if (next === cur) break
    cur = next
  }
  return cur
}

function reorder(ctx: Ctx, t: Target): Outcome {
  const { doc } = ctx
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  const done = (next: Doc, said: string): Outcome => (same(doc, next) ? NOTHING : { doc: mine(next, node.id, ctx.now), say: ok(said) })
  if (t.before !== undefined) {
    if (t.before === node.id) return NOTHING
    const b = byId(doc, t.before)
    if (t.before != null && !b) return NOTHING
    if (b && inSubtree(doc, node.id, b.id)) return NOTHING
    // VOICE not-siblings, as the shell's `mv --above`: a reorder never changes the parent (`move` with `before` does).
    if (b && b.parent !== node.parent) return refuse(`${name(node)} and ${name(b)} are not siblings. mv it there first`)
    const next = placeAbove(doc, node.id, t.before)
    const sibs = childrenOf(next, node.parent)
    return done(next, b ? `mv ${name(node)} ↑ above ${name(b)}` : `mv ${name(node)} ↓ below ${name(sibs[sibs.length - 2] ?? node)}`)
  }
  const key = keyName((t.text ?? '↓').replace(/^Alt\+/, ''))
  const dir = key === 'ArrowUp' ? -1 : 1
  if (ctx.ui.zone === 'board' && isCard(doc, node) && !onTree(ctx.ui)) {
    const group = laneGroups(doc, laneOf(node.status), ctx.ui.cwd, ctx.today).find((g) => g.cards.some((c) => c.id === node.id))
    const cards = group?.cards ?? []
    const at = cards.findIndex((c) => c.id === node.id)
    const other = cards[at + dir]
    if (!other) return NOTHING
    const next = moveCard(doc, node.id, node.status as Lane, dir < 0 ? other.id : (cards[at + 2]?.id ?? null))
    return done(next, `mv ${name(node)} ${dir < 0 ? '↑ above' : '↓ below'} ${name(other)}`)
  }
  const sibs = childrenOf(doc, node.parent)
  const other = sibs[sibs.findIndex((s) => s.id === node.id) + dir]
  if (!other) return NOTHING
  return done(shiftNode(doc, node.id, dir), `mv ${name(node)} ${dir < 0 ? '↑ above' : '↓ below'} ${name(other)}`)
}

function indent(ctx: Ctx, t: Target): Outcome {
  if (!onTree(ctx.ui)) return TREE_ONLY
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  const next = indentNode(ctx.doc, node.id)
  if (same(ctx.doc, next)) return NOTHING
  return { doc: mine(next, node.id, ctx.now), say: ok(`mv ${name(node)} → ${dest(next, byId(next, node.id)!.parent)}`) }
}

function outdent(ctx: Ctx, t: Target): Outcome {
  if (!onTree(ctx.ui) && !t.command) return TREE_ONLY
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  const next = outdentNode(ctx.doc, node.id)
  if (same(ctx.doc, next)) return NOTHING
  return { doc: mine(next, node.id, ctx.now), say: ok(`mv ${name(node)} → ${dest(next, byId(next, node.id)!.parent)}`) }
}

function drawerOpen(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  const card = node && cardOf(ctx.doc, node.id)
  if (!node || !card) return NOTHING
  return { ui: card.id === node.id ? [{ type: 'open', id: card.id }] : [{ type: 'open', id: card.id }, { type: 'cursor', id: node.id, zone: 'drawer' }] }
}

function focusProject(ctx: Ctx, t: Target): Outcome {
  const id = rowOf(ctx, t)
  if (id === null) return { ui: [{ type: 'cwd', id: null, doc: ctx.doc }] }
  return isFolder(byId(ctx.doc, id)) ? { ui: [{ type: 'cwd', id, doc: ctx.doc }] } : NOTHING
}

function brief(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  const text = briefOf(ctx.doc, cardIdOf(ctx.doc, node.id), ctx.now)
  return { copy: text, say: ok(`brief copied · ${text.split('\n').length} lines`) }
}

/** The bytes a text takes in a file (UTF-8), as its size is told. */
export const fileBytes = (text: string): number => new TextEncoder().encode(text).length

/** The board, written to `vault-YYYY-MM-DD-HHMM.json`. VOICE `exported`. */
function exportFile(ctx: Ctx): Outcome {
  const name = exportFileName(new Date(ctx.now))
  const text = exportText(ctx.doc)
  return { file: { name, text }, say: ok(`wrote ${name} · ${sizeLabel(fileBytes(text))}`) }
}

/**
 * Without a file it asks for one; with one (`t.text`, named `t.name`) the
 * file's board replaces this one as one undo step. A file that is neither a
 * VAULT export nor a SPECK save changes nothing. VOICE `imported`, `import-bad`.
 */
function importFile(_ctx: Ctx, t: Target): Outcome {
  if (t.text === undefined) return { pick: 'import' }
  const name = t.name?.trim() || 'that file'
  let doc: Doc
  try {
    doc = importText(t.text)
  } catch {
    return refuse(`${name} isn't a VAULT export or a SPECK save. nothing changed.`)
  }
  return { doc, swap: true, say: ok(`read ${name} · ${doc.nodes.length} rows · undo puts yours back`) }
}

/**
 * Without words, the sheet that lists the snapshots; with a number (`restore N`,
 * or Enter on a row) the Nth listed replaces the board as one undo step, yours
 * going to snapshots first. Anything else changes nothing. VOICE `snapshot-restored`, `no-snapshot`.
 */
function snapshots(ctx: Ctx, t: Target): Outcome {
  if (t.text === undefined && t.at === undefined) return { ui: [{ type: 'sheet', sheet: { kind: 'snapshots' } }] }
  const list = ctx.snaps?.() ?? []
  // A sheet row names its snapshot by its time, so a newer one taken since it was drawn cannot change which is restored.
  if (t.at !== undefined) {
    const hit = list.find((b) => b.at === t.at)
    if (!hit) return refuse(`no snapshot ${snapStamp(t.at)}. snapshots lists them`)
    return { doc: hit.doc, swap: true, say: ok(`restored the ${snapStamp(hit.at)} snapshot · undo puts the newer one back`) }
  }
  const word = (t.text ?? '').trim()
  const n = /^\d+$/.test(word) ? Number(word) : 0
  const pick = list[n - 1]
  if (!pick) return refuse(`no snapshot ${word}. snapshots lists them`)
  return { doc: pick.doc, swap: true, say: ok(`restored the ${snapStamp(pick.at)} snapshot · undo puts the newer one back`) }
}

/** Bare, this month's timesheet in the sheet; a word (`nov`, `2026-11`) names another; any other is refused. VOICE `not-a-month`. */
function timesheet(ctx: Ctx, t: Target): Outcome {
  const month = monthOf(t.text?.trim() || undefined, ctx.now)
  return month ? { ui: [{ type: 'sheet', sheet: { kind: 'time', month: month.key } }] } : refuse(NOT_A_MONTH)
}

/** The host and port, as the bridge prints them (`localhost:7331`). */
function wireHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** The bridge's state, one line. VOICE `bridge-off`, `bridge-connecting`, `bridge-on`, `bridge-offline`, `bridge-refused`. */
export function wireLine(w: WireState): string {
  switch (w.status) {
    case 'off':
      return 'bridge off · local only'
    case 'connecting':
      return `bridge connecting · ${wireHost(w.url)}`
    case 'online':
      return `bridge on · ${wireHost(w.url)}`
    case 'offline':
      return 'bridge offline · working locally'
    case 'refused':
      return addressRefused()
  }
}

/** Whether a token is saved, never the token. VOICE `token-state`. */
export const tokenLine = (w: WireState): string => (w.token ? 'token saved' : 'no token. run vault-agent token (or serve) for the link')

const WIRE_OFF: WireState = { on: false, status: 'off', url: '', token: false }

/**
 * Bare, the wire sheet (the switch is in it, never a bare toggle); `on` and
 * `off` flip the switch and say so (`on` says it is connecting, so an old
 * `bridge off` never stands while it syncs); `status` says the line and the
 * token line. VOICE `bridge-connecting`, `bridge-off`, `no-change`, `usage-wire`.
 */
function wire(ctx: Ctx, t: Target): Outcome {
  const w = ctx.wire ?? WIRE_OFF
  const how = t.text?.trim().toLowerCase()
  if (!how) return { ui: [{ type: 'sheet', sheet: { kind: 'wire' } }] }
  if (how === 'status') return { say: ok(`${wireLine(w)} · ${tokenLine(w)}`) }
  if (how !== 'on' && how !== 'off') return refuse('wire on — or wire off, wire status')
  if ((how === 'on') === w.on) return { say: ok('nothing changed.') }
  return how === 'on' ? { wire: 'on', say: ok(wireLine({ ...w, on: true, status: 'connecting' })) } : { wire: 'off', say: ok('bridge off · local only') }
}

/** The offer standing on the prompt line is the bridge's `restore mine`. */
const offersMine = (ctx: Ctx): boolean => ctx.ui.offer?.act?.label === 'restore mine'

/** Answers the standing `restore mine`; with none, nothing to restore. VOICE `nothing-to-restore`. */
function restoreMine(ctx: Ctx): Outcome {
  return offersMine(ctx) ? { offer: 'take' } : refuse('nothing to restore.')
}

function cowork(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  const card = node && cardOf(ctx.doc, node.id)
  if (!card) return NOTHING
  const { text, link, say } = coworkHandoff(ctx.doc, card.id, ctx.now)
  return { copy: text, open: link, say: ok(say) }
}

function copyPrompt(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  const card = node && cardOf(ctx.doc, node.id)
  if (!card) return NOTHING
  return card.prompt ? { copy: card.prompt, say: ok('prompt copied.') } : refuse('no prompt yet.')
}

/* -------------------------------------------------------- the session clock */

/** Stops the clock and books it; under half a second, or on a task that went, nothing is booked. VOICE `clock-off`, `clock-short`. */
function clockOff(ctx: Ctx, s: Session): Outcome {
  const booked = bookSession(ctx.doc, s, ctx.now)
  if (booked.doc === ctx.doc) return { clock: null, say: ok('clock off') }
  return { doc: booked.doc, clock: null, say: ok(`+${formatDuration(booked.seconds)} → ${name(byId(booked.doc, s.id)!)} · undo`) }
}

/**
 * The session clock, on the row's card (a line's own task). None running:
 * start it (no doc). Running on this card: stop and book it. Running on
 * another: book that one and start this, in one doc. `stop` (`t.text`) stops
 * whichever runs. One clock, so never a batch. VOICE `clock-on`, `clock-none`.
 */
function clock(ctx: Ctx, t: Target): Outcome {
  const running = ctx.clock ?? null
  if (t.text === 'stop') return running ? clockOff(ctx, running) : refuse('no clock running.')
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  const card = cardOf(ctx.doc, node.id) ?? node
  if (running?.id === card.id) return clockOff(ctx, running)
  const booked = running ? bookSession(ctx.doc, running, ctx.now).doc : ctx.doc
  return { ...(booked !== ctx.doc && { doc: booked }), clock: { id: card.id, startedAt: ctx.now }, say: ok(`clock on ${name(card)}`) }
}

/* ------------------------------------------------------- the report paste */

/**
 * An agent's report, read back into a task. Without `t.rows` it opens the
 * report sheet on the row's card, where the plan is shown; with them (what
 * the person left ticked) it applies them as one doc through `mine`, so it is
 * one undo step, and opens the task card again to show the ticks. The report
 * text is only ever read as ticks, new lines and a left-off note: a command
 * in it is a note. With `t.report` the rows came from a report waiting in
 * inbox/, which is then answered; one answered already (another tab, a second
 * press) is refused, so it lands once. VOICE `report-applied`, `report-empty`,
 * `report-gone`.
 */
function report(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return NOTHING
  const card = cardOf(ctx.doc, node.id) ?? node
  if (!t.rows) return { ui: [{ type: 'sheet', sheet: { kind: 'report', id: card.id } }] }
  const waiting = t.report === undefined ? undefined : waitingReport(ctx, t.report)
  if (t.report !== undefined && !waiting) return { ...refuse(REPORT_GONE), ui: [{ type: 'sheet', sheet: null }] }
  const applied = applyPlan(ctx.doc, card.id, t.rows, ctx.now)
  if (applied.doc === ctx.doc) return refuse(applied.summary || 'report: nothing to apply')
  // The left-off note is the agent's words: the next session may replace it (src/model/verbs.ts).
  const doc = mine(applied.doc, card.id, ctx.now)
  return { doc: t.rows.some((r) => r.kind === 'leftOff') ? leftOffByClaude(doc, card.id) : doc, say: ok(applied.summary), ui: [{ type: 'open', id: card.id }], ...(waiting && { answered: waiting }) }
}

/* ------------------------------------------------------------ yank, put */

/** `1 row`, `5 rows`. */
const rowsWord = (n: number): string => `${n} ${n === 1 ? 'row' : 'rows'}`

/** The rows and what is in them held for `p`, their tree text on the clipboard (`export --tree`'s). VOICE `yank`. */
function yankRows(ctx: Ctx, ids: readonly number[]): Outcome {
  const clip = clipOf(ctx.doc, ids)
  if (!clip.count) return NOTHING
  return { copy: clip.text, say: ok(`yanked ${rowsWord(clip.count)}`), ui: [{ type: 'clip', clip }] }
}

function yank(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  return node ? yankRows(ctx, [node.id]) : NOTHING
}

/**
 * Where `put` lands the copies: inside a given parent (`put DEST/`), last;
 * `P` inside the row, last; `p` (and the menu) after the row among its
 * siblings, but on a folder, when they are not all folders, inside it, last;
 * on no row, inside the folder in scope. Null: no row and no folder in scope.
 */
function putPlace(ctx: Ctx, t: Target, folders: boolean): { parent: number | null; before: number | null } | null {
  if (t.parent !== undefined) return { parent: t.parent, before: null }
  const node = nodeOf(ctx, t)
  if (!node) return ctx.ui.cwd != null && byId(ctx.doc, ctx.ui.cwd) ? { parent: ctx.ui.cwd, before: null } : null
  if (t.text === 'P' || (isFolder(node) && !folders)) return { parent: node.id, before: null }
  return { parent: node.parent, before: nextSibling(ctx.doc, node) }
}

/**
 * Lands copies of what was yanked, as one undo step: new rows, yours (no
 * claude mark, not on tonight, no time on them), each top copy stamped as a
 * created row is (touched, its trail line on its card), the cursor on the
 * first. VOICE `put`, `nothing-yanked`, `which-folder`.
 */
function put(ctx: Ctx, t: Target): Outcome {
  const clip = ctx.ui.clip
  if (!clip?.count) return refuse('nothing yanked.')
  const place = putPlace(ctx, t, clip.seeds.every((s) => s.status === 'none'))
  if (!place) return refuse('which folder? cd into one first.')
  const made = addTrees(ctx.doc, clip.seeds, place.parent, place.before)
  const tops = made.ids.filter((id) => byId(made.doc, id)?.parent === place.parent)
  if (!tops.length) return NOTHING
  const edits = tops.map((id): RowEdit => {
    const card = cardIdOf(made.doc, id)
    const text = card === id ? 'created' : `added ${quoted(byId(made.doc, id)!.title)}`
    return { id, touch: card === id ? [id] : [id, card], event: { kind: 'created', text, node: card } }
  })
  return { doc: editRows(made.doc, edits, ctx.now), say: ok(`put ${rowsWord(tops.length)} → ${dest(ctx.doc, place.parent)}`), ui: [{ type: 'cursor', id: tops[0] }] }
}

/* ------------------------------------------------------- inbox and trees */

/** `1 line`, `9 lines`. */
const linesWord = (n: number): string => `${n} ${n === 1 ? 'line' : 'lines'}`

/** The draft an inbox action is about: `t.text`, else the one the keys are on; undefined when it is gone. */
const draftNote = (ctx: Ctx, t: Target) => {
  const id = t.text ?? ctx.ui.draft
  return id == null ? undefined : ctx.doc.notes.find((n) => n.id === id && isDraft(n))
}

const linesNow = (ctx: Ctx) => inboxLines(ctx.doc, ctx.reports?.() ?? [])

/** `i`: the directory opens and the keys go to the first line waiting (or to none). */
function jumpInbox(ctx: Ctx): Outcome {
  return { ui: [{ type: 'face', face: 'tree' }, { type: 'draft', id: linesNow(ctx)[0]?.id ?? null }] }
}

/**
 * Without text it asks for the clipboard (`apply` reads it and comes back with
 * it); with text, a tree becomes a draft in inbox/ (its first DRAFT_MAX lines)
 * and the keys go to it. Only ever names: nothing in the text runs, and no row
 * changes. VOICE `pasted`, `pasted-cut`, `not-a-tree`.
 */
function pasteTree(ctx: Ctx, t: Target): Outcome {
  if (t.text === undefined) return { paste: true }
  const draft = parseTree(t.text)
  if (!draft) return refuse("can't read that as a tree. nothing changed.")
  const made = addDraft(ctx.doc, draft)
  const cut = draft.cut ? ` · ${draft.cut} cut` : ''
  return { doc: made.doc, say: ok(`pasted a tree → inbox/ · ${linesWord(draft.lines.length)}${cut}`), ui: [{ type: 'face', face: 'tree' }, { type: 'draft', id: made.id }] }
}

/**
 * Without a place (`t.parent` undefined) it opens the filing picker on the
 * draft; with one, the draft's lines land under that folder (null: a new
 * folder named after the draft) as one undo step: new rows, yours, each top
 * row stamped as a created row is, and the note goes. VOICE `filed`.
 */
function fileDraftRun(ctx: Ctx, t: Target): Outcome {
  const note = draftNote(ctx, t)
  if (!note) return NOTHING
  if (t.parent === undefined) return { ui: [{ type: 'filing', id: note.id }] }
  const filed = fileDraft(ctx.doc, note.id, t.parent)
  const tops = filed.ids.filter((id) => byId(filed.doc, id)?.parent === t.parent)
  if (!tops.length) return NOTHING
  const edits = tops.map((id): RowEdit => {
    const card = cardIdOf(filed.doc, id)
    const text = card === id ? 'created' : `added ${quoted(byId(filed.doc, id)!.title)}`
    return { id, touch: card === id ? [id] : [id, card], event: { kind: 'created', text, node: card } }
  })
  // Into a new folder: the lines are the rows filed, the folder where they went.
  const rows = filed.ids.length - (t.parent == null ? 1 : 0)
  const into = t.parent == null ? `${name(byId(filed.doc, tops[0])!)}/` : dest(ctx.doc, t.parent)
  return {
    doc: editRows(filed.doc, edits, ctx.now),
    say: ok(`filed ${rowsWord(rows)} → ${into} · undo`),
    ui: [
      { type: 'filing', id: null },
      { type: 'cursor', id: tops[0] },
    ],
  }
}

/** The draft goes, one undo step; when the keys were on it, they go to the next line (else the one before). VOICE `draft-dropped`. */
function discardDraft(ctx: Ctx, t: Target): Outcome {
  const note = draftNote(ctx, t)
  if (!note) return NOTHING
  const keys: UiEvent[] = ctx.ui.draft === note.id ? [{ type: 'draft', id: nextLine(linesNow(ctx), note.id) }] : []
  return { doc: removeNote(ctx.doc, note.id), say: ok('draft dropped. undo'), ...(keys.length && { ui: keys }) }
}

/** The plain note an inbox action is about: `t.text`, else the one the keys are on; undefined when it is gone. */
const plainNote = (ctx: Ctx, t: Target) => {
  const id = t.text ?? ctx.ui.draft
  return id == null ? undefined : plainNotes(ctx.doc).find((n) => n.id === id)
}

/** The lines of inbox/ kept behind `+ 12 more`. */
const hiddenLines = (ctx: Ctx) => {
  const lines = linesNow(ctx)
  return lines.slice(shownLines(lines, ctx.ui.notes).length)
}

/** The note in full on the sheet, and the keys on its line (shown, if it was not). */
function openNote(ctx: Ctx, t: Target): Outcome {
  const note = plainNote(ctx, t)
  if (!note) return NOTHING
  const hidden = hiddenLines(ctx).some((l) => l.id === note.id)
  return { ui: [...(hidden ? [{ type: 'notes' } as const] : []), { type: 'draft', id: note.id }, { type: 'sheet', sheet: { kind: 'note', note: note.id } }] }
}

/**
 * Without a place it opens the filing picker on the note; with one, the note
 * is a row there, one undo step: a task in a folder, a subtask in a task. Its
 * first line is the name, the rest the description. VOICE `filed`, `trail-note`.
 */
function fileLine(ctx: Ctx, t: Target): Outcome {
  const note = plainNote(ctx, t)
  if (!note) return NOTHING
  if (t.parent == null) return { ui: [{ type: 'sheet', sheet: null }, { type: 'filing', id: note.id }] }
  const filed = fileNote(ctx.doc, note.id, t.parent)
  if (filed.id === null) return NOTHING
  const id = filed.id
  const card = cardIdOf(filed.doc, id)
  const from = note.date ? `from a note of ${note.date}` : 'from a note'
  const edit: RowEdit = { id, touch: card === id ? [id] : [id, card], event: { kind: 'created', text: card === id ? `created ${from}` : `added ${quoted(byId(filed.doc, id)!.title)} ${from}`, node: card } }
  return {
    doc: editRows(filed.doc, [edit], ctx.now),
    say: ok(`filed ${rowsWord(1)} → ${dest(ctx.doc, t.parent)} · undo`),
    ui: [
      { type: 'filing', id: null },
      { type: 'sheet', sheet: null },
      { type: 'cursor', id },
    ],
  }
}

/** The note goes, one undo step; the keys, if they were on it, go to the next line. VOICE `note-delete`. */
function dropNote(ctx: Ctx, t: Target): Outcome {
  const note = plainNote(ctx, t)
  if (!note) return NOTHING
  const keys: UiEvent[] = ctx.ui.draft === note.id ? [{ type: 'draft', id: nextLine(linesNow(ctx), note.id) }] : []
  return { doc: removeNote(ctx.doc, note.id), say: ok('rm note · gone. undo'), ui: [{ type: 'sheet', sheet: null }, ...keys] }
}

/** The notes behind `+ 12 more` show, and the keys go to the first of them (with none hidden, to the first line). */
function moreNotes(ctx: Ctx): Outcome {
  const first = hiddenLines(ctx)[0] ?? linesNow(ctx)[0]
  return { ui: [{ type: 'face', face: 'tree' }, { type: 'notes' }, { type: 'draft', id: first?.id ?? null }] }
}

/** VOICE `report-gone`. */
export const REPORT_GONE = 'that report is no longer waiting.'

/** The report waiting under this key, else the one the keys are on; undefined once it is answered. */
const waitingReport = (ctx: Ctx, key: string | null | undefined): Report | undefined => ctx.reports?.().find((r) => r.key === (key ?? ctx.ui.draft))

/** A waiting report on the report sheet, its words already in: on its task, or (no task) the words alone. */
function openReport(ctx: Ctx, t: Target): Outcome {
  const r = waitingReport(ctx, t.text)
  if (!r) return refuse(REPORT_GONE)
  return {
    ui: [
      { type: 'draft', id: r.key },
      { type: 'sheet', sheet: { kind: 'report', id: taskOf(ctx.doc, r)?.id ?? null, report: r.key } },
    ],
  }
}

/** The report goes and no row changes, so it is no undo step: `put it back` is its way back. VOICE `report-dismissed`. */
function dismissReport(ctx: Ctx, t: Target): Outcome {
  const r = waitingReport(ctx, t.text)
  if (!r) return refuse(REPORT_GONE)
  const keys: UiEvent[] = ctx.ui.draft === r.key ? [{ type: 'draft', id: nextLine(linesNow(ctx), r.key) }] : []
  return { answered: r, say: ok('report dismissed. put it back'), ui: [{ type: 'sheet', sheet: null }, ...keys] }
}

/** The row as tree text on the clipboard (what paste reads): `t.id`, else the cursor, else the folder in scope, else the whole board. VOICE `copied-tree`. */
function exportTree(ctx: Ctx, t: Target): Outcome {
  const id = t.id !== undefined ? t.id : (ctx.ui.cursor ?? ctx.ui.cwd)
  const text = treeText(ctx.doc, id)
  if (!text) return NOTHING
  return { copy: text, say: ok(`copied the tree · ${linesWord(text.split('\n').length)}`) }
}

/* ------------------------------------------------------------------ marks */

/**
 * The rows the mark keys walk: the tree's shown order, or on the board the
 * lanes' in lane order. `inLane`: J and K walk as j and k do, in the cursor's
 * lane, or in the task card its lines.
 */
function markOrder(ctx: Ctx, inLane: boolean): number[] {
  if (inLane && ctx.ui.zone === 'drawer' && ctx.ui.open != null) return subtreeIds(ctx.doc, ctx.ui.open)
  if (onTree(ctx.ui)) return treeOrder(ctx)
  const lanes = boardLanes(ctx)
  const spot = inLane ? boardSpot(ctx) : null
  return spot ? lanes[spot.lane] : lanes.flat()
}

const MARK_DOWN = new Set(['J', 'Shift+↓', 'Shift+ArrowDown'])
const MARK_UP = new Set(['K', 'Shift+↑', 'Shift+ArrowUp'])

/**
 * Marks rows; ui only, never the doc. `Space` (or no key) toggles `t.id`, the
 * cursor by default; `J` / `Shift+↓` mark the cursor row and the one below and
 * move there, `K` / `Shift+↑` upward; `range` adds every shown row from the
 * cursor to `t.id`; `Ctrl+A` marks every row shown on the side with the keys,
 * or clears them when all are.
 */
function mark(ctx: Ctx, t: Target): Outcome {
  const key = t.text === undefined || t.text === ' ' ? 'Space' : t.text
  const marks = ctx.ui.marks
  const has = new Set(marks)
  const add = (ids: readonly number[]): UiEvent => ({ type: 'marks', ids: [...marks, ...ids.filter((id, i) => !has.has(id) && ids.indexOf(id) === i)] })
  if (key === 'Ctrl+A') {
    const shown = markOrder(ctx, false)
    if (!shown.length) return NOTHING
    return { ui: [shown.every((id) => has.has(id)) ? { type: 'marks', ids: [] } : add(shown)] }
  }
  const down = MARK_DOWN.has(key)
  if (down || MARK_UP.has(key)) {
    const order = markOrder(ctx, true)
    if (!order.length) return NOTHING
    const at = ctx.ui.cursor == null ? -1 : order.indexOf(ctx.ui.cursor)
    if (at < 0) return { ui: [add([order[0]]), { type: 'cursor', id: order[0] }] }
    const to = order[Math.min(Math.max(at + (down ? 1 : -1), 0), order.length - 1)]
    return { ui: [add([order[at], to]), ...(cursorTo(ctx, to).ui ?? [])] }
  }
  const id = rowOf(ctx, t)
  if (id == null || !byId(ctx.doc, id)) return NOTHING
  // A click that marks (Ctrl/Cmd+click, Shift+click) brings the cursor to the row clicked, so the next key is aimed at it.
  const there = (row: number): UiEvent[] => (row === ctx.ui.cursor ? [] : (cursorTo(ctx, row).ui ?? []))
  if (key === 'range') {
    const order = markOrder(ctx, false)
    const a = ctx.ui.cursor == null ? -1 : order.indexOf(ctx.ui.cursor)
    const b = order.indexOf(id)
    return { ui: [add(a < 0 || b < 0 ? [id] : order.slice(Math.min(a, b), Math.max(a, b) + 1)), ...there(id)] }
  }
  return { ui: [has.has(id) ? { type: 'marks', ids: marks.filter((m) => m !== id) } : add([id]), ...there(id)] }
}

/* ------------------------------------------------------------------ batch */

/** What an action on a marked row does to every marked row (ACTIONS `batch`). */
export const BATCH: ReadonlySet<string> = new Set([
  'set-pending',
  'set-rnd',
  'set-active',
  'set-done',
  'tick',
  'set-dusted',
  'shove',
  'delete',
  'rm-r-folder',
  'move',
  'set-urgent',
  'tonight',
  'set-due',
  'set-start',
  'yank',
])

/** These take the top rows: a row inside a marked folder rides with it, acted on once. */
const TAKES_TOP = new Set(['delete', 'rm-r-folder', 'move', 'yank'])

/**
 * Does this run act on every marked row? Only when the row it is aimed at is
 * marked: the cursor's row for a key (no row named: `t.id` absent), else the
 * row named (the menu, a drag, a picker or field opened on one, a command).
 * Marks made earlier and left behind never ride along with a key pressed on
 * another row (Jake, 11 Dec).
 */
export function batches(id: string, ctx: Ctx, t: Target = {}): boolean {
  if (!BATCH.has(id) || !ctx.ui.marks.length) return false
  const aim = t.id === undefined ? ctx.ui.cursor : t.id
  return aim != null && ctx.ui.marks.includes(aim)
}

/** The lane keys and their lanes; `shove` reads its way from `t.text`. */
const LANE_OF: Record<string, Lane> = { 'set-pending': 'pending', 'set-rnd': 'rnd', 'set-active': 'active', 'set-done': 'done', tick: 'done', 'set-dusted': 'dusted' }

/** What a batch's rows came to: the edits, the rows and targets they were made for, the first refusal, and whether a field just closed. */
type Fold = { edits: RowEdit[]; made: Array<{ row: number; t: Target }>; refused?: Say; closed?: true }

/** The lane keys: each row's lane edit as the rows before it left things; a drop's `before` places only its siblings. */
function laneFold(def: ActionDef, ctx: Ctx, t: Target, rows: readonly number[]): Fold {
  const v = viewOf(ctx.doc)
  const fold: Fold = { edits: [], made: [] }
  for (const row of rows) {
    const node = v.read(row)
    // A batch never flips a done row back.
    if (!isRow(node) || ((def.id === 'set-done' || def.id === 'tick') && node.status === 'done')) continue
    const lane = def.id === 'shove' ? shoveLane(node, t.text) : LANE_OF[def.id]
    if (!lane) continue
    const here = t.before != null && v.read(t.before)?.parent !== node.parent ? { ...t, before: undefined } : t
    const edit = laneEdit(v, node, lane, here.before)
    if (!edit) continue
    v.put(edit)
    fold.edits.push(edit)
    fold.made.push({ row, t: here })
  }
  return fold
}

/** Urgent, tonight, due and start: one way for the lot (on, unless every row already is), tonight held to three. */
function fieldFold(def: ActionDef, ctx: Ctx, t: Target, rows: readonly number[]): Fold {
  const v = viewOf(ctx.doc)
  const fold: Fold = { edits: [], made: [] }
  const add = (row: number, edit: RowEdit) => {
    v.put(edit)
    fold.edits.push(edit)
    fold.made.push({ row, t })
  }
  if (def.id === 'set-urgent') {
    const on = !rows.every((r) => v.read(r)?.urgent === true)
    for (const row of rows) {
      const node = v.read(row)
      if (isRow(node) && (node.urgent === true) !== on) add(row, urgentEdit(node))
    }
  } else if (def.id === 'tonight') {
    const on = !rows.every((r) => cardAbove(v, r)?.tonight === true)
    let held = tonightOf(ctx.doc).length
    for (const row of rows) {
      const node = v.read(row)
      const card = node && cardAbove(v, row)
      if (!node || !card || (card.tonight === true) === on) continue
      const edit = tonightEdit(v, node, held)
      if (edit === 'full') fold.refused ??= { text: 'tonight holds three. drop one first.', code: 1 }
      else if (edit) {
        add(row, edit)
        held += edit.patch!.tonight ? 1 : -1
      }
    }
  } else {
    const field = def.id === 'set-due' ? 'due' : 'start'
    const typed = (t.text ?? '').trim().toLowerCase()
    const date = typed === '' || typed === '-' ? '' : parseDate(typed, new Date(ctx.now))
    if (date === null) {
      if (rows.length) fold.refused = { text: NOT_A_DATE, code: 1 }
      return fold
    }
    for (const row of rows) {
      const node = v.read(row)
      if (!isRow(node)) continue
      const edit = dateEdit(v, node, field, date, ctx.now)
      if (edit) add(row, edit)
      else fold.closed = true
    }
  }
  return fold
}

/** Move: every top row into the one place, read from the doc as it was (moving one never changes where another can go). */
function moveFold(ctx: Ctx, t: Target, rows: readonly number[]): Fold {
  const fold: Fold = { edits: [], made: [] }
  for (const row of rows) {
    const node = byId(ctx.doc, row)
    const out = node && moveEdit(ctx.doc, node, t.parent ?? null, t.before)
    if (!out) continue
    if ('refuse' in out) fold.refused ??= { text: out.refuse, code: 1 }
    else {
      fold.edits.push(out.edit)
      fold.made.push({ row, t })
    }
  }
  return fold
}

/**
 * How a batch ends. One row changed: that row's own run, its own words. More:
 * one doc, `<label> · N rows`, the field or picker closed. None: the first
 * refusal, else `nothing changed.`. The marks go once anything changed.
 */
function settled(def: ActionDef, ctx: Ctx, fold: Fold, close: UiEvent[]): Outcome {
  const clear: UiEvent = { type: 'marks', ids: [] }
  if (fold.edits.length === 1) {
    const out = def.run(ctx, { ...fold.made[0].t, id: fold.made[0].row })
    return { ...out, ui: [...(out.ui ?? []), clear] }
  }
  if (!fold.edits.length) return { ...(fold.closed && { ui: close }), say: fold.refused ?? ok(NO_CHANGE) }
  return { doc: editRows(ctx.doc, fold.edits, ctx.now), say: ok(`${def.label} · ${fold.edits.length} rows`), ui: [...close, clear] }
}

/** Every top row gone, on one copy: `rm N rows · gone. undo` (one row: its own words); the clock's task among them books first. VOICE `delete-batch`. */
function removeMarked(ctx: Ctx, rows: readonly number[]): Outcome {
  const here = rows.map((id) => byId(ctx.doc, id)).filter((n): n is Node => n !== undefined)
  if (!here.length) return { say: ok(NO_CHANGE) }
  const gone = new Set(here.flatMap((n) => subtreeIds(ctx.doc, n.id)))
  const stop = clockGone(ctx, gone)
  const doc = removeRows(stop?.base ?? ctx.doc, rows, ctx.now, deletedLine)
  const said = here.length === 1 ? rmSaid(ctx.doc, here[0], stop != null) : ok(`rm ${here.length} rows · ${goneSaid(stop != null)}`)
  return { doc, ...stop?.out, say: said, ui: [...cursorAfterRemove(ctx, gone, doc), { type: 'marks', ids: [] }] }
}

/** Does a batch take this row? A lane key takes any row (with a place it may still move; its edit says when nothing changes); the rest, what their own `when` takes. */
function takes(def: ActionDef, ctx: Ctx, row: number): boolean {
  if (def.id === 'rm-r-folder') return true
  if (def.id in LANE_OF) return isRow(byId(ctx.doc, row))
  return !def.when || def.when(ctx, row)
}

/**
 * Runs one BATCH action on every marked row it applies to that still exists,
 * in doc order (delete, rm-r-folder and move on the top rows only), made on
 * one copy of the board: one undo step, however many rows. A two-step action
 * without its answer (move with no parent, due or start with no text) runs
 * once, on a marked row, to open the picker or field; its answer comes back
 * aimed at that marked row. A delete that takes a non-empty folder asks the
 * one confirm, once, with the true count (the rows that go besides the
 * marked top rows, as the unmarked confirm counts);
 * `rm-r-folder` with `y` then removes every top row. Says the row's own words
 * when one changed, `<label> · N rows` when more did, the first refusal when
 * none did and one was refused, else `nothing changed.`.
 */
export function performBatch(id: string, ctx: Ctx, t: Target = {}): Outcome {
  const def = ACTIONS.find((a) => a.id === id)
  if (!def) throw new Error(`no action ${id}`)
  const marked = new Set(ctx.ui.marks)
  const all = ctx.doc.nodes.filter((n) => marked.has(n.id)).map((n) => n.id)
  if ((id === 'move' && t.parent === undefined) || ((id === 'set-due' || id === 'set-start') && t.text === undefined)) {
    // On the row it is aimed at when that is marked, else the first marked row it applies to.
    const fits = (row: number | null) => row != null && marked.has(row) && byId(ctx.doc, row) !== undefined && (!def.when || def.when(ctx, row))
    const at = rowOf(ctx, t)
    const on = fits(at) ? at : all.find(fits)
    return on == null ? NOTHING : def.run(ctx, { ...t, id: on })
  }
  const rows = (TAKES_TOP.has(id) ? topRows(ctx.doc, all) : all).filter((row) => takes(def, ctx, row))
  if (id === 'delete') {
    const full = rows.find((r) => isFolder(byId(ctx.doc, r)) && childrenOf(ctx.doc, r).length > 0)
    // With rows marked the confirm counts every row that goes, the marked ones too (VOICE `rm-rows`: `this deletes 8 rows. sure?`).
    if (full !== undefined) {
      const going = rows.reduce((sum, r) => sum + subtreeIds(ctx.doc, r).length, 0)
      // One marked folder reads exactly as the same delete unmarked (`this takes N things with it`).
      return { ui: [{ type: 'confirm', confirm: rows.length === 1 ? { id: full, count: going - 1 } : { id: full, count: going, rows: true } }] }
    }
    return removeMarked(ctx, rows)
  }
  if (id === 'rm-r-folder') {
    const clear: UiEvent = { type: 'confirm', confirm: null }
    if (t.text !== 'y') return { ui: [clear] }
    const out = removeMarked(ctx, rows)
    return { ...out, ui: [clear, ...(out.ui ?? [])] }
  }
  if (id in LANE_OF || id === 'shove') return settled(def, ctx, laneFold(def, ctx, t, rows), [])
  if (id === 'set-urgent' || id === 'tonight') return settled(def, ctx, fieldFold(def, ctx, t, rows), [])
  if (id === 'set-due' || id === 'set-start') return settled(def, ctx, fieldFold(def, ctx, t, rows), [{ type: 'edit', edit: null }])
  if (id === 'move') return settled(def, ctx, moveFold(ctx, t, rows), [{ type: 'picker', id: null }])
  if (id === 'yank') {
    // The board does not change; the marks go, as after any batch.
    const out = yankRows(ctx, rows)
    return out.ui ? { ...out, ui: [...out.ui, { type: 'marks', ids: [] }] } : { say: ok(NO_CHANGE) }
  }
  // A BATCH action is given its own one-copy path here, never a run per row (that copies the board once a row).
  throw new Error(`no batch for ${id}`)
}

/* --------------------------------------------------------------- the whens */

type When = NonNullable<ActionDef['when']>
const row = (ctx: Ctx, id: number | null) => byId(ctx.doc, id)
const always: When = () => true
const anyRow: When = (ctx, id) => row(ctx, id) !== undefined
const notFolder: When = (ctx, id) => isRow(row(ctx, id))
const aCard: When = (ctx, id) => {
  const n = row(ctx, id)
  return n !== undefined && isCard(ctx.doc, n)
}
const aLine: When = (ctx, id) => {
  const n = row(ctx, id)
  return isRow(n) && !isCard(ctx.doc, n)
}
const kind = (ctx: Ctx, id: number | null) => (row(ctx, id) ? kindOf(ctx.doc, id!) : null)
/** No row under the keys, and no draft in inbox/ either. */
const onNothing: When = (ctx, id) => id == null && ctx.ui.draft == null
/** A key pressed while the task card has the keys. */
const inCard = (ctx: Ctx, key: string | undefined) => key !== undefined && ctx.ui.zone === 'drawer'
const treeRow: When = (ctx, id) => onTree(ctx.ui) && anyRow(ctx, id)
/** The keys are on a draft that is still there. */
const onDraft: When = (ctx) => draftNote(ctx, {}) !== undefined
/** The keys are on a note that is still there. */
const onNote: When = (ctx) => plainNote(ctx, {}) !== undefined
/** The keys are on a report that is still waiting. */
const onReport: When = (ctx) => ctx.ui.draft != null && waitingReport(ctx, ctx.ui.draft) !== undefined
const toLane =
  (lane: Lane): When =>
  (ctx, id) => {
    const n = row(ctx, id)
    return isRow(n) && !(isCard(ctx.doc, n) && n.status === lane)
  }

/* ------------------------------------------------------------ the registry */

/** In docs/ACTIONS.md table order. */
export const ACTIONS: readonly ActionDef[] = [
  { id: 'cursor-move', keys: ['j', 'k', '↓', '↑', 'g', 'G', 'Home', 'End'], focus: 'field', label: 'move the cursor', when: always, run: cursorMove },
  { id: 'cursor-lane', keys: ['h', 'l'], focus: 'board', label: 'cursor to the next lane', when: always, run: cursorLane },
  {
    id: 'fold',
    keys: ['h', '←'],
    focus: 'tree',
    label: 'fold',
    when: (ctx, id, key) => treeRow(ctx, id) && (key !== undefined || (shownKids(ctx, id!).length > 0 && !ctx.ui.folded.includes(id!))),
    run: fold,
  },
  {
    id: 'unfold',
    keys: ['l', '→'],
    focus: 'tree',
    label: 'unfold',
    when: (ctx, id, key) => treeRow(ctx, id) && (key !== undefined || ctx.ui.folded.includes(id!)),
    run: unfold,
  },
  { id: 'jump-inbox', keys: ['i'], focus: 'field', label: 'go to inbox', when: always, run: jumpInbox },
  { id: 'new-folder', keys: ['N'], focus: 'field', label: 'new folder', when: always, run: newFolder },
  {
    id: 'new-task',
    keys: ['+', 'o'],
    focus: 'field',
    label: 'new task',
    when: (ctx, id, key) => (key === '+' ? kind(ctx, id) === 'project' || onNothing(ctx, id) : key === 'o' ? kind(ctx, id) === 'task' || onNothing(ctx, id) : kind(ctx, id) === 'project' || kind(ctx, id) === 'task'),
    run: fileTask,
  },
  {
    id: 'new-subtask',
    keys: ['+', 'o'],
    focus: 'field',
    label: 'new subtask',
    when: (ctx, id, key) => (key === '+' ? kind(ctx, id) === 'task' : key === 'o' ? kind(ctx, id) === 'subtask' : notFolder(ctx, id)),
    run: (ctx, t) => newRow(ctx, t, subtaskPlace(ctx, t)),
  },
  { id: 'capture', keys: ['o', '+'], focus: 'field', label: 'one-line capture', when: () => false, run: capture },
  { id: 'rename', keys: ['r', 'F2'], focus: 'field', label: 'rename', when: anyRow, run: rename },
  { id: 'drawer-open', keys: ['Enter'], focus: 'field', label: 'open', when: (ctx, id) => notFolder(ctx, id) && cardOf(ctx.doc, id!) !== undefined, run: drawerOpen },
  { id: 'drawer-close', keys: ['Esc'], focus: 'drawer', label: 'close', when: (ctx) => ctx.ui.open != null, run: () => ({ ui: [{ type: 'open', id: null }] }) },
  { id: 'focus-project', keys: ['Enter'], focus: 'field', label: 'focus the board on a folder', when: (ctx, id) => isFolder(row(ctx, id)), run: focusProject },
  // In the task card a bare key never deletes: the card's own subtask and link lines take `x` themselves (Drawer).
  { id: 'delete', keys: ['x', 'Delete', 'Backspace'], focus: 'field', label: 'delete', when: (ctx, id, key) => anyRow(ctx, id) && !inCard(ctx, key), run: del },
  {
    id: 'rm-r-folder',
    keys: ['x', 'Delete', 'Backspace'],
    focus: 'field',
    label: 'delete a folder with things in it',
    when: (ctx, _id, key) => ctx.ui.confirm != null && !inCard(ctx, key),
    run: rmRFolder,
  },
  { id: 'move', keys: ['m'], focus: 'field', label: 'move', when: anyRow, run: move },
  { id: 'reorder', keys: ['Alt+↑', 'Alt+↓'], focus: 'field', label: 'move above or below', when: anyRow, run: reorder },
  { id: 'indent', keys: ['Tab'], focus: 'tree', label: 'indent', when: treeRow, run: indent },
  { id: 'outdent', keys: ['Shift+Tab'], focus: 'tree', label: 'outdent', when: (ctx, id) => treeRow(ctx, id) && notFolder(ctx, id), run: outdent },
  { id: 'dock', keys: ['m'], focus: 'field', label: 'dock back', when: (ctx, id) => row(ctx, id)?.loose === true, run: dock },
  { id: 'set-pending', keys: ['1'], focus: 'field', label: 'pending', when: toLane('pending'), run: setLane('pending') },
  { id: 'set-rnd', keys: ['2'], focus: 'field', label: 'r&d', when: toLane('rnd'), run: setLane('rnd') },
  { id: 'set-active', keys: ['3'], focus: 'field', label: 'active', when: toLane('active'), run: setLane('active') },
  { id: 'set-done', keys: ['d'], focus: 'field', label: 'done', when: aCard, run: setLane('done') },
  { id: 'set-dusted', keys: ['D'], focus: 'field', label: 'dust', when: toLane('dusted'), run: setLane('dusted') },
  {
    id: 'shove',
    keys: ['Shift+H', 'Shift+L'],
    focus: 'field',
    label: 'one lane along',
    when: (ctx, id) => aCard(ctx, id) && TRAVEL.includes(row(ctx, id)!.status as Lane),
    run: shove,
  },
  { id: 'tick', keys: ['d'], focus: 'field', label: 'tick', when: aLine, run: setLane('done') },
  { id: 'mark', keys: ['Space', 'Shift+↓', 'Shift+↑', 'J', 'K', 'Ctrl+A'], focus: 'field', label: 'mark', when: (ctx, id, key) => key !== undefined || anyRow(ctx, id), run: mark },
  // No key and no menu row of its own: any BATCH key while rows are marked, or the menu or a drag on a marked row.
  { id: 'batch', keys: [], focus: 'field', label: 'act on marked rows', when: () => false, run: (ctx, t) => performBatch(t.text!, ctx) },
  // Ctrl+C has field focus only: in a text field (and the prompt line) it is the field's own copy.
  { id: 'yank', keys: ['y', 'Ctrl+C'], focus: 'field', label: 'copy', when: anyRow, run: yank },
  { id: 'put', keys: ['p', 'P'], focus: 'field', label: 'paste here', when: (ctx) => ctx.ui.clip != null, run: put },
  { id: 'pivot', keys: ['v'], focus: 'field', label: 'tree / board', when: always, run: (ctx) => ({ ui: [{ type: 'face', face: ctx.ui.face === 'board' ? 'tree' : 'board' }] }) },
  { id: 'find', keys: ['/'], focus: 'any', label: 'find', when: always, run: () => ({ ui: [{ type: 'zone', zone: 'prompt' }] }) },
  { id: 'palette', keys: ['Ctrl+K'], focus: 'all', label: 'the palette', when: always, run: () => ({ ui: [{ type: 'zone', zone: 'prompt' }] }) },
  { id: 'prompt', keys: [':'], focus: 'any', label: 'the prompt', when: always, run: () => ({ ui: [{ type: 'zone', zone: 'prompt' }] }) },
  {
    id: 'context-menu',
    keys: ['Shift+F10', 'ContextMenu'],
    focus: 'field',
    label: 'the right-click menu',
    when: always,
    run: (ctx, t) => ({ ui: [{ type: 'menu', menu: { id: rowOf(ctx, t), x: -1, y: -1 } }] }),
  },
  { id: 'undo', keys: ['Ctrl+Z', 'u'], focus: 'any', label: 'undo', when: always, run: () => ({ history: 'undo' }) },
  { id: 'redo', keys: ['Ctrl+Shift+Z', 'Ctrl+Y'], focus: 'any', label: 'redo', when: always, run: () => ({ history: 'redo' }) },
  { id: 'set-due', keys: ['!'], focus: 'field', label: 'due', when: notFolder, run: setDate('due') },
  { id: 'set-start', keys: ['z'], focus: 'field', label: 'start', when: notFolder, run: setDate('start') },
  { id: 'set-urgent', keys: ['^'], focus: 'field', label: 'urgent', when: notFolder, run: urgent },
  { id: 'set-next', keys: ['>'], focus: 'field', label: 'next', when: notFolder, run: setText('next') },
  { id: 'left-off', keys: ['<'], focus: 'field', label: 'left off', when: notFolder, run: setText('leftOff') },
  { id: 'link', keys: ['@'], focus: 'field', label: 'add a link', when: notFolder, run: link },
  { id: 'note', keys: ['n'], focus: 'field', label: 'add a note', when: notFolder, run: note },
  // `x` reaches it only from a focused link line in the task card (Drawer), never from the row keys.
  { id: 'link-remove', keys: ['x'], focus: 'drawer', label: 'remove a link', when: () => false, run: linkRemove },
  { id: 'set-body', keys: [';'], focus: 'field', label: 'description', when: aCard, run: setText('body') },
  { id: 'set-prompt', keys: ["'"], focus: 'field', label: 'prompt', when: aCard, run: setText('prompt') },
  { id: 'brief', keys: ['B'], focus: 'field', label: 'copy as brief', when: notFolder, run: brief },
  { id: 'cowork', keys: ['C'], focus: 'field', label: 'open in cowork', when: aCard, run: cowork },
  { id: 'copy-prompt', keys: ['Y'], focus: 'field', label: 'copy the prompt', when: aCard, run: copyPrompt },
  { id: 'clock', keys: ['s'], focus: 'field', label: 'clock', when: notFolder, run: clock },
  { id: 'report', keys: ['R'], focus: 'field', label: 'paste report', when: notFolder, run: report },
  { id: 'tonight', keys: ['t'], focus: 'field', label: 'tonight', when: notFolder, run: tonight },
  // The keydown path leaves Ctrl+V to the browser: the paste event that follows carries the text (Home.tsx).
  { id: 'paste-tree', keys: ['Ctrl+V'], focus: 'any', label: 'paste a tree', when: always, run: pasteTree },
  { id: 'file-draft', keys: ['m'], focus: 'inbox', label: 'file', when: onDraft, run: fileDraftRun },
  { id: 'discard-draft', keys: ['x'], focus: 'inbox', label: 'discard', when: onDraft, run: discardDraft },
  { id: 'open-note', keys: ['Enter'], focus: 'inbox', label: 'open', when: onNote, run: openNote },
  { id: 'file-line', keys: ['m'], focus: 'inbox', label: 'file', when: onNote, run: fileLine },
  { id: 'remove-note', keys: ['x'], focus: 'inbox', label: 'remove', when: onNote, run: dropNote },
  { id: 'more-notes', keys: ['+'], focus: 'inbox', label: 'show every note', when: (ctx) => hiddenLines(ctx).length > 0, run: moreNotes },
  { id: 'take', keys: ['y'], focus: 'inbox', label: 'yes', when: onWaiting, run: answer(true) },
  { id: 'drop', keys: ['n'], focus: 'inbox', label: 'no', when: onWaiting, run: answer(false) },
  { id: 'open-report', keys: ['Enter'], focus: 'inbox', label: 'open', when: onReport, run: openReport },
  { id: 'dismiss-report', keys: ['x'], focus: 'inbox', label: 'dismiss', when: onReport, run: dismissReport },
  {
    id: 'export-tree',
    keys: ['E'],
    focus: 'any',
    label: 'copy as tree',
    when: (ctx, id, key) => key !== undefined || kind(ctx, id) === 'project' || kind(ctx, id) === 'task',
    run: exportTree,
  },
  { id: 'export-file', keys: ['Ctrl+S'], focus: 'all', label: 'export', when: always, run: exportFile },
  { id: 'import-file', keys: ['Ctrl+O'], focus: 'all', label: 'import', when: always, run: importFile },
  { id: 'snapshots', keys: ['S'], focus: 'any', label: 'snapshots', when: always, run: snapshots },
  { id: 'ls-a', keys: ['a'], focus: 'field', label: 'show .dusted/', when: always, run: (ctx) => ({ ui: [{ type: 'dusted', show: !ctx.ui.dusted }] }) },
  { id: 'help', keys: ['?'], focus: 'any', label: 'man', when: always, run: () => ({ ui: [{ type: 'menu', menu: { id: null, x: -1, y: -1, all: true } }] }) },
  { id: 'settings', keys: [','], focus: 'any', label: 'settings', when: always, run: () => ({ ui: [{ type: 'sheet', sheet: { kind: 'settings' } }] }) },
  { id: 'since', keys: ['O'], focus: 'any', label: 'while you were out', when: always, run: () => ({ ui: [{ type: 'sheet', sheet: { kind: 'since' } }] }) },
  // `u` and `U` reach these only from a line of that sheet (SinceSheet), where `u` is not undo.
  { id: 'take-back', keys: ['u'], focus: 'sheet', label: 'take back', when: () => false, run: takeOneBack },
  { id: 'take-back-all', keys: ['U'], focus: 'sheet', label: 'take back all', when: () => false, run: takeLotBack },
  { id: 'online', keys: ['A'], focus: 'any', label: 'online', when: always, run: () => ({ ui: [{ type: 'sheet', sheet: { kind: 'online' } }] }) },
  { id: 'claude', keys: ['V'], focus: 'any', label: 'set up claude', when: always, run: () => ({ ui: [{ type: 'sheet', sheet: { kind: 'claude' } }] }) },
  { id: 'wire', keys: ['w'], focus: 'any', label: 'wire', when: always, run: wire },
  { id: 'timesheet', keys: ['T'], focus: 'any', label: 'time', when: always, run: timesheet },
  { id: 'review', keys: ['W'], focus: 'any', label: 'review', when: always, run: () => ({ ui: [{ type: 'sheet', sheet: { kind: 'review' } }] }) },
  { id: 'restore-mine', keys: ['M'], focus: 'notice', label: 'restore mine', when: offersMine, run: restoreMine },
]

/** Table ids up to P3 the home has not built: none. */
export const LATER: readonly string[] = []

/** Not row actions: they move the cursor, open an input, or answer something already asked. */
const NOT_IN_MENU = new Set(['cursor-move', 'cursor-lane', 'capture', 'drawer-close', 'rm-r-folder', 'reorder', 'pivot', 'find', 'palette', 'prompt', 'context-menu', 'undo', 'redo', 'ls-a', 'settings', 'export-file', 'import-file', 'snapshots', 'since', 'online', 'claude', 'wire', 'restore-mine', 'timesheet', 'review', 'jump-inbox', 'file-draft', 'discard-draft', 'take', 'drop', 'open-report', 'dismiss-report', 'open-note', 'file-line', 'remove-note', 'more-notes'])

/** Runs one action. The target row defaults to the cursor. */
export function perform(id: string, ctx: Ctx, t: Target = {}): Outcome {
  const def = ACTIONS.find((a) => a.id === id)
  if (!def) throw new Error(`no action ${id}`)
  return def.run(ctx, t)
}

/** Does a key with this focus work now? (Home's paste listener asks it for `any`, as Ctrl+V's.) */
export function fits(focus: ActionDef['focus'], ui: Ui): boolean {
  if (focus === 'all') return true
  // A text field, the prompt line, a menu, the sheet, a picker (moving a row or filing a draft) or the confirm takes every other key.
  if (ui.edit != null || ui.zone === 'prompt' || ui.menu != null || ui.sheet != null || ui.picker != null || ui.filing != null || ui.confirm != null) return false
  if (focus === 'any') return true
  if (focus === 'notice') return ui.offer != null
  if (focus === 'inbox') return ui.draft != null
  if (focus === 'field') return ui.zone === 'tree' || ui.zone === 'board' || ui.zone === 'drawer'
  return ui.zone === focus
}

/**
 * Undo and redo pass an open sheet (and nothing else that holds the keys):
 * a change made from the sheet, a `dust` in the review, is one Ctrl+Z away
 * with the sheet still open. A text field keeps its own (Home's listener).
 */
const OVER_SHEET = new Set(['undo', 'redo'])
const fitsNow = (def: ActionDef, ui: Ui): boolean => fits(def.focus, ui) || (ui.sheet != null && OVER_SHEET.has(def.id) && fits(def.focus, { ...ui, sheet: null }))

/** A BATCH def whose `when` holds for any marked row: it acts on them all. Not while the keys are on a line in inbox/: they are its. */
const forMarks = (def: ActionDef, ctx: Ctx, key?: string): boolean => BATCH.has(def.id) && ctx.ui.draft == null && ctx.ui.marks.some((id) => def.when!(ctx, id, key))

/**
 * The first def whose key matches, whose focus fits ui.zone (undo and redo:
 * with a sheet open too) and whose `when` holds for the cursor row, or (a
 * BATCH def, while rows are marked) for any marked row.
 */
export function actionForKey(e: KeyLike, ctx: Ctx): ActionDef | undefined {
  for (const def of ACTIONS) {
    const key = def.keys.find((k) => matches(k, e))
    if (key === undefined || !fitsNow(def, ctx.ui)) continue
    if (def.when && !def.when(ctx, ctx.ui.cursor, key) && !forMarks(def, ctx, key)) continue
    return def
  }
  return undefined
}

/** Every action that applies to that row, in table order; on a marked row, a BATCH action that applies to any marked row. */
export function menuFor(ctx: Ctx, id: number | null): ActionDef[] {
  const marked = id != null && ctx.ui.marks.includes(id)
  return ACTIONS.filter((a) => !NOT_IN_MENU.has(a.id) && (!a.when || a.when(ctx, id) || (marked && forMarks(a, ctx))))
}
