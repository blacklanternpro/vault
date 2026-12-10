import { describe, expect, it } from 'vitest'
import { NOT_A_DATE, parseDate } from './dates'

// A Thursday, late at night: local getters must not slip a day.
const now = new Date('2026-12-10T22:00:00')

describe('parseDate', () => {
  it('reads today and tomorrow', () => {
    expect(parseDate('today', now)).toBe('2026-12-10')
    expect(parseDate('tmrw', now)).toBe('2026-12-11')
    expect(parseDate('tomorrow', now)).toBe('2026-12-11')
  })

  it('reads weekdays as the next one, a week out for today\'s own', () => {
    expect(parseDate('fri', now)).toBe('2026-12-11')
    expect(parseDate('thu', now)).toBe('2026-12-17')
    expect(parseDate('Mon', now)).toBe('2026-12-14')
    expect(parseDate('friday', now)).toBe('2026-12-11')
  })

  it('reads +Nd and +Nw offsets, across month and year ends', () => {
    expect(parseDate('+3d', now)).toBe('2026-12-13')
    expect(parseDate('+2w', now)).toBe('2026-12-24')
    expect(parseDate('+30d', now)).toBe('2027-01-09')
  })

  it('passes a real ISO date through', () => {
    expect(parseDate('2026-12-05', now)).toBe('2026-12-05')
  })

  it('returns null for anything else', () => {
    for (const bad of ['5/12', '12.05', 'soon', '', '2026-13-40', '2026-02-30', '+d']) {
      expect(parseDate(bad, now)).toBeNull()
    }
  })

  it('has a hint that names the accepted forms', () => {
    expect(NOT_A_DATE).toBe('not a date. try fri, tmrw, +3d, 2026-12-05')
  })
})
