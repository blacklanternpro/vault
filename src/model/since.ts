import { byId, logEvent, projectOf, removeRows, sanitizeDoc, setStatus, subtreeIds, updateNode } from './doc.js'
import { markOf, remember } from './memory.js'
import { LANE_LABEL, type Doc, type Event, type Lane, type Node } from './types.js'
import { asksOf, IN_PLACE, proposalsOf, type Ask, type AskField, type Proposal } from './verbs.js'

/*
 * What Claude did, read from the trail, and taking any one of those things
 * back. Pure.
 *
 * Only lines Claude signed count (`claude: …`, verbs.ts), so the PC helper's
 * agents, another device of Jake's and Jake himself are never in it. Which of
 * them he has seen is not told by the clock: a push made at 23:12 can reach
 * this browser the next day, after one made later. Each line has a mark
 * (`marksOf`), and the ones on the board when he left are the ones he has seen.
 *
 * Taking one back undoes that and nothing else: it goes by what the row says
 * now, and where Jake, or Claude later, has been at the same thing since, it
 * refuses and says why. It is a change of Jake's like any other, so it has a
 * line on the trail and one undo step.
 */

const SIGNED = 'claude: '
/** The line on the trail once something was taken back: the words of the one it answers. */
const TOOK_BACK = 'took back: '

type Text = Exclude<AskField, 'status'>
/** What was done, as far as taking it back needs to know. `was`: what stood there before; null when the trail does not say. */
type Act =
  | { do: 'add'; rows: readonly number[] }
  | { do: 'tick'; row: number; was: Lane }
  | { do: 'lane'; row: number; to: Lane; was: Lane }
  | { do: 'field'; row: number; field: Text; value: string; was: string | null }
  | { do: 'note' }
  | { do: 'ask'; ask: Ask }
  | { do: 'proposal'; proposal: Proposal }

/** One thing Claude did. `node` is its task (null for a waiting tree); `name` the task's name; `detail` what of it. */
export type Change = {
  /** Names it: the mark of its line on the trail, or of what waits. */
  id: string
  kind: 'added' | 'changed' | 'ticked' | 'waiting'
  at: number
  folder: string
  node: number | null
  name: string
  act: Act
  /** Every line on the trail it stands for: a new task's subtasks come with it. */
  lines: readonly Event[]
}

const eventMark = (e: Event) => markOf(`${e.at}|${e.text}`)
/** The line itself, in whichever copy of the board. */
const sameLine = (e: Event) => `${e.node}|${e.at}|${e.text}`
const waitMark = (id: string, text: string) => markOf(`?${id}|${text}`)
const LANES = new Map(Object.entries(LANE_LABEL).map(([lane, label]) => [label, lane as Lane]))

const titleOf = (n: Node | undefined) => n?.title.trim() || '_'
const isClaudes = (e: Event) => e.text.startsWith(SIGNED)

/** A mark for everything of Claude's on this board: each line signed, and each thing that waits. */
export function marksOf(doc: Doc): Set<string> {
  const out = new Set(doc.events.filter(isClaudes).map(eventMark))
  for (const n of doc.notes) if (n.id.startsWith('ask-') || n.id.startsWith('push-')) out.add(waitMark(n.id, n.text))
  return out
}

/** The rows named `title` inside a card that Claude wrote, or any of that name. */
function insideNamed(doc: Doc, card: number, title: string): Node[] {
  return subtreeIds(doc, card).flatMap((id) => {
    const n = id === card ? undefined : byId(doc, id)
    return n && n.title === title ? [n] : []
  })
}

const FIELD_LINE = { due: /^due /, start: /^starts (?=\d{4}-\d\d-\d\d)/, next: /^next action: /, leftOff: /^left off: / } as const
const CLEARED = new Map<string, Text>([['due date', 'due'], ['start date', 'start'], ['next action', 'next'], ['description', 'body'], ['prompt', 'prompt'], ['left-off note', 'leftOff']])

