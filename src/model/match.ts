import { levenshtein } from './report.js'

/*
 * Name matching for what Claude sends, two ways.
 *
 * Forgiving (`findBest`), for naming a row that is there: agents quote titles
 * back with a typo, a different case, or only the first few words; it takes
 * those and refuses the rest, naming the nearest thing it saw.
 *
 * Strict (`sameName`, `isTypo`, `pairUp`), for filing: the same tree pushed
 * twice must find its own rows, and a near miss must never file work under
 * the wrong name. A row too many can be seen and dropped; work filed under
 * the wrong task cannot.
 */

export function normalizeText(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Lower is closer. Exact 0; a typo or two 1–2; a prefix either way 3; a contained phrase 4; nothing 9+. */
export type Rank = { tier: number; value: number }

const MIN_PARTIAL = 3

export function rank(query: string, title: string): Rank {
  const q = normalizeText(query)
  const t = normalizeText(title)
  if (!q || !t) return { tier: 9, value: Number.MAX_SAFE_INTEGER }
  if (q === t) return { tier: 0, value: 0 }
  const full = levenshtein(q, t)
  if (full <= 2) return { tier: 1, value: full }
  if (q.length >= MIN_PARTIAL && t.startsWith(q)) return { tier: 2, value: t.length - q.length }
  if (t.length >= MIN_PARTIAL && q.startsWith(t)) return { tier: 2, value: q.length - t.length }
  if (q.length >= MIN_PARTIAL && t.includes(q)) return { tier: 3, value: t.length - q.length }
  return { tier: 9, value: closeness(q, t) }
}

/** How far off a miss is: the whole title, its opening, or any one word — whichever is nearest. */
function closeness(q: string, t: string): number {
  let best = levenshtein(q, t)
  if (t.length > q.length) best = Math.min(best, levenshtein(q, t.slice(0, q.length)) + 1)
  for (const word of t.split(' ')) best = Math.min(best, levenshtein(q, word) + 1)
  return best
}

export function isHit(r: Rank): boolean {
  return r.tier <= 3
}

export type Found<T> = {
  /** The one item the query means, when it means exactly one. */
  hit?: T
  /** Several items it could equally mean. */
  ambiguous?: T[]
  /** The nearest miss, to name in an error. */
  closest?: T
}

/**
 * The item a query refers to. An exact match wins outright (two identical
 * titles are the same thing to a caller, so the first is taken); anything
 * less wins only when a single item is nearest, else the tie is reported.
 */
export function findBest<T>(query: string, items: readonly T[], titleOf: (item: T) => string): Found<T> {
  let best: { item: T; rank: Rank }[] = []
  let closest: { item: T; rank: Rank } | undefined
  for (const item of items) {
    const r = rank(query, titleOf(item))
    if (!closest || r.tier < closest.rank.tier || (r.tier === closest.rank.tier && r.value < closest.rank.value)) closest = { item, rank: r }
    if (!isHit(r)) continue
    if (!best.length || r.tier < best[0].rank.tier) best = [{ item, rank: r }]
    else if (r.tier === best[0].rank.tier) {
      if (r.value < best[0].rank.value) best = [{ item, rank: r }]
      else if (r.value === best[0].rank.value) best.push({ item, rank: r })
    }
  }
  if (!best.length) return closest ? { closest: closest.item } : {}
  if (best.length === 1 || best[0].rank.tier === 0) return { hit: best[0].item }
  return { ambiguous: best.map((b) => b.item) }
}

/* ----------------------------------------------------------------- strict */

/** A name without case, spacing or a trailing slash: `Harbour Sites/` is `harboursites`. */
export function nameKey(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/\s+/g, '').replace(/(?<=.)\/+$/, '')
}

export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b)
}

/** A typo is only believed in a title this long. */
const TYPO_MIN = 8

/**
 * One or two typos apart, and nothing that reads as another name: the numbers
 * agree (`phase 1` is not `phase 2`), and a word that differs is three letters
 * or longer and starts the same (`option a` is not `option b`, `import` is not
 * `export`).
 */
export function isTypo(a: string, b: string): boolean {
  const x = normalizeText(a)
  const y = normalizeText(b)
  if (x.length < TYPO_MIN || y.length < TYPO_MIN || levenshtein(x, y, 2) > 2) return false
  if ((x.match(/\d+/g) ?? []).join() !== (y.match(/\d+/g) ?? []).join()) return false
  const xs = x.split(' ')
  const ys = y.split(' ')
  return xs.length === ys.length && xs.every((w, i) => w === ys[i] || (Math.min(w.length, ys[i].length) >= 3 && w[0] === ys[i][0]))
}

/**
 * Which row each wanted title means, all at once: the same names first, each
 * row taken once, then a typo when exactly one row left over fits. A title in
 * neither is new. `choose` says which of several rows of one name is meant.
 */
export function pairUp<W extends { title: string }, R extends { title: string }>(wants: readonly W[], rows: readonly R[], choose: (want: W, same: readonly R[]) => R = (_, same) => same[0]): Map<W, R> {
  const out = new Map<W, R>()
  const free = new Set(rows)
  const take = (want: W, row: R) => {
    out.set(want, row)
    free.delete(row)
  }
  const byName = new Map<string, R[]>()
  for (const row of rows) {
    const key = nameKey(row.title)
    const same = byName.get(key)
    if (same) same.push(row)
    else byName.set(key, [row])
  }
  for (const want of wants) {
    const same = byName.get(nameKey(want.title))?.filter((row) => free.has(row)) ?? []
    if (same.length) take(want, choose(want, same))
  }
  for (const want of wants) {
    if (out.has(want)) continue
    const fits = [...free].filter((row) => isTypo(want.title, row.title))
    if (fits.length === 1) take(want, fits[0])
  }
  return out
}
