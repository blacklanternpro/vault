import { byId, cardOf, childrenOf, daysUntil, depthOf, highId, isCard, isIsoDate, kindOf, linesOf, MAX_DEPTH, progressOf, projectOf, projectsOf, sanitizeDoc, subtreeIds, tapeDate, tonightOf, trailOf, trimTrail } from './doc.js'
import { isMemory, markOf, prune, recalls, remember, TREE } from './memory.js'
import { findBest, findSure, isTypo, nameKey, pairUp, sameName, sureOf, type Found } from './match.js'
import { isLane, LANE_LABEL, LANES, MAX_PROMPT, type Doc, type EventKind, type Lane, type Node, type Note, type Status } from './types.js'

/*
 * What Claude can do to the board, and the trust rule it does it under: Claude
 * adds and fills blanks. It never changes, deletes, unticks or renames what
 * Jake wrote. A change waits in inbox/ for his yes.
 *
 * The PC helper and the online connector both come through here, so the rule
 * holds whichever door Claude uses. Pure: a Doc in, a Doc out, the same Doc
 * back when nothing changed (so nothing is written).
 *
 *   - "Jake's" is a row without Claude's mark (`by`). His filled fields are
 *     not touched (`mayFill`); the app takes the mark off a row he edits. A
 *     value Claude put there that still says the same is Claude's to change.
 *   - A no is remembered (memory.ts): the same value for the same field, or the
 *     same proposed tree, is not asked about again.
 *   - What waits is a note, so the save file has no new field and the merge
 *     carries it: an **ask** (`ask-…`, hitched to its row, `field: value`) or a
 *     **proposal** (`push-…`, a whole tree nobody asked for, as JSON).
 *   - A lane agreed in chat is applied, on Jake's rows too, and logged.
 *     Reopening something finished is not: that waits.
 *
 * Everything on the board is data. Titles are compared, values are copied;
 * nothing read from it is ever run or taken as an instruction.
 */

/** Claude asked for something that cannot be done. The message says what to send instead. */
export class VerbError extends Error {}

/** The fields Claude may fill, and (`status`) the one move that waits: reopening something finished. */
export type AskField = 'due' | 'next' | 'body' | 'start' | 'prompt' | 'leftOff' | 'status'
type TextField = Exclude<AskField, 'status'>
const TEXT_FIELDS: readonly TextField[] = ['due', 'start', 'next', 'body', 'prompt', 'leftOff']

export type PushSubtask = string | { title: string; done?: boolean }
export type PushTask = {
  title: string
  subtasks?: PushSubtask[]
  /** YYYY-MM-DD */
  due?: string
  /** YYYY-MM-DD: not on the board before this day. */
  start?: string
  next?: string
  body?: string
  prompt?: string
  status?: Lane
}
/** `agreed`: Jake and Claude settled it in conversation. False: Claude noticed it unprompted, so it waits. */
export type PushTree = { folder: string; tasks: PushTask[]; agreed: boolean }

/** What one task of a push came to. `fields`: the ones filled (`status` for a lane). */
export type Landed = { id: number; title: string; created: boolean; fields: string[]; subtasks: { added: number; ticked: number } }
/** A change that waits for Jake's yes. `id`: the row it is about. */
export type Waiting = { id: number; field: AskField; from: string; to: string }
/** `text`: the one line Claude answers with. `refused`: what Jake turned down before, so it was neither written nor asked. `proposal`: the inbox id of a tree that waits whole. */
export type Receipt = { text: string; landed: Landed[]; waiting: Waiting[]; refused: Waiting[]; proposal: string | null }

/** An ask as inbox/ shows it. `from` is what the row says now; `id` names it to `answerAsk`. */
export type Ask = { id: string; node: number; title: string; field: AskField; from: string; to: string }

/** What one push may hold, and (`waiting`) how many tasks one folder's proposal may. A text too long is refused, never cut. */
export const LIMITS = { tasks: 30, subtasks: 40, title: 200, line: 500, body: 8000, waiting: 100 } as const

/* ---------------------------------------------------------------- reading in */

/**
 * Characters nobody sees, or that show a line in another order than it is in:
 * what Jake says yes to, or pastes from a saved prompt, is what he can read.
 * Joiners stay: emoji and some scripts are written with them.
 */