/** What one signed line says was done; null for one that stands for nothing by itself (a new folder). */
function actOf(doc: Doc, e: Event & { node: number }): { kind: Change['kind']; act: Act } | null {
  const text = e.text.slice(SIGNED.length)
  const node = byId(doc, e.node)!
  if (text.startsWith('created folder ')) return null
  if (text.startsWith('created "')) return { kind: 'added', act: { do: 'add', rows: [node.id] } }
  const sub = /^added subtask "([\s\S]*)"(?: \(done\))?$/.exec(text)
  if (sub) return { kind: 'added', act: { do: 'add', rows: insideNamed(doc, node.id, sub[1]).slice(-1).map((n) => n.id) } }
  const tick = /^ticked "([\s\S]*)"(?: \(was ([^)]*)\))?$/.exec(text)
  if (tick) {
    const rows = insideNamed(doc, node.id, tick[1])
    return { kind: 'ticked', act: { do: 'tick', row: (rows.find((n) => n.status === 'done') ?? rows[0])?.id ?? -1, was: LANES.get(tick[2]) ?? 'pending' } }
  }
  const lane = /^moved to ([^(]*?)(?: \(was ([^)]*)\))?$/.exec(text)
  const to = lane && LANES.get(lane[1])
  if (to) return { kind: to === 'done' ? 'ticked' : 'changed', act: { do: 'lane', row: node.id, to, was: LANES.get(lane[2]) ?? 'pending' } }
  const field = (['due', 'start', 'next', 'leftOff'] as const).find((f) => FIELD_LINE[f].test(text) && (f !== 'due' || e.kind === 'due'))
  if (field) {
    const said = text.replace(FIELD_LINE[field], '')
    // Told from what the row says now: a next step may have "(was" in it itself.
    const now = node[field]?.trim() ?? ''
    if (said === now) return { kind: 'changed', act: { do: 'field', row: node.id, field, value: said, was: '' } }
    if (said === now + IN_PLACE) return { kind: 'changed', act: { do: 'field', row: node.id, field, value: now, was: null } }
    if (now && said.startsWith(`${now} (was `)) return { kind: 'changed', act: { do: 'field', row: node.id, field, value: now, was: said.slice(now.length + 6, -1) } }
    // It says something else by now, or will once a later change is taken back.
    const before = / \(was ([\s\S]*)\)$/.exec(said)
    const value = before ? said.slice(0, before.index) : said.endsWith(IN_PLACE) ? said.slice(0, -IN_PLACE.length) : said
    return { kind: 'changed', act: { do: 'field', row: node.id, field, value, was: before ? before[1] : said.endsWith(IN_PLACE) ? null : '' } }
  }
  const long = /^wrote the (description|prompt)( \(in place of an earlier one\))?$/.exec(text)
  if (long) {
    const which = long[1] === 'prompt' ? 'prompt' : 'body'
    return { kind: 'changed', act: { do: 'field', row: node.id, field: which, value: node[which]?.trim() ?? '', was: long[2] ? null : '' } }
  }
  const cleared = CLEARED.get(/^cleared the ([\s\S]*)$/.exec(text)?.[1] ?? '')
  if (cleared) return { kind: 'changed', act: { do: 'field', row: node.id, field: cleared, value: '', was: null } }
  return { kind: 'changed', act: { do: 'note' } }
}

/** What Claude did that `seen` does not hold, oldest first. */
export function sinceSeen(doc: Doc, seen: ReadonlySet<string>): Change[] {
  return changesWhere(doc, (mark) => !seen.has(mark))
}

export function changesWhere(doc: Doc, want: (mark: string) => boolean): Change[] {
  const back = new Set(doc.events.filter((e) => e.text.startsWith(TOOK_BACK)).map((e) => `${e.node}|${e.text.slice(TOOK_BACK.length)}`))
  const out: Change[] = []
  /** The line a later one of the same push belongs to: a new task's own subtasks and dates, or subtasks added together. */
  const open = new Map<string, Change>()
  for (const e of doc.events) {
    const row = isClaudes(e) && e.node !== undefined ? byId(doc, e.node) : undefined
    if (!row || !want(eventMark(e)) || back.has(`${e.node}|${e.text.slice(SIGNED.length)}`)) continue
    const event = e as Event & { node: number }
    const key = `${e.node}|${e.at}`
    const made = open.get(key)
    const whole = made?.act.do === 'add' && made.act.rows.includes(event.node)
    if (whole) {
      made.lines = [...made.lines, e]
      continue
    }
    const read = actOf(doc, event)
    if (!read) continue
    if (read.act.do === 'add' && made?.act.do === 'add') {
      made.act = { do: 'add', rows: [...new Set([...made.act.rows, ...read.act.rows])] }
      made.lines = [...made.lines, e]
      continue
    }
    const change: Change = { id: eventMark(e), kind: read.kind, at: e.at, folder: titleOf(projectOf(doc, event.node)), node: event.node, name: titleOf(row), act: read.act, lines: [e] }
    out.push(change)
    if (read.act.do === 'add') open.set(key, change)
  }
  const textOf = new Map(doc.notes.map((n) => [n.id, n.text]))
  for (const ask of asksOf(doc)) {
    const id = waitMark(ask.id, textOf.get(ask.id)!)
    if (want(id)) out.push({ id, kind: 'waiting', at: 0, folder: titleOf(projectOf(doc, ask.node)), node: ask.node, name: ask.title.trim() || '_', act: { do: 'ask', ask }, lines: [] })
  }
  for (const proposal of proposalsOf(doc)) {
    const id = waitMark(proposal.id, textOf.get(proposal.id)!)
    if (want(id)) out.push({ id, kind: 'waiting', at: 0, folder: proposal.folder, node: null, name: proposal.tasks.length === 1 ? proposal.tasks[0].title : `${proposal.tasks.length} tasks`, act: { do: 'proposal', proposal }, lines: [] })
  }
  return out
}

/** The changes under their folders, in the order each folder first comes up. */
export function byFolder(changes: readonly Change[]): { folder: string; changes: Change[] }[] {
  const out = new Map<string, Change[]>()
  for (const c of changes) out.set(c.folder, [...(out.get(c.folder) ?? []), c])
  return [...out].map(([folder, list]) => ({ folder, changes: list }))
}

