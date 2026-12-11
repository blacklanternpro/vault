import { describe, expect, it } from 'vitest'
import { bookSession } from './session'
import { seedDoc } from './seed'
import { hoursOf, monthOf, timesheetRows } from './timesheet'

// Seed ids: homepage 1, SITE REDESIGN 2, research 12, MARKET RESEARCH 13.
const now = new Date(2026, 11, 10, 21, 0).getTime()

describe('monthOf', () => {
  it('reads no word, a month name, or YYYY-MM', () => {
    expect(monthOf(undefined, now)).toMatchObject({ key: '2026-12', label: 'dec 2026' })
    expect(['nov', 'dec', 'jan'].map((w) => monthOf(w, now)!.key)).toEqual(['2026-11', '2026-12', '2026-01'])
    expect(monthOf('2025-02', now)).toEqual({ key: '2025-02', label: 'feb 2025', from: new Date(2025, 1, 1).getTime(), to: new Date(2025, 2, 1).getTime() })
  })
  it('takes the latest such month not after this one', () => {
    const march = new Date(2026, 2, 5).getTime()
    expect(monthOf('nov', march)!.key).toBe('2025-11')
    expect(monthOf('MAR', march)!.key).toBe('2026-03')
    expect(monthOf('november', now)!.key).toBe('2026-11')
  })
  it('refuses anything else', () => {
    for (const bad of ['13', 'soon', '2026-13', 'nov 2026', '', '2026-00', '0050-01', '0999-12']) expect(monthOf(bad, now)).toBeNull()
  })
})

describe('timesheetRows', () => {
  it('adds the month by folder beside all time', () => {
    let doc = bookSession(seedDoc(), { id: 2, startedAt: now - 3_720_000 }, now).doc
    doc = bookSession(doc, { id: 13, startedAt: new Date(2026, 10, 3, 9, 0).getTime() }, new Date(2026, 10, 3, 9, 30).getTime()).doc
    const dec = timesheetRows(doc, monthOf(undefined, now)!)
    expect(dec.rows.map((r) => [r.project.title, r.month, r.all])).toEqual([
      ['homepage', 3720, 3720],
      ['research', 0, 1800],
    ])
    expect([dec.month, dec.all, hoursOf(3720), hoursOf(0)]).toEqual([3720, 5520, '1.03', '—'])
    const nov = timesheetRows(doc, monthOf('nov', now)!)
    expect(nov.rows.map((r) => [r.project.title, r.month, r.all])).toEqual([
      ['homepage', 0, 3720],
      ['research', 1800, 1800],
    ])
  })
})
