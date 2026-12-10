import { describe, expect, it } from 'vitest'
import { sanitizeDoc } from './doc'
import { doneToday, laneCount, laneGroups, pile, pulledFrom } from './board'
import type { Doc } from './types'

const today = '2026-12-10'
const tomorrow = '2026-12-11'

function world(): Doc {
  return sanitizeDoc({
    nodes: [
      { id: 1, title: 'r1i', status: 'none', parent: null },
      { id: 2, title: 'A', status: 'pending', parent: 1 },
      { id: 3, title: 'B', status: 'active', parent: 1 },
      { id: 4, title: 'b1', status: 'done', parent: 3 },
      { id: 5, title: 'b2', status: 'rnd', parent: 3, loose: true },
      { id: 6, title: 'estate-os', status: 'none', parent: null },
      { id: 7, title: 'C', status: 'pending', parent: 6, start: tomorrow },
      { id: 8, title: 'D', status: 'pending', parent: 6 },
    ],
    notes: [],
  })
}
const titles = (ns: { title: string }[]) => ns.map((n) => n.title)

describe('lane groups', () => {
  it('groups cards by project in directory order and leaves out waiting rows', () => {
    const g = laneGroups(world(), 'pending', null, today)
    expect(g.map((x) => x.project.title)).toEqual(['r1i', 'estate-os'])
    expect(g.map((x) => titles(x.cards))).toEqual([['A'], ['D']])
  })
  it('honours project focus', () => {
    const g = laneGroups(world(), 'pending', 6, today)
    expect(g.map((x) => titles(x.cards))).toEqual([['D']])
  })
  it('puts loose subtasks in their own lane', () => {
    const doc = world()
    expect(titles(laneGroups(doc, 'rnd', null, today)[0].cards)).toContain('b2')
    expect(titles(pulledFrom(doc, 3))).toEqual(['b2'])
    expect(pulledFrom(doc, 2)).toEqual([])
  })
  it('counts the cards shown', () => {
    expect(laneCount(world(), 'pending', null, today)).toBe(2)
    expect(laneCount(world(), 'pending', 6, today)).toBe(1)
    expect(laneCount(world(), 'dusted', null, today)).toBe(0)
  })
})

describe('piles', () => {
  it('shows the lifted card, else the first', () => {
    const doc = world()
    const d = doc.nodes.find((n) => n.title === 'D')!
    expect(pile(doc, 'pending', null, today, d.id)).toEqual({ top: d, under: 1 })
    expect(pile(doc, 'pending', null, today, null).top?.title).toBe('A')
    expect(pile(doc, 'pending', null, today, null).under).toBe(1)
    expect(pile(doc, 'pending', null, today, 3).top?.title).toBe('A')
  })
  it('is empty for an empty lane', () => {
    expect(pile(world(), 'dusted', null, today, null)).toEqual({ top: null, under: 0 })
  })
})

describe('done today', () => {
  it('counts cards finished since local midnight', () => {
    const now = new Date(2026, 11, 10, 15, 0, 0).getTime()
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'none', parent: null },
        { id: 2, title: 'x', status: 'done', parent: 1, touched: new Date(2026, 11, 10, 0, 0, 1).getTime() },
        { id: 3, title: 'y', status: 'done', parent: 1, touched: new Date(2026, 11, 9, 23, 59, 59).getTime() },
        { id: 4, title: 'z', status: 'active', parent: 1, touched: now },
      ],
      notes: [],
    })
    expect(doneToday(doc, now)).toBe(1)
  })
})
