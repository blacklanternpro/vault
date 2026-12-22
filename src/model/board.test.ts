import { describe, expect, it } from 'vitest'
import { pullCard, sanitizeDoc, setStatus } from './doc'
import { allLaneGroups, doneReceipt, doneThisWeek, doneToday, lastLaneMoves, laneCount, laneGroups, pile, pulledFrom } from './board'
import { seedDoc } from './seed'
import { LANES, type Doc } from './types'

const today = '2026-12-10'
const tomorrow = '2026-12-11'

function world(): Doc {
  return sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      { id: 2, title: 'A', status: 'pending', parent: 1 },
      { id: 3, title: 'B', status: 'active', parent: 1 },
      { id: 4, title: 'b1', status: 'done', parent: 3 },
      { id: 5, title: 'b2', status: 'rnd', parent: 3, loose: true },
      { id: 6, title: 'ledger', status: 'none', parent: null },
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
    expect(g.map((x) => x.project.title)).toEqual(['harbour', 'ledger'])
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
  it('a card done yesterday and renamed today does not count; one done today does, whenever it was last touched', () => {
    const now = new Date(2026, 11, 10, 15, 0, 0).getTime()
    const yesterday = new Date(2026, 11, 9, 12, 0, 0).getTime()
    const morning = new Date(2026, 11, 10, 9, 0, 0).getTime()
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'none', parent: null },
        { id: 2, title: 'renamed', status: 'done', parent: 1, touched: now },
        { id: 3, title: 'done today', status: 'done', parent: 1, touched: morning },
        { id: 4, title: 'done, undone, done', status: 'done', parent: 1, touched: now },
      ],
      notes: [],
      events: [
        { at: yesterday, kind: 'moved', node: 2, text: '→ DONE' },
        { at: now, kind: 'renamed', node: 2, text: 'renamed from “x”' },
        { at: morning, kind: 'moved', node: 3, text: '→ DONE' },
        { at: yesterday, kind: 'moved', node: 4, text: '→ DONE' },
        { at: morning, kind: 'moved', node: 4, text: '→ DONE' },
      ],
    })
    expect(doneToday(doc, now)).toBe(2)
  })
  it('counts a card the helper finished today, even one that was done once before', () => {
    const now = new Date(2026, 11, 10, 15, 0, 0).getTime()
    const yesterday = new Date(2026, 11, 9, 12, 0, 0).getTime()
    const morning = new Date(2026, 11, 10, 9, 0, 0).getTime()
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'none', parent: null },
        { id: 2, title: 'helper finished it again', status: 'done', parent: 1, touched: morning },
        { id: 3, title: 'helper finished it yesterday, renamed today', status: 'done', parent: 1, touched: now },
        { id: 4, title: 'reopened, then done again with no trail line', status: 'done', parent: 1, touched: morning },
        { id: 5, title: 'a title that says → DONE', status: 'active', parent: 1, touched: now },
      ],
      notes: [],
      events: [
        { at: yesterday, kind: 'moved', node: 2, text: '→ DONE' },
        { at: yesterday + 1, kind: 'moved', node: 2, text: 'moved to ACTIVE (was DONE)' },
        { at: morning, kind: 'moved', node: 2, text: 'moved to DONE' },
        { at: yesterday, kind: 'moved', node: 3, text: 'moved to DONE' },
        { at: now, kind: 'renamed', node: 3, text: 'renamed from “x”' },
        { at: yesterday, kind: 'moved', node: 4, text: '→ DONE' },
        { at: yesterday + 1, kind: 'moved', node: 4, text: '→ PENDING' },
        { at: now, kind: 'moved', node: 1, text: 'docked “a title that says → DONE”' },
      ],
    })
    expect(doneToday(doc, now)).toBe(2)
  })
})

