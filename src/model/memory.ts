import { nameKey } from './match.js'
import type { Doc, Note } from './types.js'

/*
 * What the board remembers about Claude, so that it asks neither twice nor
 * needlessly:
 *
 *   `wrote-…`  what Claude last put in each field of a row. While the field
 *              still says that, it is Claude's to change.
 *   `no-…`     what Jake turned down: values for a row's fields, and the
 *              pieces of trees proposed for a folder (key `tree`).
 *
 * Kept as notes hitched to the row they are about, so the save file has no new
 * field, a merge carries them (and moves them with the row's id), and they go
 * when the row does. The text is `field:hash,hash field:hash`: only marks to
 * compare, never the words themselves. Losing one costs a question.
 */

type Kind = 'wrote' | 'no'

/** Marks kept per field, and per folder for the pieces of trees. */
const PER_FIELD = 5
const PER_TREE = 400
/** Rows remembered about, for each kind, and folders that do not exist (yet). The oldest go first. */
const ROWS = 400
const NO_FOLDER = 30

export const TREE = 'tree'

/** A short mark for a text: the same text, the same mark (cyrb53). */
export function markOf(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export function isMemory(id: string): boolean {
  return id.startsWith('wrote-') || id.startsWith('no-')
}

/** A folder nobody has made has no row to hang on: its note is known by its name. */
const nameless = (folder: string) => `no-/${nameKey(folder)}`

/** What a memory is about: a row, or a folder by name. */
export type About = { row?: number; folder?: string }

const isAbout = (n: Note, kind: Kind, about: About): boolean =>
  n.id.startsWith(`${kind}-`) && ((about.row !== undefined && n.node === about.row) || (about.folder !== undefined && n.node === undefined && n.id.replace(/~+$/, '') === nameless(about.folder)))

function read(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  for (const part of text.split(' ')) {
    const m = /^(\w+):([\w,]+)$/.exec(part)
    if (m) out.set(m[1], [...(out.get(m[1]) ?? []), ...m[2].split(',').filter(Boolean)])
  }
  return out
}

const write = (marks: ReadonlyMap<string, readonly string[]>) => [...marks].flatMap(([key, list]) => (list.length ? [`${key}:${list.join(',')}`] : [])).join(' ')

export function recalls(notes: readonly Note[], kind: Kind, about: About, key: string, mark: string): boolean {
  return notes.some((n) => isAbout(n, kind, about) && read(n.text).get(key)?.includes(mark))
}

/** The notes with these marks as the newest for `key`; for `wrote`, the only ones (none: forgotten). The same list when that is so already. */
export function remember(notes: Note[], kind: Kind, about: About, key: string, marks: readonly string[]): Note[] {
  const mine = notes.filter((n) => isAbout(n, kind, about))
  const all = new Map<string, string[]>()
  for (const n of mine) for (const [k, list] of read(n.text)) all.set(k, [...(all.get(k) ?? []), ...list])
  const was = write(all)
  const old = kind === 'wrote' ? [] : (all.get(key) ?? []).filter((m) => !marks.includes(m))
  all.set(key, [...old, ...marks].slice(-(key === TREE ? PER_TREE : PER_FIELD)))
  const text = write(all)
  if (text === was) return notes
  const rest = notes.filter((n) => !mine.includes(n))
  if (!text) return rest
  let id = mine[0]?.id ?? (about.row !== undefined ? `${kind}-${about.row}` : nameless(about.folder!))
  while (rest.some((n) => n.id === id)) id += '~'
  return [...rest, { id, date: '', text, ...(about.row !== undefined && { node: about.row }) }]
}

/** The notes without memories of rows that have gone, or past what is kept. */
export function prune(notes: readonly Note[], live: (row: number) => boolean): Note[] {
  const kept = notes.filter((n) => !isMemory(n.id) || (n.node === undefined ? n.id.startsWith('no-/') : live(n.node)))
  const over = (is: (n: Note) => boolean, max: number) => {
    const list = kept.filter(is)
    return list.slice(0, Math.max(0, list.length - max))
  }
  const gone = new Set([
    ...over((n) => n.id.startsWith('wrote-'), ROWS),
    ...over((n) => n.id.startsWith('no-') && n.node !== undefined, ROWS),
    ...over((n) => n.id.startsWith('no-/') && n.node === undefined, NO_FOLDER),
  ])
  return gone.size ? kept.filter((n) => !gone.has(n)) : kept
}

/** Two devices' memories of one thing, put together: a merge has nothing to choose here, and nobody to tell. */
export function joinMemory(a: string, b: string): string {
  const all = read(a)
  for (const [key, list] of read(b)) all.set(key, [...new Set([...(all.get(key) ?? []), ...list])].slice(-(key === TREE ? PER_TREE : PER_FIELD)))
  return write(all)
}

/** The notes that are anybody's business: what a count of changes counts. */
export const withoutMemory = (doc: Doc): readonly Note[] => doc.notes.filter((n) => !isMemory(n.id))
