import { ACTIVE_CAP, BOARD_LANES, laneCount, laneGroups } from '../model/board'
import { briefOf } from '../model/brief'
import { parseCapture } from '../model/capture'
import { coworkLink, coworkText } from '../model/cowork'
import { NOT_A_DATE, parseDate } from '../model/dates'
import {
  addNode,
  byId,
  cardOf,
  childrenOf,
  claim,
  depthOf,
  dockCard,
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
  pullCard,
  removeNode,
  reparentNode,
  setStatus,
  shiftNode,
  subtreeIds,
  toggleDone,
  tonightOf,
  topRows,
  updateNode,
  type RowEdit,
} from '../model/doc'
import { nestOrder } from '../model/nest'
import { findLink, pathOf, withoutLink } from '../model/shell'
import { exportFileName, exportText, importText, sizeLabel, snapStamp, type Backup } from '../model/store'
import { LANE_LABEL, type Doc, type EventKind, type Lane, type Node } from '../model/types'
import { dueDate } from '../shell/time'
import type { BridgeStatus } from '../shell/useBridge'
import { keyName, matches, type KeyLike } from './keys'
import type { Edit, Say, Ui, UiEvent } from './state'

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
 *     `Shift+↓` `Shift+↑` `Ctrl+A`, or `range` for a Shift+click). cursor-move
 *     and mark also take `t.id`.
 *   - While rows are marked, a BATCH action from a key, or aimed at a marked
 *     row, is `performBatch`'s: it acts on every marked row (`batches` says when).
 *   - A drop that means nothing returns no doc (so no undo step).
 *   - `command: true` is a prompt-line command (src/home/commands.ts): it names
 *     its row, so the keys' "tree only" rule does not hold it back.
 *   - The side effects an outcome asks for (`copy`, `open`, `file`, `pick`,
 *     `swap`, `wire`, `offer`) are `apply`'s to carry out (src/home/useVault.ts).
 */

/** `name`: a file's name, with `text` its contents (import-file). */
export type Target = { at?: number; id?: number | null; parent?: number | null; before?: number | null; lane?: Lane; text?: string; name?: string; command?: true }
export type Ctx = {
  doc: Doc
  ui: Ui
  today: string
  now: number
  /** The saved snapshots, newest first; read only when an action asks. */
  snaps?: () => readonly Backup[]
  /** The PC helper's bridge: switched on or not, how it answers, where, and whether a token is saved. */
  wire?: WireState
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
}

