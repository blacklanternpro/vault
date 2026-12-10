import { describe, expect, it } from 'vitest'
import { byId, logEvent, setStatus, updateNode } from './doc'
import { reviewOf, reviewOffer, rotLine } from './review'
import { seedDoc } from './seed'

// Seed ids: NAV RESTRUCTURE 8, UPDATE BRANDING 10, DESIGN EXPLORATION 11, MARKET RESEARCH 13.
const now = new Date(2026, 11, 10, 21, 0).getTime()
const DAY = 86_400_000

describe('reviewOf', () => {
  const board = () => {
    let d = updateNode(seedDoc(), 8, { touched: now - 9 * DAY })
    d = updateNode(d, 10, { touched: now - 30 * DAY })
    d = updateNode(d, 11, { due: '2026-12-14' })
    return logEvent(setStatus(d, 13, 'done'), 'moved', '→ DONE', 13, now - 2 * DAY)
  }
  it('sorts the week into four lists', () => {
    const r = reviewOf(board(), now)
    expect([r.done.map((x) => x.node.id), r.stuck.map((n) => n.id), r.rotting.map((n) => n.id), r.due.map((n) => n.id)]).toEqual([[13], [8], [10], [11]])
    expect(r.done[0].at).toBe(now - 2 * DAY)
  })
  it('splits stuck and rotting at 28 days, and counts a done card once', () => {
    let d = updateNode(board(), 8, { touched: now - 27 * DAY })
    d = updateNode(d, 10, { touched: now - 28 * DAY })
    d = logEvent(d, 'moved', '→ DONE', 13, now - 1 * DAY)
    const r = reviewOf(d, now)
    expect([r.stuck.map((n) => n.id), r.rotting.map((n) => n.id)]).toEqual([[8], [10]])
    expect(r.done.map((x) => x.node.id)).toEqual([13])
    expect(r.done[0].at).toBe(now - DAY)
  })
  it('counts a task the helper finished (`moved to DONE`), and reads a merged trail out of time order', () => {
    // vault-agent's line; then an old line merged in after it, which must not end the week early.
    let d = logEvent(setStatus(board(), 14, 'done'), 'moved', 'moved to DONE', 14, now - 3 * DAY)
    d = logEvent(d, 'moved', '→ ACTIVE', 19, now - 40 * DAY)
    d = logEvent(setStatus(d, 19, 'done'), 'moved', '→ DONE', 19, now - 1 * DAY)
    expect(reviewOf(d, now).done.map((x) => [x.node.id, x.at])).toEqual([
      [19, now - DAY],
      [13, now - 2 * DAY],
      [14, now - 3 * DAY],
    ])
  })
  it('puts overdue due first, and leaves out done and dusted', () => {
    let d = updateNode(board(), 14, { due: '2026-12-09' })
    d = updateNode(d, 8, { due: '2026-12-11' })
    d = updateNode(d, 19, { due: '2026-12-12' })
    d = setStatus(d, 19, 'dusted')
    expect(reviewOf(d, now).due.map((n) => n.id)).toEqual([14, 8, 11])
  })
})

describe('rotLine', () => {
  it('says since when', () => {
    expect(rotLine(byId(updateNode(seedDoc(), 10, { touched: now - 30 * DAY }), 10)!)).toBe('left to rot since 10 Nov')
    expect(rotLine(byId(updateNode(seedDoc(), 10, { touched: new Date(2026, 9, 2, 8).getTime() }), 10)!)).toBe('left to rot since 2 Oct')
  })
})

describe('reviewOffer', () => {
  it('is the week key on a Sunday, once', () => {
    const sunday = new Date(2026, 11, 13, 9, 0)
    expect([reviewOffer(sunday, null), reviewOffer(sunday, '2026-12-13'), reviewOffer(new Date(2026, 11, 10, 9, 0), null)]).toEqual(['2026-12-13', null, null])
    expect(reviewOffer(sunday, '2026-12-06')).toBe('2026-12-13')
  })
})
