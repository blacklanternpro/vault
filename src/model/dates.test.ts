import { describe, expect, it } from 'vitest'
import { NOT_A_DATE, dueWord, parseDate } from './dates'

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

  it('refuses an absurd offset instead of making NaN-NaN-NaN', () => {
    expect(parseDate('+99999999999999d', now)).toBeNull()
    expect(parseDate('+99999w', now)).toBeNull()
    expect(parseDate('+9999d', now)).toBe('2054-04-26')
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

describe('dueWord: the one due word for the directory and the board', () => {
  it('reads late, today and tomorrow', () => {
    expect(dueWord('2026-12-08', now)).toBe('2d late')
    expect(dueWord('2026-12-09', now)).toBe('1d late')
    expect(dueWord('2026-12-10', now)).toBe('today')
    expect(dueWord('2026-12-11', now)).toBe('tmrw')
  })

  it('names the weekday from 2 to 6 days out', () => {
    expect(dueWord('2026-12-12', now)).toBe('sat')
    expect(dueWord('2026-12-16', now)).toBe('wed')
  })

  it('gives day and month, lower-case, from a week out; the year only when it is not this one', () => {
    expect(dueWord('2026-12-17', now)).toBe('17 dec')
    expect(dueWord('2026-12-19', now)).toBe('19 dec')
    expect(dueWord('2027-01-09', now)).toBe('9 jan 2027')
    expect(dueWord('2027-12-19', now)).toBe('19 dec 2027')
  })
})
