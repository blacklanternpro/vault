/*
 * Dates in words. Everything here is pure and locale-fixed (the day and month
 * names are spelled out below rather than read from the browser), so a date
 * says the same thing on every machine and in every test.
 */

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

const pad = (n: number) => String(n).padStart(2, '0')

/** A local calendar date out of an ISO YYYY-MM-DD, at midnight. */
export function dateOf(iso: string): Date {
  return new Date(iso + 'T00:00:00')
}

/** Today as ISO YYYY-MM-DD, in local time. */
export function isoToday(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** "7 Nov", or "7 Nov 2027" once the year is not this one. */
export function dayMonth(d: Date, now = new Date()): string {
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`
}

/** The date itself, "Fri 7 Nov": for a trail line, which has to read the same next month. */
export function dueDate(due: string, now = new Date()): string {
  const d = dateOf(due)
  return `${DAYS[d.getDay()]} ${dayMonth(d, now)}`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** A stretch of time in one unit: "20 minutes", "5 hours", "2 days". */
export function spanLabel(ms: number): string {
  const one = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`
  if (ms < HOUR) return one(Math.max(1, Math.floor(ms / MINUTE)), 'minute')
  if (ms < DAY) return one(Math.floor(ms / HOUR), 'hour')
  return one(Math.floor(ms / DAY), 'day')
}
