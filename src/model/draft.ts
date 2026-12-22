import { addTrees, byId, removeNote, tapeDate, type Seed } from './doc.js'
import type { Doc, Note } from './types.js'

/*
 * The drop: a tree that arrived (pasted) and waits in inbox/ as a draft until
 * it is filed under a folder or dropped. A draft is flat lines with a level
 * each: level 0 lines become tasks, deeper lines their subtasks.
 *
 * A draft lives as a note (`doc.notes`) whose id starts `draft-` and whose
 * text is the draft as tree text (`name/`, then each line two spaces a level
 * deeper, `[x]` or `[ ]` when it had a tick). No new field in the save file:
 * the helper and /classic/ carry it untouched, and pasting, dropping and
 * filing one are ordinary undo steps.
 *
 * Pasted text is data: it is only ever read into names. Nothing in it runs.
 */

/** The most lines a draft keeps; the rest are cut, and the paste says how many. */
export const DRAFT_MAX = 500

export type DraftLine = { level: number; text: string; done?: boolean }
/** `cut`: the lines left off past DRAFT_MAX. */
export type Draft = { name: string; lines: DraftLine[]; cut: number }

/** A draft with no one root folder `name/` to name it. VOICE `untitled`. */
const UNTITLED = 'untitled'
/**
 * A `tree` branch and the stem columns before it: `├── `, `│   └── `, and the
 * ASCII shapes `|-- `, `` `-- ``, `\-- `, `+-- `, `|   |-- `. An ASCII `|` is a
 * stem column only before such a branch; on any other line `|`, `` ` `` and
 * `\` are the name's own.
 */
const BRANCH = /^(?:[ \t]|[│┆╌]|\|(?=[ \t]))*(?:[├└][─-]+|[|`\\+][─-]{2,})[ \t]*/
/** Indent without a branch: spaces, and box-drawing stems (never typed in a name). */
const INDENT = /^[\s│├└─┆╌]*/
/** A bullet is a mark and a space: `- x`, `* x`, `1. x`. `-r flag` and `--force` are names. */
const BULLET = /^(?:[-*+•]|\d+[.)])\s+/
const TICK = /^\[([ xX]?)\]\s*/

/** A line's tick read off its front: `[x]` done, `[ ]` open, none undefined. */
function tickOf(body: string): { text: string; done?: boolean } {
  const tick = body.match(TICK)
  if (!tick) return { text: body }
  return { text: body.slice(tick[0].length), done: tick[1].toLowerCase() === 'x' }
}

const line = (level: number, text: string, done?: boolean): DraftLine => (done === undefined ? { level, text } : { level, text, done })

/**
 * Reads an indented list, a markdown checklist or `tree` output (what
 * `export --tree` prints). Blank lines are skipped; tabs are two spaces; a
 * line is never more than one level deeper than the one above. A single top
 * line ending in `/` that holds everything names the draft, else it is
 * `untitled`. Names stay as typed. Null under two lines of text: one line is
 * not a tree. Past DRAFT_MAX lines the rest are cut.
 */
export function parseTree(text: string): Draft | null {
  const all = nonBlank(text)
  if (all.length < 2) return null
  // Only what can be kept is read (a root line and DRAFT_MAX lines); the rest is counted, never parsed.
  const raw = all.slice(0, DRAFT_MAX + 1)
  const beyond = all.length - raw.length
  const rows = raw.map((l) => {
    const expanded = l.replace(/\t/g, '  ')
    const branch = BRANCH.exec(expanded)?.[0]
    const lead = branch ?? INDENT.exec(expanded)![0]
    // `tree` prefixes count four columns a level, as `tree` prints them.
    const width = branch !== undefined || /[│├└┆]/.test(lead) ? Math.round(lead.length / 4) * 4 + 2 : lead.length
    const { text: body, done } = tickOf(expanded.slice(lead.length).trim().replace(BULLET, ''))
    return { width, text: body.trim(), done }
  })
  const widths = [...new Set(rows.map((r) => r.width))].sort((a, b) => a - b)
  const levels = rows.map((r) => widths.indexOf(r.width))
  for (let i = 0; i < levels.length; i++) levels[i] = Math.min(levels[i], i === 0 ? 0 : levels[i - 1] + 1)

  let name = UNTITLED
  let lines = rows.map((r, i) => line(levels[i], r.text, r.done))
  // One root folder (`name/`) holding everything: it names the draft.
  const roots = lines.filter((l) => l.level === 0)
  if (roots.length === 1 && roots[0].text.endsWith('/')) {
    name = roots[0].text.replace(/\/+$/, '').trim() || UNTITLED
    lines = lines.slice(1).map((l) => ({ ...l, level: Math.max(0, l.level - 1) }))
  }
  lines = lines.filter((l) => l.text)
  if (!lines.length) return null
  return { name, lines: lines.slice(0, DRAFT_MAX), cut: Math.max(0, lines.length - DRAFT_MAX) + beyond }
}

/** The text's lines that hold anything, `\r\n` and `\r` read as line ends. */
const nonBlank = (text: string): string[] => text.split(/\r\n?|\n/).filter((l) => l.trim())

/** The draft as tree text, as its note holds it: `name/`, then each line two spaces a level deeper. */
function noteText(draft: Draft): string {
  const tick = (l: DraftLine) => (l.done === true ? '[x] ' : l.done === false ? '[ ] ' : '')
  return [`${draft.name}/`, ...draft.lines.map((l) => '  '.repeat(l.level + 1) + tick(l) + l.text)].join('\n')
}

/**
 * A draft note read back. The text this module wrote reads back exactly
 * (a name that starts like a bullet or a stem stays as it was); text edited
 * elsewhere (the old board shows drafts among its notes) is read as any paste
 * is, and failing that each line is a task.
 */
export function readDraft(text: string): Draft {
  const raw = nonBlank(text)
  const [head] = raw
  // Only what can be kept is read; the rest is counted, never parsed.
  const rest = raw.slice(1, DRAFT_MAX + 1)
  const beyond = Math.max(0, raw.length - 1 - DRAFT_MAX)
  const out: DraftLine[] = []
  let ok = head !== undefined && /^\S.*\/$/.test(head) && rest.length > 0
  for (let i = 0; ok && i < rest.length; i++) {
    const spaces = /^ */.exec(rest[i])![0].length
    const level = spaces / 2 - 1
    ok = spaces % 2 === 0 && level >= 0 && level <= (i === 0 ? 0 : out[i - 1].level + 1)
    const { text: body, done } = tickOf(rest[i].slice(spaces))
    out.push(line(level, body, done))
  }
  if (ok && out.every((l) => l.text)) return { name: head.replace(/\/+$/, '').trim() || UNTITLED, lines: out, cut: beyond }
  const tree = parseTree(text)
  if (tree) return tree
  return { name: UNTITLED, lines: raw.slice(0, DRAFT_MAX).map((l) => line(0, l.trim())), cut: Math.max(0, raw.length - DRAFT_MAX) }
}

/** A note that holds a draft. */
export function isDraft(note: Note): boolean {
  return note.id.startsWith('draft-')
}

/** A fresh draft note id, never one already on the board. */
function draftId(doc: Doc): string {
  for (;;) {
    const id = `draft-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
    if (!doc.notes.some((n) => n.id === id)) return id
  }
}

