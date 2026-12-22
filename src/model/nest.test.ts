import { describe, expect, it } from 'vitest'
import { sanitizeDoc } from './doc'
import { nestOrder, pathTo } from './nest'
import type { Doc } from './types'

function world(): Doc {
  return sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      { id: 2, title: 'A', status: 'pending', parent: 1 },
      { id: 3, title: 'B', status: 'active', parent: 1 },
      { id: 4, title: 'b1', status: 'done', parent: 3 },
      { id: 5, title: 'b2', status: 'rnd', parent: 3, loose: true },
      { id: 6, title: 'ledger', status: 'none', parent: null },
      { id: 7, title: 'C', status: 'pending', parent: 6, start: '2026-12-11' },
      { id: 8, title: 'D', status: 'pending', parent: 6 },
    ],
    notes: [],
  })
}

describe('nest order', () => {
  const open = { folded: [], tucked: false, dusted: false }
  it('walks depth-first', () => {
    expect(nestOrder(world(), open)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
  it('tucked leaves out subtasks', () => {
    expect(nestOrder(world(), { ...open, tucked: true })).toEqual([1, 2, 3, 6, 7, 8])
  })
  it('skips the children of folded rows', () => {
    expect(nestOrder(world(), { ...open, folded: [1] })).toEqual([1, 6, 7, 8])
  })
  it('shows dusted rows only when asked', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'none', parent: null },
        { id: 2, title: 'old', status: 'dusted', parent: 1 },
        { id: 3, title: 'new', status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    expect(nestOrder(doc, open)).toEqual([1, 3])
    expect(nestOrder(doc, { ...open, dusted: true })).toEqual([1, 2, 3])
  })
  it('limits to keep when given', () => {
    expect(nestOrder(world(), { ...open, keep: new Set([1, 3, 4]) })).toEqual([1, 3, 4])
  })
})

describe('path to a row', () => {
  it('runs from the top down, ending with the row', () => {
    expect(pathTo(world(), 4)).toEqual([1, 3, 4])
    expect(pathTo(world(), 1)).toEqual([1])
  })
})
