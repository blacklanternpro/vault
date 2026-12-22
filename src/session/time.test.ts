import { expect, it } from 'vitest'
import { dueDate, isoToday } from './time'

// Monday 2 Nov 2026, 21:14 local.
const now = new Date(2026, 10, 2, 21, 14)

it('a date in words, with the year once it is not this one', () => {
  expect(dueDate('2026-11-02', now)).toBe('Mon 2 Nov')
  expect(dueDate('2027-01-05', now)).toBe('Tue 5 Jan 2027')
})

it('today is the local day, not UTC’s', () => {
  expect(isoToday(now)).toBe('2026-11-02')
  expect(isoToday(new Date(2026, 0, 9, 0, 1))).toBe('2026-01-09')
})