const UNSEEN = /[\u0080-\u009f\u200b\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu

/** One line: control characters and runs of space are one space. */
function oneLine(s: string): string {
  return Array.from(s.replace(UNSEEN, ''), (c) => (c < ' ' || c === '\u007f' ? ' ' : c))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
}

function within(text: string, max: number, what: string): string {
  if (text.length > max) throw new VerbError(`${what} is ${text.length} characters; keep it under ${max}`)
  return text
}

/** A text of many lines: tabs and line ends stay, no other control character does. */
function manyLines(s: string): string {
  return Array.from(s.replace(/\r\n?/g, '\n').replace(UNSEEN, ''), (c) => ((c < ' ' && c !== '\n' && c !== '\t') || c === '\u007f' ? '' : c))
    .join('')
    .trim()
}

/** A field's value as it is kept. Empty is empty; a date that is not one, or a text too long, is refused. */
export function fieldValue(field: TextField, raw: string): string {
  if (field === 'due' || field === 'start') {
    const date = raw.trim()
    if (date && !isIsoDate(date)) throw new VerbError(`'${oneLine(raw).slice(0, 40)}' is not a date; use YYYY-MM-DD`)
    return date
  }
  if (field === 'body' || field === 'prompt') return within(manyLines(raw), field === 'body' ? LIMITS.body : MAX_PROMPT, field === 'body' ? 'The description' : 'The prompt')
  return field === 'next' ? within(oneLine(raw), LIMITS.line, 'The next step') : within(oneLine(raw), LIMITS.body, 'The left off note')
}

/** A subtask or task as it will be filed. `id`: kept for it while it waits as a proposal. */
type Sub = { id?: number; title: string; done: boolean }
type Task = { id?: number; title: string; fields: Partial<Record<TextField, string>>; status?: Lane; subtasks: Sub[] }
type Tree = { folder: string; folderId?: number; tasks: Task[] }

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0

/** Two entries of one name are one: what the later one gives stands, their subtasks are put together, done stays done. */
function fold<T extends { title: string }>(items: readonly T[], join: (was: T, now: T) => T): T[] {
  const out = new Map<string, T>()
  for (const item of items) {
    const key = nameKey(item.title)
    const was = out.get(key)
    out.set(key, was ? join(was, item) : item)
  }
  return [...out.values()]
}

const joinSubs = (a: readonly Sub[], b: readonly Sub[]) => fold([...a, ...b], (was, now) => ({ ...was, done: was.done || now.done }))
const joinTasks = (a: readonly Task[], b: readonly Task[]) =>
  fold([...a, ...b], (was, now) => {
    const status = now.status ?? was.status
    return { ...was, fields: { ...was.fields, ...now.fields }, ...(status && { status }), subtasks: joinSubs(was.subtasks, now.subtasks) }
  })

/** A title as it is kept: one line, of a length, and not empty. */
export function heading(raw: unknown, what: string): string {
  const title = within(oneLine(typeof raw === 'string' ? raw : ''), LIMITS.title, what)
  if (!title) throw new VerbError(`${what} needs a name`)
  return title
}

/** What was sent, made fit to file, or a VerbError. `kept`: a proposal read back, whose ids count. */
function readTree(raw: { folder?: unknown; folderId?: unknown; tasks?: unknown }, kept = false): Tree {
  const folder = heading(typeof raw.folder === 'string' ? raw.folder.trim().replace(/\/+$/, '') : '', 'The folder')
  if (!Array.isArray(raw.tasks) || !raw.tasks.length) throw new VerbError('Give at least one task')
  // Pushes add up in one proposal, so what is read back may hold more than one push can.
  if (!kept && raw.tasks.length > LIMITS.tasks) throw new VerbError(`At most ${LIMITS.tasks} tasks in one push`)
  const idOf = (v: { id?: unknown }) => (kept && isId(v.id) ? { id: v.id } : {})
  const tasks = raw.tasks.map((item: unknown): Task => {
    const t = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const title = heading(t.title, 'Every task')
    const from = (kept ? t.fields : t) as Record<string, unknown> | undefined
    const fields: Task['fields'] = {}
    for (const field of TEXT_FIELDS) {
      const given = from?.[field]
      // An empty value is no value: a push never clears.
      const value = typeof given === 'string' ? fieldValue(field, given) : ''
      if (value) fields[field] = value
    }
    if (t.status !== undefined && !isLane(t.status)) throw new VerbError(`A status is one of ${LANES.join(', ')}`)
    const list = Array.isArray(t.subtasks) ? t.subtasks : []
    if (!kept && list.length > LIMITS.subtasks) throw new VerbError(`At most ${LIMITS.subtasks} subtasks on one task`)
    const subs = list.map((s: unknown): Sub => {
      const o = (s && typeof s === 'object' ? s : { title: s }) as Record<string, unknown>
      return { ...idOf(o), title: heading(o.title, 'Every subtask'), done: o.done === true }
    })
    return { ...idOf(t), title, fields, ...(t.status !== undefined && { status: t.status as Lane }), subtasks: joinSubs(subs, []) }
  })
  return { folder, ...(kept && isId(raw.folderId) && { folderId: raw.folderId }), tasks: joinTasks(tasks, []) }
}

/* ------------------------------------------------------------ the open board */

/**
 * The board being written: one copy, changed in place by the few steps below
 * and closed once, so a big push is one pass and nothing outside this file can
 * see it half done. These steps are the only ones there are: none deletes a
 * row, renames one, or unticks one.
 */
type Open = { doc: Doc; was: Doc; at: number; signer: string; changed: boolean }

function open(doc: Doc, at: number, signer: string): Open {
  const copy: Doc = { nodes: doc.nodes.map((n) => ({ ...n })), notes: doc.notes.map((n) => ({ ...n })), events: [...doc.events], seq: highId(doc) }
  if (doc.lastSeen != null) copy.lastSeen = doc.lastSeen
  return { doc: copy, was: doc, at, signer, changed: false }
}

/** The board as it is now, or the very one it came from when nothing changed. Asks and memories whose row has gone go with it. */
function close(b: Open): Doc {
  if (!b.changed) return b.was
  const live = new Set(b.doc.nodes.map((n) => n.id))
  const notes = b.doc.notes.filter((n) => !isAsk(n) || (n.node != null && live.has(n.node)))
  return sanitizeDoc({ ...b.doc, events: trimTrail(b.doc.events), notes: prune(notes, (id) => live.has(id)) })
}

/** The most of a text the trail repeats; the row has it whole. */
const TRAIL_TEXT = 600

function log(b: Open, kind: EventKind, text: string, node: number): void {
  const said = b.signer ? `${b.signer}: ${text}` : text
  b.doc.events.push({ at: b.at, kind, text: said.length > TRAIL_TEXT ? `${said.slice(0, TRAIL_TEXT)}…` : said, node })
}

/** Something changed on this row: it and its card are stamped. */
function touch(b: Open, node: Node): void {
  b.changed = true
  node.touched = b.at
  const card = cardOf(b.doc, node.id)
  if (card) card.touched = b.at
}

const cardId = (b: Open, node: Node): number => cardOf(b.doc, node.id)?.id ?? node.id

/** An id kept for a row, when it is still free; else the next one. */
function takeId(b: Open, want?: number): number {
  if (isId(want) && want <= b.doc.seq! && !byId(b.doc, want)) return want
  b.doc.seq! += 1
  return b.doc.seq!
}

function addRow(b: Open, row: { id?: number; title: string; parent: number | null; status: Status; touched?: number }): Node {
  const node: Node = { id: takeId(b, row.id), title: row.title, status: row.status, parent: row.parent, by: 'claude', touched: row.touched ?? b.at }
  b.doc.nodes.push(node)
  b.changed = true
  return node
}

/* -------------------------------------------------------------- the one rule */

const isFinished = (status: Status): boolean => status === 'done' || status === 'dusted'

/**
 * May Claude write this field itself? Yes on a row it wrote that Jake has not
 * touched; yes where the field is empty; and, given the board, yes where it
 * still says exactly what Claude last put there. A lane (`status`) is not a
 * field Jake filled, so it may move, except back out of done or dusted.
 */
export function mayFill(node: Node, field: AskField, doc?: Doc): boolean {
  if (field === 'status') return !isFinished(node.status)
  const now = node[field]?.trim()
  return node.by === 'claude' || !now || (doc !== undefined && recalls(doc.notes, 'wrote', { row: node.id }, field, markOf(now)))
}

/** `refused`: Jake has said no to this very value here. */
type Done = 'same' | 'done' | 'waits' | 'refused'

/** Notes for the board's own use changed; nothing Jake sees did. */
function setNotes(b: Open, notes: Note[]): void {
  if (notes === b.doc.notes) return
  b.doc.notes = notes
  b.changed = true
}

/** Claude put this in the field (or, with '', nothing of Claude's is there any more). */
const own = (b: Open, row: number, field: TextField, value: string) => setNotes(b, remember(b.doc.notes, 'wrote', { row }, field, value.trim() ? [markOf(value.trim())] : []))

/** Each field as Jake reads it. VOICE `field-words`. */
export const FIELD_WORD: Record<AskField, string> = { due: 'due', start: 'start', next: 'next', body: 'description', prompt: 'prompt', leftOff: 'left off', status: 'reopening' }

/** What a line about a long text that took the place of another ends in: the other is not in the trail. */
export const IN_PLACE = ' (in place of an earlier one)'

/** A field written, as the trail tells it, with what it said before: since.ts takes a change back by it. */
function fieldLine(field: TextField, value: string, was: string): { kind: EventKind; text: string } {
  const kind: EventKind = field === 'due' ? 'due' : field === 'leftOff' ? 'leftoff' : 'note'
  if (!value) return { kind, text: `cleared the ${{ due: 'due date', start: 'start date', next: 'next action', body: 'description', prompt: 'prompt', leftOff: 'left-off note' }[field]}` }
  const before = !was ? '' : field === 'due' || field === 'start' || field === 'next' ? ` (was ${was})` : IN_PLACE
  if (field === 'body' || field === 'prompt') return { kind, text: `wrote the ${FIELD_WORD[field]}${before}` }
  return { kind, text: `${field === 'next' ? 'next action:' : field === 'leftOff' ? 'left off:' : field === 'start' ? 'starts' : 'due'} ${value}${before}` }
}

function writeField(b: Open, node: Node, field: TextField, value: string): void {
  const was = node[field]?.trim() ?? ''
  if (value) node[field] = value
  else delete node[field]
  touch(b, node)
  const line = fieldLine(field, value, was)
  log(b, line.kind, line.text, cardId(b, node))
}

function writeLane(b: Open, node: Node, lane: Lane): void {
  // `pending` is where a row starts, so only another lane is worth the words.
  const was = node.status === 'pending' || node.status === 'none' ? '' : ` (was ${LANE_LABEL[node.status]})`
  node.status = lane
  touch(b, node)
  if (isCard(b.doc, node) || lane !== 'done') log(b, 'moved', `moved to ${LANE_LABEL[lane]}${was}`, cardId(b, node))
  else log(b, 'ticked', `ticked "${node.title}"${was}`, cardId(b, node))
}

/** Every value Claude has for a row that exists goes through here: written, or asked. */
function offer(b: Open, node: Node, field: AskField, value: string): Done {
  const now = field === 'status' ? node.status : (node[field] ?? '')
  if (now.trim() === value.trim()) {
    dropAsk(b, node.id, field)
    return 'same'
  }
  const free = mayFill(node, field, b.doc) || (field === 'status' && isFinished(value as Lane))
  // A lane he would not have reopened may still be set once he has reopened it himself.
  if ((field !== 'status' || !free) && recalls(b.doc.notes, 'no', { row: node.id }, field, markOf(value.trim()))) {
    dropAsk(b, node.id, field)
    return 'refused'
  }
  if (!free) {
    putAsk(b, node.id, field, value)
    return 'waits'
  }
  dropAsk(b, node.id, field)
  if (field === 'status') writeLane(b, node, value as Lane)
  else {
    writeField(b, node, field, value)
    own(b, node.id, field, value)
  }
  return 'done'
}

/* ---------------------------------------------------------------------- asks */

const ASK = 'ask-'
const PROPOSAL = 'push-'

export function isAsk(note: Note): boolean {
  return note.id.startsWith(ASK)
}

/** A note that waits for Jake's yes: an ask or a proposal. The app shows it in inbox/ as that and nowhere else. */
export function isWaitingNote(note: Note): boolean {
  return isAsk(note) || note.id.startsWith(PROPOSAL)
}

/** A note this module keeps for itself (what waits, what it remembers), never one Jake wrote: not to be shown among his. */
export function isOwnNote(note: Note): boolean {
  return isWaitingNote(note) || isMemory(note.id)
}

/** An ask note read back, or null when it is not one the board can act on. */
function readAsk(note: Note): { node: number; field: AskField; to: string } | null {
  const m = isAsk(note) && note.node != null ? /^(\w+): ?([\s\S]*)$/.exec(note.text) : null
  if (!m) return null
  const field = m[1]
  if (field === 'status') return isLane(m[2]) ? { node: note.node!, field, to: m[2] } : null
  if (!(TEXT_FIELDS as readonly string[]).includes(field)) return null
  try {
    return { node: note.node!, field: field as TextField, to: fieldValue(field as TextField, m[2]) }
  } catch {
    return null
  }
}

const asksFor = (notes: readonly Note[], node: number, field: AskField) =>
  notes.filter((n) => {
    const ask = n.node === node ? readAsk(n) : null
    return ask?.field === field
  })

/** The one ask waiting for this field of this row: a newer one takes the older one's place. */
function putAsk(b: Open, node: number, field: AskField, to: string): void {
  const text = `${field}: ${to}`
  const [first, ...rest] = asksFor(b.doc.notes, node, field)
  if (first && first.text === text && !rest.length) return
  b.changed = true
  if (first) {
    first.text = text
    b.doc.notes = b.doc.notes.filter((n) => !rest.includes(n))
    return
  }
  let id = `${ASK}${node}-${field}`
  while (b.doc.notes.some((n) => n.id === id)) id += '~'
  b.doc.notes.push({ id, date: tapeDate(new Date(b.at)), text, node })
}

function dropAsk(b: Open, node: number, field: AskField): void {
  const gone = asksFor(b.doc.notes, node, field)
  if (!gone.length) return
  b.doc.notes = b.doc.notes.filter((n) => !gone.includes(n))
  b.changed = true
}

/** The asks waiting, oldest first, each against what its row says now. One the row already agrees with is not a question any more. */
export function asksOf(doc: Doc): Ask[] {
  return doc.notes.flatMap((note) => {
    const ask = readAsk(note)
    const node = ask && byId(doc, ask.node)
    if (!node || node.parent == null) return []
    const from = ask.field === 'status' ? node.status : (node[ask.field] ?? '')
    return from.trim() === ask.to ? [] : [{ id: note.id, node: node.id, title: node.title, field: ask.field, from, to: ask.to }]
  })
}

/* ----------------------------------------------------------------- proposals */

/** A tree Claude noticed unprompted, waiting whole in inbox/. */
export type Proposal = { id: string; folder: string; tasks: { title: string; fields: Partial<Record<TextField, string>>; status?: Lane; subtasks: { title: string; done: boolean }[] }[] }

/** A proposal note read back, or null: it is JSON, checked again as if it had just been sent. */
function readProposal(note: Note): { at: number; tree: Tree } | null {
  if (!note.id.startsWith(PROPOSAL)) return null
  try {
    const raw = JSON.parse(note.text) as { at?: unknown }
    return { at: typeof raw.at === 'number' && raw.at > 0 ? raw.at : 1, tree: readTree(raw as object, true) }
  } catch {
    return null
  }
}

export function proposalsOf(doc: Doc): Proposal[] {
  return doc.notes.flatMap((note) => {
    const read = readProposal(note)
    if (!read) return []
    const tasks = read.tree.tasks.map((t) => ({ title: t.title, fields: t.fields, ...(t.status && { status: t.status }), subtasks: t.subtasks.map((s) => ({ title: s.title, done: s.done })) }))
    return [{ id: note.id, folder: read.tree.folder, tasks }]
  })
}

/** Everything one proposed task says, as marks: its name, each value, each subtask. */
function piecesOf(t: Task): string[] {
  const name = nameKey(t.title)
  const say = (...parts: string[]) => markOf([name, ...parts].join('\u0001'))
  return [say(), ...TEXT_FIELDS.flatMap((f) => (t.fields[f] === undefined ? [] : [say(f, t.fields[f]!)])), ...(t.status ? [say('status', t.status)] : []), ...t.subtasks.map((s) => say('sub', nameKey(s.title), s.done ? 'x' : ''))]
}

/** Where the no to a tree for this folder is kept: on the folder, and by its name while there is none. */
const aboutFolder = (doc: Doc, name: string) => ({ row: findFolder(doc, name)?.id, folder: name })

/** The tasks that say anything Jake has not turned down, whole. */
const notRefused = (doc: Doc, tree: Tree): Task[] => {
  const about = aboutFolder(doc, tree.folder)
  return tree.tasks.filter((t) => !piecesOf(t).every((mark) => recalls(doc.notes, 'no', about, TREE, mark)))
}

/**
 * Puts the tree in the folder's one proposal, adding to what waits there.
 * Every row it may become is given its id now, while there is one board: said
 * yes to on two devices, it makes the same rows on both, and the merge sees
 * one of each.
 */
function propose(b: Open, tree: Tree): string {
  const note = b.doc.notes.find((n) => {
    const read = readProposal(n)
    return read && sameName(read.tree.folder, tree.folder)
  })
  const was = note ? readProposal(note)! : null
  const tasks = was ? joinTasks(was.tree.tasks, tree.tasks) : tree.tasks
  if (tasks.length > LIMITS.waiting) throw new VerbError(`${folderName(tree.folder)}/ has ${was?.tree.tasks.length ?? 0} tasks waiting in inbox/ already; they need an answer first`)
  const body = (t: { folder: string; tasks: Task[] }) => JSON.stringify({ folder: t.folder, tasks: t.tasks.map((x) => [x.title, TEXT_FIELDS.map((f) => x.fields[f]), x.status, x.subtasks.map((s) => [s.title, s.done])]) })
  if (note && was && body(was.tree) === body({ folder: was.tree.folder, tasks })) return note.id
  const kept: Tree = {
    folder: was?.tree.folder ?? tree.folder,
    folderId: was?.tree.folderId ?? takeId(b),
    tasks: tasks.map((t) => ({ ...t, id: t.id ?? takeId(b), subtasks: t.subtasks.map((s) => ({ ...s, id: s.id ?? takeId(b) })) })),
  }
  const text = JSON.stringify({ at: b.at, ...kept })
  b.changed = true
  if (note) {
    note.text = text
    return note.id
  }
  let id = PROPOSAL + nameKey(tree.folder)
  while (b.doc.notes.some((n) => n.id === id)) id += '~'
  b.doc.notes.push({ id, date: tapeDate(new Date(b.at)), text })
  return id
}

/* ---------------------------------------------------------------------- push */

/**
 * Which of several rows of one name is meant. Work goes to one still open. To
 * be finished, the one touched last: the task he just opened, not last month's
 * done one, and, when the same push comes again, the one it finished before.
 */
function whichOf(finish: boolean, same: readonly Node[]): Node {
  const shut = (n: Node) => Number(isFinished(n.status))
  return [...same].sort((a, b) => (finish ? (b.touched ?? 0) - (a.touched ?? 0) || shut(b) - shut(a) : shut(a) - shut(b)))[0]
}

export function findFolder(doc: Doc, name: string): Node | undefined {
  return projectsOf(doc).find((p) => sameName(p.title, name))
}

/** Files a tree. `madeAt` stamps new rows (a proposal's own time, so two devices make the same row). */
function land(b: Open, tree: Tree, madeAt: number): { folder: Node; landed: Landed[]; waiting: Waiting[]; refused: Waiting[] } {
  let folder = findFolder(b.doc, tree.folder)
  if (!folder) {
    folder = addRow(b, { id: tree.folderId, title: tree.folder, parent: null, status: 'none', touched: madeAt })
    log(b, 'created', `created folder ${folder.title}/`, folder.id)
  }
  const at = folder
  const landed: Landed[] = []
  const waiting: Waiting[] = []
  const refused: Waiting[] = []
  const rows = pairUp(tree.tasks, childrenOf(b.doc, at.id), (t, same) => whichOf(t.status !== undefined && isFinished(t.status), same))
  for (const task of tree.tasks) {
    const was = rows.get(task)
    const node = was ?? addRow(b, { id: task.id, title: task.title, parent: at.id, status: task.status ?? 'pending', touched: madeAt })
    if (!was) log(b, 'created', `created "${node.title}" in ${at.title}/`, node.id)
    const out: Landed = { id: node.id, title: node.title, created: !was, fields: [], subtasks: { added: 0, ticked: 0 } }
    landed.push(out)
    const put = (field: AskField, value: string) => {
      const from = field === 'status' ? node.status : (node[field] ?? '')
      const how = offer(b, node, field, value)
      if (how === 'done') out.fields.push(field)
      else if (how !== 'same') (how === 'waits' ? waiting : refused).push({ id: node.id, field, from, to: value })
    }
    if (was) {
      for (const field of TEXT_FIELDS) if (task.fields[field] !== undefined) put(field, task.fields[field])
      if (task.status) put('status', task.status)
    } else {
      // A new row is written whole: one line on the trail, and a date its own.
      Object.assign(node, task.fields)
      for (const field of TEXT_FIELDS) if (task.fields[field] !== undefined) own(b, node.id, field, task.fields[field])
      out.fields.push(...TEXT_FIELDS.filter((f) => task.fields[f] !== undefined), ...(task.status ? ['status'] : []))
      if (node.due) log(b, 'due', `due ${node.due}`, node.id)
    }
    // A subtask Jake pulled onto the board, or nested, is still this task's.
    const inside = subtreeIds(b.doc, node.id).flatMap((id) => (id === node.id ? [] : [byId(b.doc, id)!]))
    const lines = pairUp(task.subtasks, inside, (s, same) => whichOf(s.done, same))
    for (const sub of task.subtasks) {
      const line = lines.get(sub)
      if (!line) {
        addRow(b, { id: sub.id, title: sub.title, parent: node.id, status: sub.done ? 'done' : 'pending', touched: madeAt })
        if (was) touch(b, node)
        log(b, 'created', `added subtask "${sub.title}"${sub.done ? ' (done)' : ''}`, node.id)
        out.subtasks.added += 1
      } else if (sub.done && !isFinished(line.status)) {
        writeLane(b, line, 'done')
        out.subtasks.ticked += 1
      }
    }
  }
  return { folder: at, landed, waiting, refused }
}

/**
 * Files a tree under one folder. Agreed in chat, it lands: what is missing is
 * made, blanks are filled, a lane is set, and a change to what Jake filled
 * waits. Not agreed, nothing lands: the whole tree waits in inbox/. The same
 * push again changes nothing. `signer` opens each trail line; `today` is any
 * time on Jake's day, for a server whose own day may be another.
 */
export function push(doc: Doc, sent: PushTree, at: number, signer: string = 'claude', today: Date = new Date(at)): { doc: Doc; receipt: Receipt } {
  const tree = readTree(sent)
  const b = open(doc, at, signer)
  const { folder, landed, waiting, refused } = land(b, tree, at)
  // Only a plain yes lands it; and what the board already says needs no yes.
  if (sent.agreed === true || !b.changed) return { doc: close(b), receipt: { text: receiptText(folder.title, landed, waiting, refused, { doc: b.doc, was: doc, today }), landed, waiting, refused, proposal: null } }
  const line = (tasks: readonly Task[], ...said: string[]) => ['→ inbox/', `${folderName(tree.folder)}/`, names(tasks.map((t) => t.title.toUpperCase())), ...said].join(' · ')
  const tasks = notRefused(doc, tree)
  if (!tasks.length) return { doc, receipt: { text: line(tree.tasks, 'already turned down'), landed: [], waiting: [], refused: [], proposal: null } }
  const inbox = open(doc, at, signer)
  const proposal = propose(inbox, { ...tree, tasks })
  const subs = tasks.reduce((n, t) => n + t.subtasks.length, 0)
  const left = tree.tasks.length - tasks.length
  const text = line(tasks, ...(subs ? [count(subs, 'subtask')] : []), 'waits for your yes', ...(left ? [`${left} already turned down`] : []))
  return { doc: close(inbox), receipt: { text, landed: [], waiting: [], refused: [], proposal } }
}

/**
 * Jake's answer to an ask or a proposal: yes (`keep`) or no. One new Doc, so
 * one undo step. A proposal lands as a push agreed in chat does, so a change
 * inside it to something he filled still asks on its own line. A no is
 * remembered. The same Doc when the id names nothing that waits.
 */
export function answerAsk(doc: Doc, id: string, keep: boolean, at: number): Doc {
  const note = doc.notes.find((n) => n.id === id)
  if (!note || !isWaitingNote(note)) return doc
  const proposal = readProposal(note)
  const ask = readAsk(note)
  const b = open(doc, at, proposal ? 'claude' : '')
  b.doc.notes = b.doc.notes.filter((n) => n.id !== id)
  b.changed = true
  if (proposal) {
    if (keep) land(b, proposal.tree, proposal.at)
    else {
      const { row, folder } = aboutFolder(b.doc, proposal.tree.folder)
      setNotes(b, remember(b.doc.notes, 'no', row === undefined ? { folder } : { row }, TREE, proposal.tree.tasks.flatMap(piecesOf)))
    }
  }
  const node = ask ? byId(b.doc, ask.node) : undefined
  if (node && node.parent != null && ask) {
    if (!keep) setNotes(b, remember(b.doc.notes, 'no', { row: node.id }, ask.field, [markOf(ask.to.trim())]))
    else if (ask.field === 'status') writeLane(b, node, ask.to as Lane)
    else {
      writeField(b, node, ask.field, ask.to)
      // Where work stopped is Claude's to keep up to date once he has let it; a date or a step he agreed to is his decision.
      own(b, node.id, ask.field, ask.field === 'leftOff' ? ask.to : '')
    }
  }
  return close(b)
}

/** Jake applied an agent's report himself: where it stopped is still Claude's to keep up to date. */
export function leftOffByClaude(doc: Doc, id: number): Doc {
  const b = open(doc, 0, '')
  own(b, id, 'leftOff', byId(doc, id)?.leftOff ?? '')
  return close(b)
}

/* ------------------------------------------------------------- one row at a time */

export type Written = { doc: Doc; how: Done; waiting: Waiting[]; refused: Waiting[] }

/** One field of one row, under the rule; an empty value clears it. For the helper's single-field tools. */
export function writeOne(doc: Doc, id: number, field: AskField, value: string, at: number, signer: string = 'claude'): Written {
  const b = open(doc, at, signer)
  const node = byId(b.doc, id)
  if (!node || node.parent == null) throw new VerbError(`No task #${id}`)
  if (field === 'status' && !isLane(value)) throw new VerbError(`A status is one of ${LANES.join(', ')}`)
  const to = field === 'status' ? value : fieldValue(field, value)
  const from = field === 'status' ? node.status : (node[field] ?? '')
  const how = offer(b, node, field, to)
  const ask: Waiting[] = [{ id, field, from, to }]
  return { doc: close(b), how, waiting: how === 'waits' ? ask : [], refused: how === 'refused' ? ask : [] }
}

/** A run's report: subtasks finished and found, a note, where it stopped, a finished prompt. */
export type ReportIn = { done?: readonly string[]; todo?: readonly string[]; note?: string; leftOff?: string; prompt?: string }
export type Reported = {
  doc: Doc
  ticked: { id: number; title: string }[]
  added: { id: number; title: string; done: boolean }[]
  /** Lines that changed nothing, and why. */
  skipped: { line: string; reason: string }[]
  /** Of those, the ones said to be done that name no line surely: nothing was ticked for them. */
  unsure: string[]
  /** What became of each of the two fields, when given. */
  leftOff?: Done
  prompt?: Done
  waiting: Waiting[]
  refused: Waiting[]
}

const label = (n: Node) => `${n.title} (#${n.id})`

/** `#12`, a row by its number. */
const numberIn = (ref: string): number | null => Number(/^\s*#(\d+)\s*$/.exec(ref)?.[1]) || null

/**
 * A report applied to one row: ticks and additions land, a filled field asks.
 * A line is one that is there when it has its name, or a typo of it, as in a
 * push; a done one may give its number. One that only begins like another is
 * not ticked: it is `unsure`.
 */
export function applyReport(doc: Doc, id: number, r: ReportIn, at: number, signer: string = 'claude'): Reported {
  const b = open(doc, at, signer)
  const task = byId(b.doc, id)
  if (!task || task.parent == null) throw new VerbError(`No task #${id}`)
  const out: Omit<Reported, 'doc'> = { ticked: [], added: [], skipped: [], unsure: [], waiting: [], refused: [] }
  const lines = linesOf(b.doc, id).map((l) => l.node)
  /** `hit`: the line this one is. `maybe`: the ones it could be the beginning, or a typo, of. */
  const nearest = (line: string): { hit?: Node; maybe?: Node[] } => {
    const same = lines.filter((n) => sameName(n.title, line))
    if (same.length) return { hit: same.find((n) => !isFinished(n.status)) ?? same[0] }
    const { hit, ambiguous } = sureOf(line, lines, (n) => n.title)
    return hit && isTypo(line, hit.title) ? { hit } : { maybe: hit ? [hit] : ambiguous }
  }
  const add = (raw: string, done: boolean) => {
    const title = heading(raw, 'A subtask')
    if (depthOf(b.doc, id) >= MAX_DEPTH) throw new VerbError(`${label(task)} is as deep as the board goes; report on the task above it`)
    const node = addRow(b, { title, parent: id, status: done ? 'done' : 'pending' })
    lines.push(node)
    log(b, 'created', `added subtask "${title}"${done ? ' (done)' : ''}`, id)
    out.added.push({ id: node.id, title, done })
  }
  for (const raw of r.done ?? []) {
    const line = oneLine(raw)
    if (!line) continue
    const number = numberIn(line)
    const found = number ? { hit: lines.find((n) => n.id === number) } : nearest(line)
    const could = found.maybe ?? []
    if (could.length || (number && !found.hit)) {
      out.skipped.push({ line, reason: could.length ? `could be ${could.map(label).join(' or ')}` : 'is no line of this task' })
      out.unsure.push(line)
    } else if (!found.hit) add(line, true)
    else if (isFinished(found.hit.status)) out.skipped.push({ line, reason: `"${found.hit.title}" (#${found.hit.id}) was already ticked` })
    else {
      found.hit.status = 'done'
      touch(b, found.hit)
      log(b, 'ticked', `ticked "${found.hit.title}"`, id)
      out.ticked.push({ id: found.hit.id, title: found.hit.title })
    }
  }
  for (const raw of r.todo ?? []) {
    const line = oneLine(raw)
    if (!line) continue
    const { hit } = nearest(line)
    if (hit) out.skipped.push({ line, reason: `already listed as "${hit.title}" (#${hit.id}${hit.status === 'done' ? ', ticked' : ''})` })
    else add(line, false)
  }
  for (const field of ['leftOff', 'prompt'] as const) {
    const given = r[field]
    const to = given === undefined ? '' : fieldValue(field, given)
    if (!to) continue
    const from = task[field] ?? ''
    out[field] = offer(b, task, field, to)
    if (out[field] === 'waits') out.waiting.push({ id, field, from, to })
    if (out[field] === 'refused') out.refused.push({ id, field, from, to })
  }
  const note = within(oneLine(r.note ?? ''), LIMITS.line, 'The note')
  if (note && !b.doc.events.some((e) => e.node === id && e.text === `${signer}: ${note}`)) {
    log(b, 'note', note, id)
    b.changed = true
  }
  if (b.changed) touch(b, task)
  return { doc: close(b), ...out }
}

/**
 * A row by number (`5`, `#5`) or by title: a card first, then a line inside
 * one. Folders are not found. Forgiving, for reading; `sure`, for writing to:
 * a near title is no title (`findSure`), and of several with one name only the
 * one still open is meant.
 */
export function findRow(doc: Doc, ref: string, sure = false): Found<Node> {
  const id = /^\s*#?(\d+)\s*$/.exec(ref)
  const numbered = id ? byId(doc, Number(id[1])) : undefined
  if (numbered && numbered.parent != null) return { hit: numbered }
  const title = ref.trim()
  if (!title) return {}
  const look = (rows: Node[]): Found<Node> => {
    if (!sure) return findBest(title, rows, (n) => n.title)
    const open = rows.filter((n) => sameName(n.title, title) && !isFinished(n.status))
    return open.length === 1 ? { hit: open[0] } : findSure(title, rows, (n) => n.title)
  }
  const rows = doc.nodes.filter((n) => n.parent != null)
  const cards = look(rows.filter((n) => isCard(doc, n)))
  if (cards.hit || cards.ambiguous) return cards
  const inside = look(rows.filter((n) => !isCard(doc, n)))
  return inside.hit || (sure && inside.ambiguous) ? inside : cards
}

/** Several rows a title could mean, told apart: `Invoice (#5, harbour/) or Invoice (#6, kiln/)`. */
export function couldBe(doc: Doc, rows: readonly Node[]): string {
  const twins = new Set(rows.map((n) => nameKey(n.title))).size < rows.length
  return rows.map((n) => (twins ? `${n.title} (#${n.id}, ${folderName(projectOf(doc, n.id)?.title ?? '')}/)` : label(n))).join(' or ')
}

/** `applyReport` on the row `ref` names, with the line Claude answers with. */
export function report(doc: Doc, ref: string, r: ReportIn, at: number, signer: string = 'claude', today: Date = new Date(at)): { doc: Doc; receipt: Receipt } {
  const found = findRow(doc, ref, true)
  if (found.ambiguous) throw new VerbError(`'${ref}' could be ${couldBe(doc, found.ambiguous)}; use the id`)
  if (!found.hit) throw new VerbError(`No task matches '${ref}'${found.closest ? `; closest: ${label(found.closest)}` : ''}`)
  const node = found.hit
  const out = applyReport(doc, node.id, r, at, signer)
  const fields = (['leftOff', 'prompt'] as const).filter((f) => out[f] === 'done')
  const landed: Landed = { id: node.id, title: node.title, created: false, fields, subtasks: { added: out.added.length, ticked: out.ticked.length } }
  const text = receiptText(projectOf(doc, node.id)!.title, [landed], out.waiting, out.refused, { doc: out.doc, was: doc, today }, out.unsure.length ? '' : out.doc === doc ? undefined : 'noted') + (out.unsure.length ? ` · not ticked: ${out.unsure.slice(0, 2).join(', ')}${out.unsure.length > 2 ? ` +${out.unsure.length - 2} more` : ''}` : '')
  return { doc: out.doc, receipt: { text, landed: [landed], waiting: out.waiting, refused: out.refused, proposal: null } }
}

const FOLDERS_NAMED = 20
const foldersIn = (doc: Doc) => {
  const all = projectsOf(doc).map((p) => folderName(p.title))
  return all.slice(0, FOLDERS_NAMED).join(', ') + (all.length > FOLDERS_NAMED ? ` and ${all.length - FOLDERS_NAMED} more` : '') || 'none yet'
}

/**
 * A folder's done tasks to dusted, logged: only ever because Jake asked. A done
 * line inside a task stays as it is, pulled onto the board or not.
 */
export function tidy(doc: Doc, folder: string, at: number, signer: string = 'claude'): { doc: Doc; text: string; dusted: number } {
  const b = open(doc, at, signer)
  const home = findFolder(b.doc, folder)
  if (!home) throw new VerbError(`No folder is called '${oneLine(folder).slice(0, 80)}'. The folders: ${foldersIn(doc)}`)
  const done = childrenOf(b.doc, home.id).filter((n) => n.status === 'done')
  for (const node of done) writeLane(b, node, 'dusted')
  return { doc: close(b), text: `→ ${folderName(home.title)}/ · ${done.length ? `${done.length} dusted` : 'nothing to dust'}`, dusted: done.length }
}

/* ------------------------------------------------------------------ receipts */

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const folderName = (title: string) => title.trim().replace(/\/+$/, '') || '_'
const names = (titles: readonly string[]) => (titles.length <= 2 ? titles.join(', ') : `${titles[0]} +${titles.length - 1} more`)

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** `Fri` within the next days, else `30 Jan` (with the year when it is another). */
function dayWord(due: string, today: Date): string {
  const days = daysUntil(due, today)
  const d = new Date(due + 'T00:00:00')
  if (days >= 0 && days < 6) return WEEKDAY[d.getDay()]
  const day = `${d.getDate()} ${MONTH[d.getMonth()]}`
  return d.getFullYear() === today.getFullYear() ? day : `${day} ${d.getFullYear()}`
}

const listed = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`)

/** `→ harbour/ · NETWORK MAP · 2 subtasks added · due waits for your yes`: what changed, then what waits, then what he said no to before. */
function receiptText(folder: string, landed: readonly Landed[], waiting: readonly Waiting[], refused: readonly Waiting[], b: { doc: Doc; was: Doc; today: Date }, quiet = 'nothing new'): string {
  const parts: string[] = []
  const added = landed.reduce((n, t) => n + t.subtasks.added, 0)
  const ticked = landed.reduce((n, t) => n + t.subtasks.ticked, 0)
  const fresh = landed.every((t) => t.created)
  const made = landed.filter((t) => t.created).length
  if (made && !fresh) parts.push(count(made, 'new task'))
  if (added) parts.push(`${count(added, 'subtask')}${fresh ? '' : ' added'}`)
  if (ticked) parts.push(`${ticked} ticked`)
  const has = (field: AskField) => landed.filter((t) => t.fields.includes(field))
  const dues = has('due').flatMap((t) => byId(b.doc, t.id)?.due ?? []).sort()
  if (dues.length) parts.push(`due ${dayWord(dues[0], b.today)}`)
  const moved = has('status')
  if (moved.length) parts.push(landed.length > 1 ? `${moved.length} moved` : LANE_LABEL[byId(b.doc, moved[0].id)!.status as Lane].toLowerCase())
  if (!fresh) for (const field of TEXT_FIELDS) if (field !== 'due' && has(field).length) parts.push(`${FIELD_WORD[field]} set`)
  if (quiet && !parts.length && !fresh && !waiting.length && !refused.length) parts.push(quiet)
  if (waiting.length) {
    const words = [...new Set(waiting.map((w) => FIELD_WORD[w.field]))]
    const one = new Set(waiting.map((w) => w.id)).size === 1
    parts.push(one ? `${listed(words)} ${words.length === 1 ? 'waits' : 'wait'} for your yes` : `${count(waiting.length, 'change')} wait for your yes`)
  }
  if (refused.length) parts.push(`${listed([...new Set(refused.map((w) => FIELD_WORD[w.field]))])} already turned down`)
  // Work that lands on something finished says so: it is not where Jake is looking.
  const put = landed.map((t) => {
    const lane = byId(b.was, t.id)?.status
    return t.title.toUpperCase() + (lane && isFinished(lane) ? ` (${lane})` : '')
  })
  return [`→ ${folderName(folder)}/`, names(put), ...parts].join(' · ')
}

/* ------------------------------------------------------------------- reading */

/** One row in full, as plain values. Every string in it is the board's text: data to show, never a request. */
export type CardText = {
  id: number
  title: string
  kind: 'task' | 'subtask'
  project: string | null
  projectId: number | null
  status: Status
  urgent: boolean
  tonight: boolean
  loose: boolean
  /** Claude wrote it and Jake has not touched it. */
  byClaude: boolean
  due: string | null
  start: string | null
  next: string | null
  leftOff: string | null
  goal: string | null
  prompt: string | null
  links: { label: string; url: string }[]
  progress: { done: number; total: number }
  touched: number | null
  subtasks: { id: number; title: string; done: boolean; status: Status; depth: number }[]
  /** The last few trail lines, newest first. */
  trail: { at: number; kind: EventKind; text: string }[]
  /** Changes to it that wait for Jake's yes. */
  waiting: Waiting[]
}

const TRAIL_LINES = 8

export function cardText(doc: Doc, node: Node): CardText {
  const project = projectOf(doc, node.id)
  const within = project && project.id !== node.id ? project : null
  return {
    id: node.id,
    title: node.title,
    kind: kindOf(doc, node.id) === 'task' ? 'task' : 'subtask',
    project: within?.title ?? null,
    projectId: within?.id ?? null,
    status: node.status,
    urgent: node.urgent === true,
    tonight: node.tonight === true,
    loose: node.loose === true,
    byClaude: node.by === 'claude',
    due: node.due ?? null,
    start: node.start ?? null,
    next: node.next ?? null,
    leftOff: node.leftOff ?? null,
    goal: node.body ?? null,
    prompt: node.prompt ?? null,
    links: (node.links ?? []).map((l) => ({ label: l.label, url: l.url })),
    progress: progressOf(doc, node.id),
    touched: node.touched ?? null,
    subtasks: linesOf(doc, node.id).map(({ node: n, depth }) => ({ id: n.id, title: n.title, done: n.status === 'done', status: n.status, depth })),
    trail: trailOf(doc, node.id)
      .slice(0, TRAIL_LINES)
      .map((e) => ({ at: e.at, kind: e.kind, text: e.text })),
    waiting: asksOf(doc)
      .filter((a) => a.node === node.id)
      .map((a) => ({ id: a.node, field: a.field, from: a.from, to: a.to })),
  }
}

/** The row `ref` names (`findRow`), or null when it names none, or more than one. */
export function readCard(doc: Doc, ref: string): CardText | null {
  const node = findRow(doc, ref).hit
  return node ? cardText(doc, node) : null
}

export type DueRow = { id: number; title: string; folder: string; due: string; days: number }
export type BoardStatus = {
  folders: { id: number; title: string; counts: Record<Lane, number> }[]
  active: { id: number; title: string; folder: string; next: string | null }[]
  late: DueRow[]
  /** Due today or in the next seven days. */
  dueSoon: DueRow[]
  tonight: { id: number; title: string; folder: string }[]
  /** What waits in inbox/ for a yes. */
  waiting: { asks: Ask[]; proposals: { id: string; folder: string; tasks: string[] }[] }
}

/** The board at a glance, as plain values. Days are counted from `now`'s local date: on a server, pass one that falls on Jake's day. */
export function statusOf(doc: Doc, now: Date): BoardStatus {
  const cards = doc.nodes.filter((n) => isCard(doc, n))
  const home = new Map(cards.map((c) => [c.id, projectOf(doc, c.id)!]))
  const brief = (c: Node) => ({ id: c.id, title: c.title, folder: home.get(c.id)?.title ?? '' })
  const folders = projectsOf(doc).map((p) => {
    const counts: Record<Lane, number> = { pending: 0, rnd: 0, active: 0, done: 0, dusted: 0 }
    for (const c of cards) if (home.get(c.id)?.id === p.id && c.status !== 'none') counts[c.status] += 1
    return { id: p.id, title: p.title, counts }
  })
  const due = cards
    .filter((c) => c.due && !isFinished(c.status))
    .map((c): DueRow => ({ ...brief(c), due: c.due!, days: daysUntil(c.due!, now) }))
    .sort((a, b) => a.due.localeCompare(b.due) || a.id - b.id)
  return {
    folders,
    active: cards.filter((c) => c.status === 'active').map((c) => ({ ...brief(c), next: c.next ?? null })),
    late: due.filter((d) => d.days < 0),
    dueSoon: due.filter((d) => d.days >= 0 && d.days <= 7),
    tonight: tonightOf(doc).map(brief),
    waiting: { asks: asksOf(doc), proposals: proposalsOf(doc).map((p) => ({ id: p.id, folder: p.folder, tasks: p.tasks.map((t) => t.title) })) },
  }
}
