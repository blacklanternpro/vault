import { describe, expect, it } from 'vitest'
import { sanitizeDoc } from './doc'
import { readLine } from './prompt'
import { seedDoc } from './seed'
import type { Doc } from './types'

const harbour = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      { id: 2, title: 'NAV RESTRUCTURE', status: 'pending', parent: 1 },
      { id: 3, title: 'hero image', status: 'pending', parent: 1 },
      { id: 4, title: 'hero copy', status: 'active', parent: 1 },
    ],
    notes: [],
  })
const NOW = new Date(2026, 11, 10)

describe('readLine', () => {
  it('empty line', () => {
    expect(readLine('', { doc: seedDoc(), cwd: null })).toEqual({ kind: 'empty' })
    expect(readLine('   ', { doc: seedDoc(), cwd: null })).toEqual({ kind: 'empty' })
  })
  it('words that match rows are a filter', () => {
    expect(readLine('hero', { doc: harbour(), cwd: null })).toEqual({ kind: 'filter', hits: 2, hint: '2 match · esc clears' })
  })
  it('no match at ~ offers the create line in unsorted/, made or not', () => {
    expect(readLine('CALL THE BANK', { doc: harbour(), cwd: null })).toEqual({ kind: 'create', parent: null, text: 'CALL THE BANK', hint: '⏎ touch unsorted/CALL THE BANK' })
  })
  it('a leading folder/ is where the create line puts it, in a folder or at ~', () => {
    const doc = sanitizeDoc({ ...harbour(), nodes: [...harbour().nodes, { id: 9, title: 'Kiln', status: 'none', parent: null }] })
    const said = { kind: 'create', text: 'kiln/ zzz !fri', hint: '⏎ touch Kiln/zzz !fri' }
    expect(readLine('kiln/ zzz !fri', { doc, cwd: null })).toEqual({ ...said, parent: null })
    expect(readLine('kiln/ zzz !fri', { doc, cwd: 1 })).toEqual({ ...said, parent: 1 })
    expect(readLine('fix a/b test', { doc, cwd: null })).toMatchObject({ kind: 'create', hint: '⏎ touch unsorted/fix a/b test' })
    // The folder alone names no task: nothing to make.
    expect(readLine('kiln/ ', { doc, cwd: null })).toEqual({ kind: 'filter', hits: 0, hint: 'no match.' })
  })
  it('no match inside a folder offers the create line, with the folder and the name as typed', () => {
    expect(readLine('zzz', { doc: harbour(), cwd: 1 })).toEqual({ kind: 'create', parent: 1, text: 'zzz', hint: '⏎ touch harbour/zzz' })
  })
  it('the create line keeps apostrophes, quotes and slashes: it is never re-read as a command', () => {
    for (const text of ["zzq it's here", 'zzq "hero" copy', 'zzq a/b test']) {
      expect(readLine(text, { doc: harbour(), cwd: 1 })).toEqual({ kind: 'create', parent: 1, text, hint: `⏎ touch harbour/${text}` })
    }
  })
  it('a command says what it will print: the shell\'s own words, or the preview\'s for a board change', () => {
    expect(readLine('pwd', { doc: seedDoc(), cwd: 1 })).toEqual({ kind: 'command', ok: true, hint: '⏎ ~/homepage' })
    // Without a preview (the home passes the registry's, src/home/commands.ts) the hint echoes the line.
    expect(readLine('mv nav a', { doc: seedDoc(), cwd: null, now: NOW })).toEqual({ kind: 'command', ok: true, hint: '⏎ mv nav a' })
    const preview = () => ({ ok: false, text: 'refused.' })
    expect(readLine('mv nav a', { doc: seedDoc(), cwd: null, now: NOW, preview })).toEqual({ kind: 'command', ok: false, hint: 'refused.' })
    expect(readLine('mv nav a', { doc: seedDoc(), cwd: null, now: NOW, preview: () => ({ ok: true, text: 'NAV → ACTIVE' }) })).toEqual({ kind: 'command', ok: true, hint: '⏎ NAV → ACTIVE' })
  })
  it('a search that starts with export, import or settings stays a search', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'crm', status: 'none', parent: null },
        { id: 2, title: 'import contacts', status: 'pending', parent: 1 },
        { id: 3, title: 'export report', status: 'pending', parent: 1 },
        { id: 4, title: 'settings page', status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    const read = (line: string, d: Doc = doc) => readLine(line, { doc: d, cwd: null, home: true, preview: () => ({ ok: true, text: '' }) })
    expect(read('import contacts')).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    expect(read('export report')).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    expect(read('settings page')).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    // The verb alone still runs: forced here, bare where it matches nothing.
    expect(read(':import')).toEqual({ kind: 'command', ok: true, hint: '⏎ import' })
    expect(read('import', seedDoc())).toEqual({ kind: 'command', ok: true, hint: '⏎ import' })
    // Words that match nothing: refused, never run.
    expect(read('import zzq', seedDoc())).toEqual({ kind: 'command', ok: false, hint: 'import takes no words' })
    expect(read(':import contacts')).toEqual({ kind: 'command', ok: false, hint: 'import takes no words' })
  })
  it('restore with words that are not a number stays a search when they match rows', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'site', status: 'none', parent: null },
        { id: 2, title: 'restore old hero', status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    const read = (line: string, d: Doc = doc) => readLine(line, { doc: d, cwd: null, home: true, preview: () => ({ ok: true, text: '' }) })
    expect(read('restore old')).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    expect(read('restore zzq', seedDoc())).toEqual({ kind: 'command', ok: false, hint: 'restore N — or restore mine' })
    expect(read('restore 2', seedDoc())).toMatchObject({ kind: 'command', ok: true })
  })
  it('a call with nothing to say previews as the line itself', () => {
    expect(readLine('export', { doc: seedDoc(), cwd: null, home: true, preview: () => ({ ok: true, text: '' }) })).toEqual({ kind: 'command', ok: true, hint: '⏎ export' })
    expect(readLine(':import', { doc: seedDoc(), cwd: null, home: true, preview: () => ({ ok: true, text: '' }) })).toEqual({ kind: 'command', ok: true, hint: '⏎ import' })
  })
  it('a refused command shows the refusal', () => {
    const r = readLine('mv navx a', { doc: seedDoc(), cwd: null })
    expect(r).toMatchObject({ kind: 'command', ok: false })
    expect(r.kind === 'command' && r.hint).toMatch(/no such path: navx/)
  })
  it('a bare verb that matches nothing is a command, dry-run like any other', () => {
    expect(readLine('mv', { doc: harbour(), cwd: null })).toMatchObject({ kind: 'command', ok: false })
    expect(readLine('pwd', { doc: harbour(), cwd: 1 })).toEqual({ kind: 'command', ok: true, hint: '⏎ ~/harbour' })
  })
  it('a bare verb inside a folder is still the verb, never a task by that name', () => {
    const r = readLine('mv', { doc: harbour(), cwd: 1 })
    expect(r.kind).toBe('command')
    expect(readLine('pwd', { doc: harbour(), cwd: 1 }).kind).toBe('command')
  })
  it('words that are not a verb: the create line, in the folder or in unsorted/', () => {
    expect(readLine('frobnicate x', { doc: harbour(), cwd: 1 }).kind).toBe('create')
    expect(readLine('frobnicate x', { doc: harbour(), cwd: null })).toEqual({ kind: 'create', parent: null, text: 'frobnicate x', hint: '⏎ touch unsorted/frobnicate x' })
  })
  it('hits win: a bare verb that matches a row keeps filtering', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'harbour', status: 'none', parent: null },
        { id: 2, title: 'undo the latch', status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    expect(readLine('undo', { doc, cwd: null })).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    expect(readLine('undo', { doc, cwd: 1 }).kind).toBe('filter')
    expect(readLine('redo', { doc, cwd: 1 }).kind).toBe('command')
  })
  it('a verb and a space: a command when its dry run succeeds or nothing matches; a filter when it fails and words match', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'harbour', status: 'none', parent: null },
        { id: 2, title: 'next steps for the deck', status: 'pending', parent: 1 },
        { id: 3, title: 'due diligence', status: 'pending', parent: 1 },
        { id: 4, title: 'open issues list', status: 'pending', parent: 1 },
        { id: 5, title: 'NAV RESTRUCTURE', status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    for (const line of ['next steps', 'due diligence']) expect(readLine(line, { doc, cwd: null, now: NOW }), line).toMatchObject({ kind: 'filter', hits: 1 })
    // A dry run that succeeds runs, hits or not.
    expect(readLine('done nav', { doc, cwd: null, now: NOW })).toMatchObject({ kind: 'command', ok: true })
    // `open issues` finds "open issues list" by its loose name, so it opens it: the ruling is the dry run.
    expect(readLine('open issues', { doc, cwd: null, now: NOW })).toMatchObject({ kind: 'command', ok: true, hint: '⏎ opened open issues list' })
    // Refused and nothing matches: the refusal shows, to be fixed.
    expect(readLine('mv zzq a', { doc, cwd: null, now: NOW })).toMatchObject({ kind: 'command', ok: false })
    // `:` or `>` always forces the command, refusal and all.
    expect(readLine(':next steps', { doc, cwd: null, now: NOW })).toMatchObject({ kind: 'command', ok: false })
    expect(readLine('> due diligence', { doc, cwd: null, now: NOW })).toMatchObject({ kind: 'command', ok: false })
  })
  it('a leading > or : is a command', () => {
    expect(readLine('> pwd', { doc: seedDoc(), cwd: null })).toMatchObject({ kind: 'command', ok: true, hint: '⏎ ~' })
    expect(readLine(':pwd', { doc: seedDoc(), cwd: null }).kind).toBe('command')
  })

  it('time and review: a line that matches rows stays a filter when the verb would refuse it', () => {
    const doc = sanitizeDoc({ nodes: [{ id: 1, title: 'time sheet design', status: 'none', parent: null }], notes: [] })
    expect(readLine('time sheet design', { doc, cwd: null })).toMatchObject({ kind: 'filter', hits: 1 })
    expect(readLine('review the week', { doc: seedDoc(), cwd: null })).toEqual({ kind: 'command', ok: false, hint: 'review takes no words' })
    expect(readLine('time 13', { doc: seedDoc(), cwd: null })).toEqual({ kind: 'command', ok: false, hint: 'not a month. try nov, 2026-11' })
    expect(readLine('time nov', { doc: seedDoc(), cwd: null })).toMatchObject({ kind: 'command', ok: true })
  })
})