/* ------------------------------------------------------------- taking back */

export type TookBack = { doc: Doc; no?: undefined } | { doc?: undefined; no: string }

/** VOICE `take-back-no`. */
const NO = {
  waits: 'it waits for your yes: y or n',
  gone: 'it is not there any more',
  yours: 'you have worked on it since',
  later: 'claude did more to it since. take that back first',
  changed: 'it says something else now',
  before: 'what it said before is only in snapshots',
}

/** Has anyone been at these rows since `at`: 'yours', 'later' (Claude), or null. `own`: the lines the change itself stands for. */
function touchedSince(doc: Doc, rows: ReadonlySet<number>, at: number, own: readonly Event[]): 'yours' | 'later' | null {
  const mine = new Set(own.map(sameLine))
  const lines = doc.events.filter((e) => e.node !== undefined && rows.has(e.node) && e.at >= at && !mine.has(sameLine(e)) && !e.text.startsWith(TOOK_BACK))
  const back = new Set(doc.events.filter((e) => e.text.startsWith(TOOK_BACK)).map((e) => `${e.node}|${e.text.slice(TOOK_BACK.length)}`))
  if (lines.some((e) => !isClaudes(e))) return 'yours'
  return lines.some((e) => !back.has(`${e.node}|${e.text.slice(SIGNED.length)}`)) ? 'later' : null
}

/** The board with that one thing of Claude's undone, or why it cannot be. */
export function takeBack(doc: Doc, c: Change, at: number): TookBack {
  const { act } = c
  const told = (next: Doc) => c.lines.reduce((d, e) => logEvent(d, 'restored', TOOK_BACK + e.text.slice(SIGNED.length), byId(d, e.node) ? e.node : undefined, at), next)
  switch (act.do) {
    case 'ask':
    case 'proposal':
      return { no: NO.waits }
    case 'note': {
      const gone = sameLine(c.lines[0])
      return doc.events.some((e) => sameLine(e) === gone) ? { doc: sanitizeDoc({ ...doc, events: doc.events.filter((e) => sameLine(e) !== gone) }) } : { no: NO.gone }
    }
    case 'add': {
      const rows = act.rows.filter((id) => byId(doc, id))
      if (!rows.length) return { no: NO.gone }
      const all = new Set(rows.flatMap((id) => subtreeIds(doc, id)))
      const nodes = [...all].map((id) => byId(doc, id)!)
      if (nodes.some((n) => n.by !== 'claude' || n.spent || n.tonight)) return { no: NO.yours }
      const whole = c.node !== null && all.has(c.node)
      const since = whole ? touchedSince(doc, all, c.at, c.lines) : null
      if (since) return { no: NO[since] }
      // A subtask Claude added earlier and ticked since: that is a later thing, with its own line.
      if (!whole && nodes.some((n) => (n.touched ?? 0) > c.at)) return { no: NO.later }
      const folder = projectOf(doc, rows[0])
      let next = told(removeRows(doc, rows, at, (n) => `took back “${titleOf(n)}”`))
      // A folder made for it and empty again goes too.
      const left = folder && byId(next, folder.id)
      if (left && left.by === 'claude' && !next.nodes.some((n) => n.parent === left.id)) next = removeRows(next, [left.id], at, (n) => `took back ${titleOf(n)}/`)
      return { doc: next }
    }
    case 'tick':
    case 'lane': {
      const row = byId(doc, act.row)
      if (!row) return { no: NO.gone }
      if (row.status !== (act.do === 'tick' ? 'done' : act.to)) return { no: NO.changed }
      return { doc: told(updateNode(setStatus(doc, row.id, act.was), row.id, { touched: at })) }
    }
    case 'field': {
      const row = byId(doc, act.row)
      if (!row) return { no: NO.gone }
      if ((row[act.field]?.trim() ?? '') !== act.value) return { no: NO.changed }
      if (act.was === null) return { no: NO.before }
      const next = updateNode(doc, row.id, { [act.field]: act.was, touched: at })
      // The value is turned down, as a no in inbox/ is: Claude does not put it straight back. What stood before is Claude's own again.
      const about = { row: row.id }
      const notes = remember(remember([...next.notes], 'no', about, act.field, [markOf(act.value)]), 'wrote', about, act.field, act.was ? [markOf(act.was)] : [])
      return { doc: told({ ...next, notes }) }
    }
  }
}

/** All of them, the newest first, as far as each can be. */
export function takeAllBack(doc: Doc, changes: readonly Change[], at: number): { doc: Doc; back: number; left: { change: Change; no: string }[] } {
  const left: { change: Change; no: string }[] = []
  let next = doc
  let back = 0
  for (const c of [...changes].reverse()) {
    if (c.kind === 'waiting') continue
    const r = takeBack(next, c, at)
    if (r.doc) {
      next = r.doc
      back += 1
    } else left.push({ change: c, no: r.no })
  }
  return { doc: next, back, left }
}