describe('doneThisWeek', () => {
  // Thursday 10 Dec 2026, 15:00. Monday is the 7th.
  const now = new Date(2026, 11, 10, 15, 0, 0).getTime()
  const at = (day: number, h: number) => new Date(2026, 11, day, h, 0, 0).getTime()
  const doc = sanitizeDoc({
    nodes: [
      { id: 1, title: 'p', status: 'none', parent: null },
      { id: 2, title: 'today, early', status: 'done', parent: 1 },
      { id: 3, title: 'today, late', status: 'done', parent: 1 },
      { id: 4, title: 'tuesday', status: 'done', parent: 1 },
      { id: 5, title: 'monday at midnight', status: 'done', parent: 1, touched: new Date(2026, 11, 7, 0, 0, 0).getTime() },
      { id: 6, title: 'last sunday', status: 'done', parent: 1, touched: new Date(2026, 11, 6, 23, 59, 59).getTime() },
      { id: 7, title: 'not done', status: 'active', parent: 1, touched: now },
      { id: 8, title: 'q', status: 'none', parent: null },
      { id: 9, title: 'other folder, today', status: 'done', parent: 8, touched: at(10, 12) },
      { id: 10, title: 'a subtask', status: 'done', parent: 9, touched: now },
      { id: 11, title: 'done with no stamp', status: 'done', parent: 8 },
    ],
    notes: [],
    events: [
      { at: at(10, 9), kind: 'moved', node: 2, text: '→ DONE' },
      { at: at(10, 14), kind: 'moved', node: 3, text: 'moved to DONE' },
      { at: at(8, 23), kind: 'moved', node: 4, text: '→ DONE' },
    ],
  })
  it('groups this week\'s done cards by day, today first, the newest first in each', () => {
    const week = doneThisWeek(doc, now)
    expect(week.map((g) => [g.ago, g.day, g.cards.map((c) => c.node.id)])).toEqual([
      [0, 4, [3, 9, 2]],
      [2, 2, [4]],
      [3, 1, [5]],
    ])
    expect(week[0].cards[0].at).toBe(at(10, 14))
  })
  it('starts on Monday at local midnight: last Sunday is out, and so is a card with no stamp or a subtask', () => {
    const ids = doneThisWeek(doc, now).flatMap((g) => g.cards.map((c) => c.node.id))
    expect(ids).not.toContain(6)
    expect(ids).not.toContain(10)
    expect(ids).not.toContain(11)
    expect(ids).not.toContain(7)
  })
  it('a folder narrows it, as it narrows the lanes; today agrees with doneToday', () => {
    expect(doneThisWeek(doc, now, 8).map((g) => g.cards.map((c) => c.node.id))).toEqual([[9]])
    expect(doneThisWeek(doc, now)[0].cards.length).toBe(doneToday(doc, now))
    // On a Monday the week is only today.
    expect(doneThisWeek(doc, new Date(2026, 11, 7, 12, 0, 0).getTime()).map((g) => g.ago)).toEqual([0])
  })
})

describe('doneReceipt', () => {
  const at = (day: number, h: number) => new Date(2026, 11, day, h, 0, 0).getTime()
  const doc = sanitizeDoc({
    nodes: [
      { id: 1, title: 'p', status: 'none', parent: null },
      { id: 2, title: 'early', status: 'done', parent: 1, due: '2026-12-12', spent: 9600 },
      { id: 3, title: 'a line', status: 'done', parent: 2 },
      { id: 4, title: 'another', status: 'pending', parent: 2 },
      { id: 5, title: 'late, no clock', status: 'done', parent: 1, due: '2026-12-09', touched: at(10, 23) },
      { id: 6, title: 'no due', status: 'done', parent: 1, touched: at(10, 9) },
      { id: 7, title: 'open', status: 'active', parent: 1, touched: at(10, 9) },
    ],
    notes: [],
    events: [{ at: at(10, 9), kind: 'moved', node: 2, text: '→ DONE' }],
  })
  it('says when it went, how that sat against its due date, the time clocked and its subtasks', () => {
    expect(doneReceipt(doc, 2)).toEqual({ at: at(10, 9), due: { iso: '2026-12-12', early: 2 }, spent: 9600, lines: { done: 1, total: 2 } })
    expect(doneReceipt(doc, 5)).toEqual({ at: at(10, 23), due: { iso: '2026-12-09', early: -1 }, spent: 0, lines: { done: 0, total: 0 } })
    expect(doneReceipt(doc, 6)).toEqual({ at: at(10, 9), spent: 0, lines: { done: 0, total: 0 } })
  })
  it('is null for a card that is not done, a subtask, a folder or a row that is gone', () => {
    expect(doneReceipt(doc, 7)).toBeNull()
    expect(doneReceipt(doc, 3)).toBeNull()
    expect(doneReceipt(doc, 1)).toBeNull()
    expect(doneReceipt(doc, 99)).toBeNull()
  })
})

