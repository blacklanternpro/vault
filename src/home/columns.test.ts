import { describe, expect, it } from 'vitest'
import type { Doc, Node } from '../model/types'
import { columnsOf, wordsOf } from './columns'

const NOW = new Date('2026-12-22T00:00:00')
const TODAY = '2026-12-22'
const folder = (id: number, title: string, more: Partial<Node> = {}): Node => ({ id, title, status: 'none', parent: null, ...more })
const task = (id: number, parent: number, title: string, more: Partial<Node> = {}): Node => ({ id, title, status: 'pending', parent, ...more })
const docOf = (...nodes: Node[]): Doc => ({ nodes, notes: [], events: [] })
const cols = (doc: Doc, more: { folded?: Set<number>; dusted?: boolean; clocked?: number | null } = {}) =>
  columnsOf(doc, { folded: more.folded ?? new Set(), dusted: more.dusted ?? false, clocked: more.clocked ?? null, now: NOW, today: TODAY })

describe('wordsOf', () => {
  it('says the small words after a name, urgent and late apart from the quiet ones', () => {
    const doc = docOf(folder(1, 'kiln'), task(2, 1, 'FIRE', { due: '2026-12-20', urgent: true }), task(3, 2, 'a'), task(4, 2, 'b', { status: 'done' }))
    expect(wordsOf(doc, doc.nodes[1], NOW, TODAY)).toEqual({ status: ['pending', 'quiet'], meta: '1/2', urgent: true, wait: '', late: '2d late' })
    expect(wordsOf(doc, doc.nodes[0], NOW, TODAY)).toEqual({ status: undefined, meta: '', urgent: false, wait: '', late: '' })
  })
  it('a due day still to come is quiet, and so is a wait', () => {
    const doc = docOf(folder(1, 'kiln'), task(2, 1, 'FIRE', { due: '2026-12-23', start: '2026-12-23' }))
    expect(wordsOf(doc, doc.nodes[1], NOW, TODAY)).toMatchObject({ meta: '!tmrw', wait: 'waits till tmrw', late: '' })
  })
})

describe('columnsOf: the columns in characters', () => {
  /** A task of `n` characters, `pending` after it (8 more). */
  const long = (n: number) => 'X'.repeat(n)

  it('the longest folder with its slash, and two more for a mark', () => {
    expect(cols(docOf(folder(1, 'kiln'), folder(2, 'harbour-sites'))).folder).toBe(14)
    expect(cols(docOf(folder(1, 'kiln'), folder(2, 'harbour-sites', { by: 'claude' }))).folder).toBe(16)
  })
  it('the longest task with every word after it', () => {
    const doc = docOf(folder(1, 'kiln'), task(2, 1, long(24), { due: '2026-12-20', urgent: true, by: 'claude' }))
    expect(cols(doc).task).toBe(24 + ' pending ^ 2d late ←'.length)
    // The clock's dot and time, on its own row.
    expect(cols(doc, { clocked: 2 }).task).toBe(24 + ' ●_0:00:00 pending ^ 2d late ←'.length)
  })
  it('counts only what is on screen: not a folded folder, not what was dusted', () => {
    const doc = docOf(folder(1, 'kiln'), task(2, 1, long(32)), task(3, 1, long(40), { status: 'dusted' }))
    expect(cols(doc).task).toBe(40)
    expect(cols(doc, { dusted: true }).task).toBe(47)
    expect(cols(doc, { folded: new Set([1]) }).task).toBe(36)
  })
  it('a wide character takes two', () => {
    expect(cols(docOf(folder(1, '短い名前短い名前'))).folder).toBe(17)
    expect(cols(docOf(folder(1, `garden-shed-${'🚀'}`))).folder).toBe(15)
  })
  it('stops at the widths the columns are held to, so a longer name moves nothing', () => {
    const wide = docOf(folder(1, long(80)), task(2, 1, long(80)))
    const wider = docOf(folder(1, long(90)), task(2, 1, long(90)))
    expect(cols(wide)).toEqual(cols(wider))
    expect(cols(docOf(folder(1, 'a'), task(2, 1, 'b')))).toEqual(cols(docOf()))
  })
})
