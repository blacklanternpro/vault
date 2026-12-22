import { describe, expect, it } from 'vitest'
import { byId, childrenOf, sanitizeDoc } from './doc'
import { addDraft, parseTree } from './draft'
import { NOTE_NAME, fileNote, noteRow, plainNotes } from './note'
import { seedDoc } from './seed'
import type { Note } from './types'

const noted = (...notes: Note[]) => sanitizeDoc({ ...seedDoc(), notes })
const note = (id: string, text: string): Note => ({ id, date: '09.09.26', text })

describe('plainNotes', () => {
  it('only what Jake wrote: no draft, ask, proposal or memory, and nothing blank', () => {
    const doc = addDraft(noted(note('n1', 'call petra'), note('ask-2-due', 'due: 2026-12-30'), note('push-1', '{}'), note('wrote-2', 'due:x'), note('no-/kiln', 'tree:x'), note('n2', ' \n'), note('seed-note', 'old')), parseTree('a\nb')!).doc
    expect(plainNotes(doc).map((n) => n.id)).toEqual(['n1', 'seed-note'])
  })
})

describe('noteRow keeps every word', () => {
  it('one short line is the name; more lines are the description', () => {
    expect(noteRow('  call petra ')).toEqual({ title: 'call petra' })
    expect(noteRow('call petra\r\n\r\nabout the "kiln"\n  twice')).toEqual({ title: 'call petra', body: 'about the "kiln"\n  twice' })
  })
  it('a long first line is cut at a word, and the whole note is the description', () => {
    const long = `${'word '.repeat(40)}end\nand more`
    const row = noteRow(long)
    expect(row.title).toMatch(/^(word )*word…$/)
    expect(row.title.length).toBeLessThanOrEqual(NOTE_NAME + 1)
    expect(row.body).toBe(long)
    expect(noteRow('x'.repeat(300))).toEqual({ title: `${'x'.repeat(NOTE_NAME)}…`, body: 'x'.repeat(300) })
    expect(noteRow(`${'x'.repeat(NOTE_NAME - 1)}🔥🔥`).title).toBe(`${'x'.repeat(NOTE_NAME - 1)}…`)
  })
  it('a sigil or a tick in it is only text', () => {
    expect(noteRow('[x] ship !fri ^urgent > next')).toEqual({ title: '[x] ship !fri ^urgent > next' })
  })
})

describe('fileNote', () => {
  const doc = noted(note('n1', 'call petra\nabout the kiln'), note('n2', 'other'))
  it('a task in a folder, a subtask in a task; the note goes', () => {
    const task = fileNote(doc, 'n1', 9)
    expect(byId(task.doc, task.id)).toMatchObject({ title: 'call petra', body: 'about the kiln', status: 'pending', parent: 9 })
    expect(childrenOf(task.doc, 9).at(-1)!.id).toBe(task.id)
    expect(task.doc.notes.map((n) => n.id)).toEqual(['n2'])
    const sub = fileNote(doc, 'n1', 8)
    expect(byId(sub.doc, sub.id)).toMatchObject({ title: 'call petra', body: 'about the kiln', parent: 8 })
  })
  it('gone, or nowhere to go: nothing changes', () => {
    expect(fileNote(doc, 'nope', 9)).toEqual({ doc, id: null })
    expect(fileNote(doc, 'n1', 999)).toEqual({ doc, id: null })
  })
})
