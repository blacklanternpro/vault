/*
 * One-line capture: `NAME !fri ^urgent > next action`.
 * A sigil counts only at the start of a whitespace-separated word, so "C++ notes"
 * stays a name. The first standalone `>` takes the rest of the line verbatim.
 */

import { NOT_A_DATE, parseDate } from './dates.js'
import { childrenOf } from './doc.js'
import type { Doc, Node } from './types.js'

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

/** Where a task with no folder goes: an ordinary folder of this name, made on first use. */
export const UNSORTED = 'unsorted'

/** The top folder of that name, compared without case; the first when two share it. */
export function folderNamed(doc: Doc, name: string): Node | undefined {
  const want = name.trim().toLowerCase()
  return want ? childrenOf(doc, null).find((f) => f.title.trim().toLowerCase() === want) : undefined
}

/**
 * `harbour/ SEND THE INVOICE`: a leading `name/ ` that names an existing
 * folder is where the task goes, the rest is its line. Anything else is all
 * title (`fix a/b test`, `nosuch/ x`), returned as typed with parent null.
 */
export function splitFolder(doc: Doc, text: string): { parent: number | null; text: string } {
  const m = /^([^/]+)\/(?:\s+|$)/.exec(text)
  const folder = m ? folderNamed(doc, m[1]) : undefined
  return m && folder ? { parent: folder.id, text: text.slice(m[0].length) } : { parent: null, text }
}