describe('lastLaneMoves', () => {
  it('each card’s last lane move, as the app and vault-agent write it, by when it happened, not where it sits in the trail', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'none', parent: null },
        { id: 2, title: 'a', status: 'done', parent: 1 },
        { id: 3, title: 'b', status: 'rnd', parent: 1 },
        { id: 4, title: 'c', status: 'active', parent: 1 },
      ],
      notes: [],
      events: [
        { at: 30, kind: 'moved', node: 2, text: 'moved to DONE' },
        // A merged trail: an older line after a newer one.
        { at: 10, kind: 'moved', node: 2, text: '→ ACTIVE' },
        { at: 20, kind: 'moved', node: 3, text: 'pulled → R&D' },
        { at: 25, kind: 'moved', node: 4, text: 'docked “moved to DONE”' },
        { at: 26, kind: 'renamed', node: 4, text: 'moved to DONE' },
      ],
    })
    expect([...lastLaneMoves(doc)].sort((a, b) => a[0] - b[0])).toEqual([
      [2, { at: 30, lane: 'done' }],
      [3, { at: 20, lane: 'rnd' }],
    ])
  })
})

describe('lane groups at size', () => {
  it('groups a 2,000-node doc in one pass, well under 100 ms (best of five)', () => {
    const nodes = []
    let id = 1
    for (let f = 0; f < 200; f++) {
      const folder = id++
      nodes.push({ id: folder, title: `f${f}`, status: 'none', parent: null })
      for (let t = 0; t < 3; t++) {
        const task = id++
        nodes.push({ id: task, title: `T${f}.${t}`, status: (['pending', 'rnd', 'active'] as const)[t], parent: folder })
        for (let s = 0; s < 1; s++) nodes.push({ id: id++, title: `s${s}`, status: 'pending', parent: task })
      }
      nodes.push({ id: id++, title: `L${f}`, status: 'pending', parent: folder + 1, loose: true })
      nodes.push({ id: id++, title: `P${f}`, status: 'pending', parent: folder })
      nodes.push({ id: id++, title: `Q${f}`, status: 'pending', parent: folder })
    }
    const doc = sanitizeDoc({ nodes, notes: [] })
    expect(doc.nodes.length).toBe(2000)
    laneGroups(doc, 'pending', null, today) // warm the index
    // The best of five runs, so a busy CI box cannot flake it.
    let pending = laneGroups(doc, 'pending', null, today)
    let ms = Infinity
    for (let run = 0; run < 5; run++) {
      const t0 = performance.now()
      pending = laneGroups(doc, 'pending', null, today)
      ms = Math.min(ms, performance.now() - t0)
    }
    expect(pending).toHaveLength(200)
    expect(titles(pending[7].cards)).toEqual(['T7.0', 'L7', 'P7', 'Q7'])
    expect(laneCount(doc, 'pending', 11, today)).toBe(4)
    // Wide headroom, so a busy CI box cannot fail it; the perf harness holds the real budget.
    expect(ms).toBeLessThan(100)
  })
})

describe('every lane in one pass', () => {
  it('allLaneGroups gives exactly what laneGroups gives, lane by lane, focused or not, waiting rows left out', () => {
    const seed = pullCard(setStatus(seedDoc(), 10, 'rnd'), 5, 'active')
    for (const doc of [world(), seed]) {
      for (const cwd of [null, ...doc.nodes.filter((n) => n.parent === null).map((n) => n.id)]) {
        for (const day of [today, '2026-12-31']) {
          const all = allLaneGroups(doc, cwd, day)
          for (const lane of LANES) expect(all[lane], `${lane} ${cwd} ${day}`).toEqual(laneGroups(doc, lane, cwd, day))
        }
      }
    }
  })
})
