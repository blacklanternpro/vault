import { describe, expect, it } from 'vitest'
import { monthBounds, sessionsByProject } from './brief'
import { byId } from './doc'
import { seedDoc } from './seed'
import { bookSession, clockFace, followSession } from './session'

/*
 * The session clock's booking, lifted from the old board's stopSession so the
 * home and /classic/ write a stop the same way. Seed ids: homepage 1,
 * SITE REDESIGN 2, NAV RESTRUCTURE 8.
 */

const at = (h: number, m: number) => new Date(2026, 11, 10, h, m).getTime()

describe('bookSession', () => {
  it('adds the seconds to spent, touches the task and leaves the line the timesheet reads', () => {
    const out = bookSession(seedDoc(), { id: 2, startedAt: at(20, 0) }, at(21, 2))
    expect(out.seconds).toBe(3720)
    expect(byId(out.doc, 2)).toMatchObject({ spent: 3720, touched: at(21, 2) })
    expect(out.doc.events[out.doc.events.length - 1]).toEqual({ at: at(21, 2), kind: 'note', node: 2, text: 'session 1h 02m' })
  })

  it('adds to what was already spent, rounded to the nearest second as /classic/’s stop rounds it', () => {
    const once = bookSession(seedDoc(), { id: 2, startedAt: at(20, 0) }, at(20, 1)).doc
    const twice = bookSession(once, { id: 2, startedAt: at(21, 0) }, at(21, 0) + 30_900)
    expect(byId(twice.doc, 2)!.spent).toBe(91)
    expect(twice.seconds).toBe(31)
    expect(bookSession(seedDoc(), { id: 2, startedAt: at(21, 0) }, at(21, 0) + 30_400).seconds).toBe(30)
  })

  it('across midnight and a month end: booked once, at the stop, in the month it stopped (Review Focus 4)', () => {
    const stop = new Date(2026, 11, 1, 0, 10).getTime()
    const late = bookSession(seedDoc(), { id: 2, startedAt: new Date(2026, 10, 30, 23, 50).getTime() }, stop)
    const [dec, nov] = [monthBounds(stop), monthBounds(stop - 86_400_000)]
    expect(late.seconds).toBe(1200)
    expect(sessionsByProject(late.doc, dec.from, dec.to).map((t) => [t.project.id, t.seconds])).toEqual([[1, 1200]])
    expect(sessionsByProject(late.doc, nov.from, nov.to)).toEqual([])
  })

  it('the same doc and 0 when the task is gone or the time rounds to nothing (under half a second)', () => {
    const doc = seedDoc()
    expect(bookSession(doc, { id: 999, startedAt: at(20, 0) }, at(21, 0))).toEqual({ doc, seconds: 0 })
    expect(bookSession(doc, { id: 2, startedAt: at(20, 0) }, at(20, 0) + 400).doc).toBe(doc)
    expect(bookSession(doc, { id: 2, startedAt: at(20, 0) }, at(20, 0) + 600).seconds).toBe(1)
    expect(bookSession(doc, { id: 2, startedAt: at(20, 0) }, at(19, 0))).toEqual({ doc, seconds: 0 })
  })
})

describe('clockFace', () => {
  it('h:mm:ss, the hours unpadded and never wrapped', () => {
    expect([0, 2530, 93_790].map(clockFace)).toEqual(['0:00:00', '0:42:10', '26:03:10'])
    expect(clockFace(59.9)).toBe('0:00:59')
    expect(clockFace(-5)).toBe('0:00:00')
  })
})

describe('followSession', () => {
  it('a bridge merge that moved the task’s id moves the clock with it, from the same start', () => {
    const s = { id: 8, startedAt: at(20, 0) }
    expect(followSession(s, new Map([[8, 41]]))).toEqual({ id: 41, startedAt: at(20, 0) })
  })
  it('a clock on a task that did not move, or none running, stays as it is', () => {
    const s = { id: 8, startedAt: at(20, 0) }
    expect(followSession(s, new Map([[9, 41]]))).toBe(s)
    expect(followSession(s, undefined)).toBe(s)
    expect(followSession(null, new Map([[8, 41]]))).toBeNull()
  })
})
