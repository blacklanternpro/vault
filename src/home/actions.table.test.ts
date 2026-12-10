import { describe, expect, it } from 'vitest'
import { HOME_VERBS } from '../model/shell'
import { ACTIONS, LATER } from './actions'
import text from '../../docs/ACTIONS.md?raw'
import voice from '../../docs/VOICE.md?raw'
import handoff from '../../docs/HANDOFF.md?raw'

/*
 * docs/ACTIONS.md holds exactly one markdown table with a fixed header; this
 * test reads it the way that file's "How to read the table" says, and holds
 * the registry to it.
 */

const HEADER = ['id', 'verb', 'kind', 'mouse', 'key', 'focus', 'command', 'phase', 'today', 'undo', 'notes']

type Row = Record<(typeof HEADER)[number], string>

/** A table line split on unescaped pipes, outer pipes dropped, cells trimmed. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim())
}

function readTable(): Row[] {
  const lines = text.split('\n')
  const starts = lines.flatMap((l, i) => (l.trim().startsWith('| id |') ? [i] : []))
  expect(starts, 'exactly one table').toHaveLength(1)
  const at = starts[0]
  expect(cells(lines[at])).toEqual(HEADER)
  expect(lines[at + 1]).toMatch(/^\|( --- \|)+$/)
  const rows: Row[] = []
  for (let i = at + 2; i < lines.length && lines[i].trim().startsWith('|'); i += 1) {
    const c = cells(lines[i])
    expect(c, lines[i]).toHaveLength(HEADER.length)
    rows.push(Object.fromEntries(HEADER.map((h, j) => [h, c[j]])) as Row)
  }
  return rows
}

/** The key cell: alternatives split on ` · `; in each, the first backticked token is the key. */
function keysOf(cell: string): string[] {
  return cell.split(' · ').flatMap((alt) => {
    const m = /`([^`]+)`/.exec(alt)
    return m ? [m[1]] : []
  })
}

const present = (cell: string) => cell !== '' && cell !== '—' && cell !== '-'

const rows = readTable()
const byId = new Map(rows.map((r) => [r.id, r]))

describe('docs/ACTIONS.md', () => {
  it('has one row per id', () => {
    expect(byId.size).toBe(rows.length)
    for (const r of rows) expect(r.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it('(a) an action has mouse, key and command; an entry has mouse and key', () => {
    for (const r of rows) {
      expect(['action', 'entry'], r.id).toContain(r.kind)
      expect(present(r.mouse), `${r.id} mouse`).toBe(true)
      expect(present(r.key), `${r.id} key`).toBe(true)
      if (r.kind === 'action') expect(present(r.command), `${r.id} command`).toBe(true)
      else expect(r.command, `${r.id} command`).toBe('—')
    }
  })

  it('(b) every registry id is a row, with the row’s keys and focus', () => {
    for (const a of ACTIONS) {
      const r = byId.get(a.id)
      expect(r, a.id).toBeDefined()
      expect([...a.keys], a.id).toEqual(keysOf(r!.key))
      expect(a.focus, a.id).toBe(r!.focus)
    }
  })

  it('(c) every row up to P3 (the Wire) is in the registry or LATER, never both; LATER holds only such rows', () => {
    const now = new Set(ACTIONS.map((a) => a.id))
    const later = new Set(LATER)
    const owed = (phase: string) => phase === 'P1' || phase === 'P2' || phase === 'P3'
    for (const r of rows) {
      expect(['P1', 'P2', 'P3', 'P4'], `${r.id} phase`).toContain(r.phase)
      if (!owed(r.phase)) continue
      expect(now.has(r.id) || later.has(r.id), r.id).toBe(true)
      expect(now.has(r.id) && later.has(r.id), r.id).toBe(false)
    }
    for (const id of LATER) {
      expect(byId.has(id), id).toBe(true)
      expect(owed(byId.get(id)!.phase), `${id} is owed before P4`).toBe(true)
    }
  })

  it('(d) every registry command starts with a verb the home knows', () => {
    for (const a of ACTIONS) {
      const r = byId.get(a.id)!
      if (r.kind !== 'action') continue
      const command = /`([^`]+)`/.exec(r.command)?.[1] ?? ''
      const verb = command.split(/\s+/)[0]
      expect(HOME_VERBS as readonly string[], `${a.id}: ${command}`).toContain(verb)
    }
  })

  it('(e) pipes, ls -l and tail -f are dropped: no row, no mention; slice 2 is no longer to come', () => {
    const docs = [['ACTIONS', text], ['VOICE', voice], ['HANDOFF', handoff]] as const
    for (const id of ['pipe', 'tail-f', 'ls-l']) expect(byId.has(id), id).toBe(false)
    for (const [name, doc] of docs) expect(doc, name).not.toMatch(/tail -f|ls -l|\bpipes?\b/i)
    for (const [name, doc] of docs.slice(0, 2)) expect(doc, name).not.toMatch(/until slice 2|slice 2 adds/i)
  })

  it('(f) slice 2 is built: its actions are in the registry, and LATER holds only what waits', () => {
    expect([...LATER]).toEqual(['file-line', 'take', 'drop'])
    const built = new Set(ACTIONS.map((a) => a.id))
    for (const id of ['settings', 'export-file', 'import-file', 'snapshots', 'wire', 'restore-mine', 'mark', 'batch', 'yank', 'put', 'jump-inbox', 'paste-tree', 'file-draft', 'discard-draft', 'export-tree', 'clock', 'timesheet', 'review', 'report']) expect(built, id).toContain(id)
  })
})
