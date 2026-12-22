/*
 * Date words for capture and the command line: "fri", "tmrw", "+3d", "2026-12-05"
 * become ISO YYYY-MM-DD. All arithmetic is local time; nothing goes through
 * toISOString(), which would be UTC and slip a day late at night.
 */

export const NOT_A_DATE = 'not a date. try fri, tmrw, +3d, 2026-12-05'

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const WEEKDAYS_LONG = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const

const pad = (n: number) => String(n).padStart(2, '0')

function iso(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** `days` calendar days from `now`, by local calendar (not 24h steps, so DST cannot shift it). */
function plusDays(now: Date, days: number): string {
  return iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days))
}

/** ISO date out of a date word, in local time; null when the word is not a date. */
export function parseDate(word: string, now: Date): string | null {
  const w = word.trim().toLowerCase()
  if (w === 'today') return plusDays(now, 0)
  if (w === 'tmrw' || w === 'tomorrow') return plusDays(now, 1)

  const short = WEEKDAYS.findIndex((d) => d === w)
  const day = short >= 0 ? short : WEEKDAYS_LONG.findIndex((d) => d === w)
  if (day >= 0) return plusDays(now, (day - now.getDay() + 7) % 7 || 7)

  // At most four digits: past that the Date arithmetic overflows into NaN.
  const offset = /^\+(\d{1,4})([dw])$/.exec(w)
  if (offset) return plusDays(now, Number(offset[1]) * (offset[2] === 'w' ? 7 : 1))

  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w)
  if (ymd) {
    const [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])]
    const check = new Date(y, m - 1, d)
    // A round trip rejects 2026-13-40 and 2026-02-30, which Date would roll over.
    if (check.getFullYear() === y && check.getMonth() === m - 1 && check.getDate() === d) return iso(check)
  }
  return null
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'] as const

/**
 * The due word both sides show (VOICE `overdue`, `late-today`): `2d late`,
 * `today`, `tmrw`, a weekday (`fri`) 2–6 days out, else `19 dec` (with the
 * year when it is not this one: `19 dec 2027`). Lower-case, as the mock.
 * Not the old board's dueWord in src/session/time.ts (a sentence word: `tomorrow`, `Friday`).
 */
export function dueWord(due: string, now: Date): string {
  const [y, m, d] = due.split('-').map(Number)
  const at = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const days = Math.round((at.getTime() - today.getTime()) / 86_400_000)
  if (days < 0) return `${-days}d late`
  if (days === 0) return 'today'
  if (days === 1) return 'tmrw'
  if (days < 7) return WEEKDAYS[at.getDay()]
  const base = `${at.getDate()} ${MONTHS[at.getMonth()]}`
  return at.getFullYear() === now.getFullYear() ? base : `${base} ${at.getFullYear()}`
}
