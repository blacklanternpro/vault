import { describe, expect, it } from 'vitest'
import { sanitizeDoc } from './doc'
import { readLine } from './prompt'
import { runShell } from './shell'
import { seedDoc } from './seed'
import type { Doc } from './types'

const r1i = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'r1i', status: 'none', parent: null },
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
    expect(readLine('hero', { doc: r1i(), cwd: null })).toEqual({ kind: 'filter', hits: 2, hint: '2 match · esc clears' })
  })
  it('no match at ~ is a filter that says so', () => {
    expect(readLine('zzz', { doc: r1i(), cwd: null })).toEqual({ kind: 'filter', hits: 0, hint: 'no match.' })
  })
  it('no match inside a folder offers the create line; what runs is the absolute path', () => {
    expect(readLine('zzz', { doc: r1i(), cwd: 1 })).toEqual({ kind: 'create', line: 'touch ~/r1i/zzz', hint: '⏎ touch r1i/zzz' })
  })
  it('the create line lands in the folder even when a task in it starts like the folder', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'r1i', status: 'none', parent: null },
        { id: 2, title: 'r1i launch', status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    const r = readLine('zzz', { doc, cwd: 1 })
    expect(r.kind).toBe('create')
    if (r.kind !== 'create') return
    const ran = runShell(r.line, { doc, cwd: 1, now: NOW, home: true })
    expect(ran.ok).toBe(true)
    expect(ran.doc!.nodes.find((n) => n.title === 'zzz')?.parent).toBe(1)
  })
  it('a command says what it will print', () => {
    expect(readLine('mv nav a', { doc: seedDoc(), cwd: null, now: NOW })).toEqual({ kind: 'command', ok: true, hint: '⏎ NAV RESTRUCTURE → ACTIVE' })
  })
  it('a refused command shows the refusal', () => {
    const r = readLine('mv navx a', { doc: seedDoc(), cwd: null })
    expect(r).toMatchObject({ kind: 'command', ok: false })
    expect(r.kind === 'command' && r.hint).toMatch(/no such path: navx/)
  })
  it('a verb with no space yet is a filter, a leading > or : is a command', () => {
    expect(readLine('mv', { doc: seedDoc(), cwd: null }).kind).toBe('filter')
    expect(readLine('> pwd', { doc: seedDoc(), cwd: null })).toMatchObject({ kind: 'command', ok: true, hint: '⏎ ~' })
    expect(readLine(':pwd', { doc: seedDoc(), cwd: null }).kind).toBe('command')
  })
})
