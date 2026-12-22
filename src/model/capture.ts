/*
 * One-line capture: `NAME !fri ^urgent > next action`.
 * A sigil counts only at the start of a whitespace-separated word, so "C++ notes"
 * stays a name. The first standalone `>` takes the rest of the line verbatim.
 */

import { NOT_A_DATE, parseDate } from './dates.js'

export type Capture =
  | { ok: true; title: string; due?: string; urgent?: boolean; next?: string }
  | { ok: false; error: string }

export function parseCapture(text: string, now: Date): Capture {
  const words: string[] = []
  let due: string | undefined
  let urgent = false
  let next: string | undefined

  for (const m of text.matchAll(/\S+/g)) {
    const word = m[0]
    if (word === '>') {
      next = text.slice(m.index + 1).trim()
      break
    }
    if (word.startsWith('!')) {
      const date = parseDate(word.slice(1), now)
      if (date === null) return { ok: false, error: NOT_A_DATE }
      due = date
    } else if (word === '^' || word.toLowerCase() === '^urgent') {
      urgent = true
    } else {
      words.push(word)
    }
  }

  const title = words.join(' ')
  if (!title) return { ok: false, error: 'needs a name.' }
  return {
    ok: true,
    title,
    ...(due && { due }),
    ...(urgent && { urgent }),
    ...(next && { next }),
  }
}