export type ActionDef = {
  /** The ACTIONS.md id. */
  id: string
  /** As ACTIONS.md writes them. */
  keys: readonly string[]
  /** `notice`: only while an offer stands on the prompt line, and nothing else holds the keys. */
  focus: 'tree' | 'board' | 'field' | 'drawer' | 'any' | 'all' | 'notice'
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

/** The classic screen's trail stamp: the line goes on the row's card, and the row and its card are touched. */
function stamp(doc: Doc, id: number, kind: EventKind, text: string, at: number): Doc {
  const target = cardIdOf(doc, id)
  let next = byId(doc, id) ? updateNode(doc, id, { touched: at }) : doc
  if (target !== id && byId(next, target)) next = updateNode(next, target, { touched: at })
  return logEvent(next, kind, text, byId(next, target) ? target : undefined, at)
}

type Line = { kind: EventKind; text: string; on?: number }

/** A row Jake changed: his now (no `by`), touched now, with the classic's trail line when it writes one. */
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
  return BOARD_LANES.map((lane) => laneGroups(ctx.doc, lane, ctx.ui.cwd, ctx.today).flatMap((g) => g.cards.map((c) => c.id)))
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

type Place = { parent: number; before: number | null; lane?: Lane }

/** Where a new task goes: inside a folder, below a task, or into the folder in scope. */
function taskPlace(ctx: Ctx, t: Target): Place | 'which' | null {
  if (t.parent != null) return { parent: t.parent, before: t.before ?? null, ...(t.lane && { lane: t.lane }) }
  const node = nodeOf(ctx, t)
  const lane = t.lane ?? (ctx.ui.zone === 'board' && node && isCard(ctx.doc, node) ? laneOf(node.status) : undefined)
  const withLane = (p: Place): Place => (lane ? { ...p, lane } : p)
  if (t.lane && ctx.ui.cwd != null && byId(ctx.doc, ctx.ui.cwd)) return withLane({ parent: ctx.ui.cwd, before: null })
  if (isFolder(node)) return withLane({ parent: node.id, before: null })
  if (node && kindOf(ctx.doc, node.id) === 'task') return withLane({ parent: node.parent!, before: nextSibling(ctx.doc, node) })
  if (node) return withLane({ parent: projectOf(ctx.doc, node.id)!.id, before: null })
  if (ctx.ui.cwd != null && byId(ctx.doc, ctx.ui.cwd)) return withLane({ parent: ctx.ui.cwd, before: null })
  return 'which'
}

/** Where a new subtask goes: inside a task, or below a subtask. */
function subtaskPlace(ctx: Ctx, t: Target): Place | null {
  if (t.parent != null) return { parent: t.parent, before: t.before ?? null }
  const node = nodeOf(ctx, t)
  if (!isRow(node)) return null
  if (kindOf(ctx.doc, node.id) === 'task') return { parent: node.id, before: null }
  return { parent: node.parent!, before: nextSibling(ctx.doc, node) }
}

function newRow(ctx: Ctx, t: Target, place: Place | 'which' | null): Outcome {
  if (place === 'which') return refuse('which folder? cd into one first.')
  if (!place) return NOTHING
  const parent = byId(ctx.doc, place.parent)
  if (!parent) return NOTHING
  if (t.text === undefined) {
    const edit: Edit = { kind: 'new', parent: place.parent, before: place.before, ...(place.lane && { lane: place.lane }) }
    return { ui: [{ type: 'edit', edit }] }
  }
  if (!t.text.trim()) return { ui: [{ type: 'edit', edit: null }] }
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
  return newRow(ctx, t, subtask ? subtaskPlace(ctx, t) : taskPlace(ctx, t))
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
    if ((node[field] ?? '') === date) return { ui: close }
    const next = updateNode(ctx.doc, node.id, { [field]: date })
    const line: Line | undefined = field === 'due' ? { kind: 'due', text: date ? `due ${dueDate(date, new Date(ctx.now))}` : 'due date cleared' } : undefined
    const said = field === 'due' ? (clear ? 'no due' : `${name(node)} !${typed}`) : clear ? 'no wait' : `${name(node)} waits till ${typed}`
    return { doc: mine(next, node.id, ctx.now, line), say: ok(said), ui: close }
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
  const on = !node.urgent
  return { doc: mine(updateNode(ctx.doc, node.id, { urgent: on }), node.id, ctx.now), say: ok(`${on ? '' : 'no '}^ ${name(node)}`) }
}

const TONIGHT_MAX = 3

function tonight(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  const card = node && cardOf(ctx.doc, node.id)
  if (!card) return NOTHING
  const on = !card.tonight
  const held = tonightOf(ctx.doc).length
  if (on && held >= TONIGHT_MAX) return refuse('tonight holds three. drop one first.')
  const next = updateNode(ctx.doc, card.id, { tonight: on })
  return {
    doc: mine(next, card.id, ctx.now, { kind: 'tonight', text: on ? "on tonight's shelf" : "off tonight's shelf" }),
    say: ok(on ? `→ tonight ${held + 1}/${TONIGHT_MAX}` : `off tonight ${held - 1}/${TONIGHT_MAX}`),
  }
}

/** A card dropped where it already is: its lane, just above the card it already sits above. */
function samePlace(doc: Doc, node: Node, lane: Lane, before: number | null): boolean {
  if (before === node.id) return true
  if (node.status !== lane) return false
  const cards = doc.nodes.filter((n) => isCard(doc, n) && n.status === lane)
  return (cards[cards.indexOf(cards.find((c) => c.id === node.id)!) + 1]?.id ?? null) === before
}

/** A line inside a card: ticked or unticked. */
function tickLine(ctx: Ctx, node: Node): Outcome {
  const next = toggleDone(ctx.doc, node.id)
  if (same(ctx.doc, next)) return NOTHING
  const done = byId(next, node.id)?.status === 'done'
  return {
    doc: mine(next, node.id, ctx.now, { kind: 'ticked', text: `${done ? 'ticked' : 'unticked'} ${quoted(node.title)}` }),
    say: ok(`[${done ? 'x' : ' '}] ${name(node)}`),
  }
}

function setLane(lane: Lane) {
  return (ctx: Ctx, t: Target): Outcome => {
    const { doc } = ctx
    const node = nodeOf(ctx, t)
    if (!isRow(node)) return NOTHING
    const placed = t.before !== undefined
    if (!isCard(doc, node)) {
      if (lane === 'done') return tickLine(ctx, node)
      const next = pullCard(doc, node.id, lane, t.before)
      if (same(doc, next)) return NOTHING
      return {
        doc: mine(next, node.id, ctx.now, { kind: 'moved', text: `pulled → ${LANE_LABEL[lane]}` }),
        say: ok(`${name(node)} → ${LANE_LABEL[lane]} · own card now`),
      }
    }
    const back = lane === 'done' && !placed && node.status === 'done'
    const to: Lane = back ? 'pending' : lane
    if (placed ? samePlace(doc, node, to, t.before ?? null) : node.status === to) return NOTHING
    const next = placed ? moveCard(doc, node.id, to, t.before) : setStatus(doc, node.id, to)
    if (same(doc, next)) return NOTHING
    const line: Line | undefined = node.status !== to ? { kind: 'moved', text: `→ ${LANE_LABEL[to]}` } : undefined
    const after = mine(next, node.id, ctx.now, line)
    let said = back ? `undone ${name(node)} → PENDING` : to === 'done' ? `done. ${name(node)} ↓` : to === 'dusted' ? `${name(node)} → .dusted/` : `${name(node)} → ${LANE_LABEL[to]}`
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

/** One row and everything inside it gone, with its trail line; the ids that went and what it says. */
function removeOne(doc: Doc, node: Node, at: number): { doc: Doc; ids: number[]; say: Say } {
  const ids = subtreeIds(doc, node.id)
  const inside = ids.length - 1
  const after = logEvent(removeNode(doc, node.id), 'deleted', `deleted ${quoted(node.title)}`, undefined, at)
  return { doc: after, ids, say: ok(inside ? `rm -r ${name(node)} (+${inside}) · gone. undo` : `rm ${name(node)} · gone. undo`) }
}

function remove(ctx: Ctx, node: Node): Outcome {
  const out = removeOne(ctx.doc, node, ctx.now)
  return { doc: out.doc, say: out.say, ui: cursorAfterRemove(ctx, new Set(out.ids), out.doc) }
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
  const to = t.parent
  if (to != null && !byId(ctx.doc, to)) return NOTHING
  if (to != null && (to === node.id || inSubtree(ctx.doc, node.id, to))) return refuse(`can't move ${name(node)} into itself`)
  // A loose card picked back onto the task it came out of goes home: that is a dock.
  if (node.loose && node.parent === to) return dock(ctx, { id: node.id, parent: to })
  if (node.parent === to) return refuse(`${name(node)} is already in ${dest(ctx.doc, to)}`)
  // With `before` (a directory drop above a row under another parent) it lands there in the same step.
  const before = t.before != null && byId(ctx.doc, t.before)?.parent === to ? t.before : undefined
  const moved = reparentNode(ctx.doc, node.id, to)
  const next = before === undefined ? moved : placeAbove(moved, node.id, before)
  if (same(ctx.doc, next)) return NOTHING
  return { doc: mine(next, node.id, ctx.now), say: ok(`mv ${name(node)} → ${dest(next, to)}`), ui: [{ type: 'picker', id: null }] }
}

function dock(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  if (!node) return NOTHING
  if (t.parent === undefined) return { ui: [{ type: 'picker', id: node.id }] }
  if (t.parent == null || t.parent === node.id) return NOTHING
  const next = dockCard(ctx.doc, node.id, t.parent)
  if (same(ctx.doc, next)) return NOTHING
  return {
    doc: mine(next, node.id, ctx.now, { kind: 'moved', text: `docked ${quoted(node.title)}`, on: t.parent }),
    say: ok(`mv ${name(node)} → ${dest(next, t.parent)}`),
    ui: [{ type: 'picker', id: null }],
  }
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

/** The host and port, as the bridge prints them (`localhost:7331`). */
function wireHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** The bridge's state, one line. VOICE `bridge-off`, `bridge-connecting`, `bridge-on`, `bridge-offline`. */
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
  const text = coworkText(ctx.doc, card.id)
  return { copy: text, open: coworkLink(text), say: ok('copied. opening cowork. you press send.') }
}

function copyPrompt(ctx: Ctx, t: Target): Outcome {
  const node = nodeOf(ctx, t)
  const card = node && cardOf(ctx.doc, node.id)
  if (!card) return NOTHING
  return card.prompt ? { copy: card.prompt, say: ok('prompt copied.') } : refuse('no prompt yet.')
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
  if (key === 'range') {
    const order = markOrder(ctx, false)
    const a = ctx.ui.cursor == null ? -1 : order.indexOf(ctx.ui.cursor)
    const b = order.indexOf(id)
    return { ui: [add(a < 0 || b < 0 ? [id] : order.slice(Math.min(a, b), Math.max(a, b) + 1))] }
  }
  return { ui: [has.has(id) ? { type: 'marks', ids: marks.filter((m) => m !== id) } : add([id])] }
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
])

/** These take the top rows: a row inside a marked folder rides with it, acted on once. */
const TAKES_TOP = new Set(['delete', 'rm-r-folder', 'move'])

/**
 * Does this run act on every marked row? While rows are marked: a BATCH action
 * from a key (no row named: `t.id` absent), or one aimed at a marked row (the
 * menu, a drag, a picker or field opened on one, a command that names one).
 */
export function batches(id: string, ctx: Ctx, t: Target = {}): boolean {
  if (!BATCH.has(id) || !ctx.ui.marks.length) return false
  return t.id === undefined || (t.id !== null && ctx.ui.marks.includes(t.id))
}

/** Rows a batch passes over: done rows for done and tick (never flipped back); urgent and tonight go one way. */
function skipper(id: string, doc: Doc, rows: readonly number[]): (now: Doc, node: Node) => boolean {
  if (id === 'set-done' || id === 'tick') return (_now, n) => n.status === 'done'
  if (id === 'set-urgent') {
    const on = !rows.every((r) => {
      const n = byId(doc, r)
      return !isRow(n) || n.urgent === true
    })
    return (_now, n) => (n.urgent === true) === on
  }
  if (id === 'tonight') {
    const on = !rows.every((r) => {
      const card = cardOf(doc, r)
      return !card || card.tonight === true
    })
    return (now, n) => {
      const card = cardOf(now, n.id)
      return !card || (card.tonight === true) === on
    }
  }
  return () => false
}

/** The lane keys and their lanes; `shove` reads its way from `t.text`. */
const LANE_OF: Record<string, Lane> = { 'set-pending': 'pending', 'set-rnd': 'rnd', 'set-active': 'active', 'set-done': 'done', tick: 'done', 'set-dusted': 'dusted' }

/**
 * The lane keys on many rows, made on one copy of the board (doc.ts
 * `editRows`), the trail lines written in one pass after: each row's edit is
 * worked out as `setLane` makes it (a card changes lane, a line inside a task
 * is ticked or pulled out as its own card), read from the rows as the earlier
 * edits left them. Copying the board once per row costs over a second on
 * 1,000 rows. Null when it is not for this path: another action, a drop with
 * a `before` (placement), or one row or none changing (the per-row fold says
 * that row's own words).
 */
function laneBatch(def: ActionDef, ctx: Ctx, t: Target, rows: readonly number[], skip: (now: Doc, node: Node) => boolean): Outcome | null {
  if (t.before !== undefined || (def.id !== 'shove' && !LANE_OF[def.id])) return null
  const { doc, now } = ctx
  // What earlier edits changed (status, loose), over the doc as it was.
  const was = new Map<number, Partial<Node>>()
  const read = (id: number | null): Node | undefined => {
    const n = byId(doc, id)
    const over = n && was.get(n.id)
    return over ? { ...n, ...over } : n
  }
  const cardIn = (id: number): number => {
    const seen = new Set<number>()
    for (let n = read(id); n && !seen.has(n.id); n = read(n.parent)) {
      if (n.parent != null && (n.loose === true || read(n.parent)?.parent == null)) return n.id
      seen.add(n.id)
    }
    return id
  }
  const edits: RowEdit[] = []
  for (const row of rows) {
    const node = read(row)
    if (!isRow(node) || skip(doc, node)) continue
    const lane = def.id === 'shove' ? shoveLane(node, t.text) : LANE_OF[def.id]
    if (!lane) continue
    const card = node.loose === true || read(node.parent)?.parent == null
    let edit: RowEdit
    if (!card && lane === 'done') {
      // A line ticked (or unticked): its card is touched and carries the line.
      const status: Lane = node.status === 'done' ? 'pending' : 'done'
      const on = cardIn(row)
      edit = { id: row, status, claim: true, touch: [row, on], event: { kind: 'ticked', text: `${status === 'done' ? 'ticked' : 'unticked'} ${quoted(node.title)}`, node: on } }
    } else if (!card) {
      // A line sent to a lane: pulled out as its own card.
      edit = { id: row, status: lane, loose: true, claim: true, touch: [row], event: { kind: 'moved', text: `pulled → ${LANE_LABEL[lane]}`, node: row } }
    } else {
      const to: Lane = lane === 'done' && node.status === 'done' ? 'pending' : lane
      if (node.status === to) continue
      edit = { id: row, status: to, claim: true, touch: [row], event: { kind: 'moved', text: `→ ${LANE_LABEL[to]}`, node: row } }
    }
    edits.push(edit)
    was.set(row, { status: edit.status, ...(edit.loose && { loose: true }) })
  }
  if (edits.length < 2) return null
  return { doc: editRows(doc, edits, now), say: ok(`${def.label} · ${edits.length} rows`), ui: [{ type: 'marks', ids: [] }] }
}

/** Every top row gone, as one doc: `rm N rows · gone. undo` (one row: its own words). VOICE `delete-batch`. */
function removeRows(ctx: Ctx, rows: readonly number[]): Outcome {
  let doc = ctx.doc
  const gone = new Set<number>()
  let said: Say | undefined
  let n = 0
  for (const id of rows) {
    const node = byId(doc, id)
    if (!node) continue
    const out = removeOne(doc, node, ctx.now)
    out.ids.forEach((x) => gone.add(x))
    doc = out.doc
    said = out.say
    n += 1
  }
  if (!n) return { say: ok(NO_CHANGE) }
  return { doc, say: n === 1 ? said : ok(`rm ${n} rows · gone. undo`), ui: [...cursorAfterRemove(ctx, gone, doc), { type: 'marks', ids: [] }] }
}

/**
 * Runs one BATCH action on every marked row that still exists, in doc order
 * (delete, rm-r-folder and move on the top rows only), folded over one working
 * doc into one doc: one undo step. A row whose run changes nothing is skipped.
 * A two-step action without its answer (move with no parent, due or start
 * with no text) runs once, on a marked row, to open the picker or field; its
 * answer comes back aimed at that marked row. A delete that takes a non-empty
 * folder asks the one confirm, once, with every row inside the marked folders;
 * `rm-r-folder` with `y` then removes every top row. The lane keys on many
 * rows are made on one copy of the board (`laneBatch`). Says the row's own words
 * when one changed, `<label> · N rows` when more did, the first refusal when
 * none did and one was refused, else `nothing changed.`; the marks go once
 * anything changed.
 */
export function performBatch(id: string, ctx: Ctx, t: Target = {}): Outcome {
  const def = ACTIONS.find((a) => a.id === id)
  if (!def) throw new Error(`no action ${id}`)
  const marked = new Set(ctx.ui.marks)
  const all = ctx.doc.nodes.filter((n) => marked.has(n.id)).map((n) => n.id)
  if ((id === 'move' && t.parent === undefined) || ((id === 'set-due' || id === 'set-start') && t.text === undefined)) {
    // On the row it is aimed at when that is marked, else the first marked row it applies to.
    const takes = (row: number | null) => row != null && marked.has(row) && byId(ctx.doc, row) !== undefined && (!def.when || def.when(ctx, row))
    const at = rowOf(ctx, t)
    const on = takes(at) ? at : all.find(takes)
    return on == null ? NOTHING : def.run(ctx, { ...t, id: on })
  }
  const rows = TAKES_TOP.has(id) ? topRows(ctx.doc, all) : all
  if (id === 'delete') {
    const full = rows.filter((r) => isFolder(byId(ctx.doc, r)) && childrenOf(ctx.doc, r).length > 0)
    if (full.length) return { ui: [{ type: 'confirm', confirm: { id: full[0], count: full.reduce((sum, r) => sum + subtreeIds(ctx.doc, r).length - 1, 0) } }] }
    return removeRows(ctx, rows)
  }
  if (id === 'rm-r-folder') {
    const clear: UiEvent = { type: 'confirm', confirm: null }
    if (t.text !== 'y') return { ui: [clear] }
    const out = removeRows(ctx, rows)
    return { ...out, ui: [clear, ...(out.ui ?? [])] }
  }
  const skip = skipper(id, ctx.doc, rows)
  const fast = laneBatch(def, ctx, t, rows, skip)
  if (fast) return fast
  let doc = ctx.doc
  let changed = 0
  let said: Say | undefined
  let refused: Say | undefined
  const ui: UiEvent[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const node = byId(doc, row)
    if (!node || skip(doc, node)) continue
    // A drop's `before` places only its siblings; a row from elsewhere just changes lane.
    const elsewhere = t.before != null && id in LANE_OF && byId(doc, t.before)?.parent !== node.parent
    const out = def.run({ ...ctx, doc }, elsewhere ? { ...t, id: row, before: undefined } : { ...t, id: row })
    for (const e of out.ui ?? []) {
      const k = JSON.stringify(e)
      if (!seen.has(k)) {
        seen.add(k)
        ui.push(e)
      }
    }
    if (!out.doc) {
      if (out.say && out.say.code !== 0 && !refused) refused = out.say
      continue
    }
    doc = out.doc
    changed += 1
    said = out.say
  }
  if (!changed) return { ...(ui.length && { ui }), say: refused ?? ok(NO_CHANGE) }
  return { doc, say: changed === 1 && said ? said : ok(`${def.label} · ${changed} rows`), ui: [...ui, { type: 'marks', ids: [] }] }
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
/** A key pressed while the task card has the keys. */
const inCard = (ctx: Ctx, key: string | undefined) => key !== undefined && ctx.ui.zone === 'drawer'
const treeRow: When = (ctx, id) => onTree(ctx.ui) && anyRow(ctx, id)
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
  { id: 'new-folder', keys: ['N'], focus: 'field', label: 'new folder', when: always, run: newFolder },
  {
    id: 'new-task',
    keys: ['+', 'o'],
    focus: 'field',
    label: 'new task',
    when: (ctx, id, key) => (key === '+' ? kind(ctx, id) === 'project' : key === 'o' ? kind(ctx, id) === 'task' : kind(ctx, id) === 'project' || kind(ctx, id) === 'task'),
    run: (ctx, t) => newRow(ctx, t, taskPlace(ctx, t)),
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
  // `x` reaches it only from a focused link line in the task card (Drawer), never from the row keys.
  { id: 'link-remove', keys: ['x'], focus: 'drawer', label: 'remove a link', when: () => false, run: linkRemove },
  { id: 'set-body', keys: [';'], focus: 'field', label: 'description', when: aCard, run: setText('body') },
  { id: 'set-prompt', keys: ["'"], focus: 'field', label: 'prompt', when: aCard, run: setText('prompt') },
  { id: 'brief', keys: ['B'], focus: 'field', label: 'copy as brief', when: notFolder, run: brief },
  { id: 'cowork', keys: ['C'], focus: 'field', label: 'open in cowork', when: aCard, run: cowork },
  { id: 'copy-prompt', keys: ['Y'], focus: 'field', label: 'copy the prompt', when: aCard, run: copyPrompt },
  { id: 'tonight', keys: ['t'], focus: 'field', label: 'tonight', when: notFolder, run: tonight },
  { id: 'export-file', keys: ['Ctrl+S'], focus: 'all', label: 'export', when: always, run: exportFile },
  { id: 'import-file', keys: ['Ctrl+O'], focus: 'all', label: 'import', when: always, run: importFile },
  { id: 'snapshots', keys: ['S'], focus: 'any', label: 'snapshots', when: always, run: snapshots },
  { id: 'ls-a', keys: ['a'], focus: 'field', label: 'show .dusted/', when: always, run: (ctx) => ({ ui: [{ type: 'dusted', show: !ctx.ui.dusted }] }) },
  { id: 'help', keys: ['?'], focus: 'any', label: 'man', when: always, run: () => ({ ui: [{ type: 'menu', menu: { id: null, x: -1, y: -1, all: true } }] }) },
  { id: 'settings', keys: [','], focus: 'any', label: 'settings', when: always, run: () => ({ ui: [{ type: 'sheet', sheet: { kind: 'settings' } }] }) },
  { id: 'wire', keys: ['w'], focus: 'any', label: 'wire', when: always, run: wire },
  { id: 'restore-mine', keys: ['M'], focus: 'notice', label: 'restore mine', when: offersMine, run: restoreMine },
]

/** Table ids (P1/P2) that wait for slice 2 or later; `/classic/` has them meanwhile. */
export const LATER: readonly string[] = [
  'jump-inbox',
  'yank',
  'put',
  'report',
  'clock',
  'timesheet',
  'review',
  'paste-tree',
  'file-draft',
  'discard-draft',
  'file-line',
  'take',
  'drop',
  'export-tree',
  'ls-l',
  'pipe',
  'tail-f',
  'theme',
]

/** Not row actions: they move the cursor, open an input, or answer something already asked. */
const NOT_IN_MENU = new Set(['cursor-move', 'cursor-lane', 'capture', 'drawer-close', 'rm-r-folder', 'reorder', 'pivot', 'find', 'palette', 'prompt', 'context-menu', 'undo', 'redo', 'ls-a', 'settings', 'export-file', 'import-file', 'snapshots', 'wire', 'restore-mine'])

/** Runs one action. The target row defaults to the cursor. */
export function perform(id: string, ctx: Ctx, t: Target = {}): Outcome {
  const def = ACTIONS.find((a) => a.id === id)
  if (!def) throw new Error(`no action ${id}`)
  return def.run(ctx, t)
}

function fits(focus: ActionDef['focus'], ui: Ui): boolean {
  if (focus === 'all') return true
  // A text field, the prompt line, a menu, the sheet, the picker or the confirm takes every other key.
  if (ui.edit != null || ui.zone === 'prompt' || ui.menu != null || ui.sheet != null || ui.picker != null || ui.confirm != null) return false
  if (focus === 'any') return true
  if (focus === 'notice') return ui.offer != null
  if (focus === 'field') return ui.zone === 'tree' || ui.zone === 'board' || ui.zone === 'drawer'
  return ui.zone === focus
}

/** A BATCH def whose `when` holds for any marked row: it acts on them all. */
const forMarks = (def: ActionDef, ctx: Ctx, key?: string): boolean => BATCH.has(def.id) && ctx.ui.marks.some((id) => def.when!(ctx, id, key))

/**
 * The first def whose key matches, whose focus fits ui.zone and whose `when`
 * holds for the cursor row, or (a BATCH def, while rows are marked) for any
 * marked row.
 */
export function actionForKey(e: KeyLike, ctx: Ctx): ActionDef | undefined {
  for (const def of ACTIONS) {
    const key = def.keys.find((k) => matches(k, e))
    if (key === undefined || !fits(def.focus, ctx.ui)) continue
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
