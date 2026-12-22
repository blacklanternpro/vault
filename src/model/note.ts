import { addTrees, byId, removeNote } from './doc.js'
import { isDraft } from './draft.js'
import type { Doc, Note } from './types.js'
import { isOwnNote } from './verbs.js'

/*
 * Notes Jake wrote before there was an inbox/: plain text in `doc.notes`,
 * neither a draft (draft.ts) nor one of Claude's own (verbs.ts). Each is a
 * line in inbox/ until it is filed as a row or removed. Nothing makes new ones.
 */

/** The longest name a note's first words make; a longer first line is cut there, and all of it kept in the description. */
export const NOTE_NAME = 80

const isPlain = (note: Note): boolean => !isDraft(note) && !isOwnNote(note) && note.text.trim() !== ''

/** The plain notes that say something, in note order. */
export const plainNotes = (doc: Doc): Note[] => doc.notes.filter(isPlain)

/** What a note is as a row: a short first line is the name and the rest the description; no word is lost. */
export function noteRow(text: string): { title: string; body?: string } {
  const all = text.replace(/\r\n?/g, '\n').trim()
  const end = all.indexOf('\n')
  const first = (end < 0 ? all : all.slice(0, end)).trim()
  if (first.length <= NOTE_NAME) {
    const rest = end < 0 ? '' : all.slice(end + 1).trim()
    return rest ? { title: first, body: rest } : { title: first }
  }
  const cut = first.slice(0, NOTE_NAME)
  const space = cut.lastIndexOf(' ')
  // The last whole word that fits; one long word is cut, never between the halves of an emoji.
  const name = space > 0 ? cut.slice(0, space) : cut.replace(/[\uD800-\uDBFF]$/, '')
  return { title: `${name.trimEnd()}…`, body: all }
}

/** The note as one row, last in a folder (a task) or a task (a subtask), and the note gone. Same doc and null when either is gone. */
export function fileNote(doc: Doc, id: string, dest: number): { doc: Doc; id: number | null } {
  const note = plainNotes(doc).find((n) => n.id === id)
  if (!note || !byId(doc, dest)) return { doc, id: null }
  const made = addTrees(doc, [noteRow(note.text)], dest)
  return made.ids.length ? { doc: removeNote(made.doc, id), id: made.ids[0] } : { doc, id: null }
}