/** The draft as a new note at the end of the notes; the rows are untouched. */
export function addDraft(doc: Doc, draft: Draft): { doc: Doc; id: string } {
  const id = draftId(doc)
  const notes = Object.freeze([...doc.notes, { id, date: tapeDate(), text: noteText(draft) }]) as Note[]
  return { doc: Object.freeze({ ...doc, notes }), id }
}

/** The drafts waiting, in note order. A draft read from its note has nothing cut. */
export function draftsOf(doc: Doc): Array<{ id: string; draft: Draft }> {
  return doc.notes.filter(isDraft).map((n) => ({ id: n.id, draft: readDraft(n.text) }))
}

/** What a draft's head says: its top lines are tasks. */
export function draftStats(d: Draft): { tasks: number; lines: number } {
  return { tasks: d.lines.filter((l) => l.level === 0).length, lines: d.lines.length }
}

/** The lines as rows to make: each line under the nearest line above it one level up. */
function seedsOf(lines: readonly DraftLine[]): Seed[] {
  const roots: Seed[] = []
  const stack: Seed[] = []
  for (const l of lines) {
    const seed: Seed = l.done ? { title: l.text, status: 'done' } : { title: l.text }
    const level = Math.min(l.level, stack.length)
    if (level === 0) roots.push(seed)
    else (stack[level - 1].kids ??= []).push(seed)
    stack.length = level
    stack.push(seed)
  }
  return roots
}

/**
 * Files a draft under a folder (`dest` null: a new folder named `draft.name`)
 * with one addTrees call, and removes the note: one copy of the board. `ids`
 * is every row made, top down. Same doc and [] when the draft or the folder is
 * gone, or when nothing would be made.
 */
export function fileDraft(doc: Doc, id: string, dest: number | null): { doc: Doc; ids: number[] } {
  const note = doc.notes.find((n) => n.id === id)
  if (!note || !isDraft(note) || (dest != null && !byId(doc, dest))) return { doc, ids: [] }
  const draft = readDraft(note.text)
  const seeds = seedsOf(draft.lines)
  const made = addTrees(doc, dest == null ? [{ title: draft.name, status: 'none', kids: seeds }] : seeds, dest)
  if (!made.ids.length) return { doc, ids: [] }
  return { doc: removeNote(made.doc, id), ids: made.ids }
}
