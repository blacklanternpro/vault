import { useCallback, useEffect, useMemo, useRef } from 'react'
import { changesWhere, marksOf, type Change } from '../model/since'
import type { Doc } from '../model/types'

/*
 * Which of the things Claude did Jake has not been told of (src/model/since.ts
 * says what they are). They come in with a copy from outside: whatever is new
 * in it. He is told once, in one line; looking, or leaving the board, is having
 * seen them, and nothing is said about them again. The last lot stays listed,
 * so a line missed can still be looked up (`since`).
 *
 * Kept beside the board, never in it: this is about one browser.
 */

export const SINCE_KEY = 'vault:claude-seen'
type Kept = { seen: string[]; last: string[] }

function read(): Kept | null {
  try {
    const raw = JSON.parse(localStorage.getItem(SINCE_KEY) ?? 'null') as Partial<Kept> | null
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
    return raw ? { seen: list(raw.seen), last: list(raw.last) } : null
  } catch {
    return null
  }
}

/** VOICE `since-claude`: `claude: 6 added, 2 ticked, 1 waiting`. */
export function sinceLine(changes: readonly Change[]): string {
  const parts = (['added', 'changed', 'ticked', 'waiting'] as const).flatMap((kind) => {
    const n = changes.filter((c) => c.kind === kind).length
    return n ? [`${n} ${kind}`] : []
  })
  return `claude: ${parts.join(', ')}`
}

export type Since = {
  /** What Claude did that he has not been told of, else the last lot he was. */
  list: (doc: Doc) => Change[]
  /** A copy from outside took the place of `before`. */
  arrived: (before: Doc, now: Doc) => void
  /** Says what arrived, once. */
  tell: () => void
  /** He is looking: it is seen. */
  look: () => void
  /** He has looked: what comes next is a new lot. Until then it joins the one on show. */
  looked: () => void
}

export function useSince(live: { readonly current: Doc }, say: (text: string) => void): Since {
  const state = useRef<{ last: Set<string>; looked: boolean; tell: boolean } | null>(null)
  if (state.current === null) {
    const kept = read()
    // Never kept before: everything already here is old news.
    const seen = new Set(kept?.seen)
    const fresh = kept ? [...marksOf(live.current)].filter((m) => !seen.has(m)) : []
    state.current = fresh.length ? { last: new Set(fresh), looked: false, tell: true } : { last: new Set(kept?.last), looked: true, tell: false }
  }
  const sayRef = useRef(say)
  sayRef.current = say

  const keep = useCallback(() => {
    try {
      localStorage.setItem(SINCE_KEY, JSON.stringify({ seen: [...marksOf(live.current)], last: [...state.current!.last] } satisfies Kept))
    } catch {
      /* no room: he may be told of it once more */
    }
  }, [live])

  const list = useCallback((doc: Doc) => changesWhere(doc, (m) => state.current!.last.has(m)), [])
  const arrived = useCallback((before: Doc, now: Doc) => {
    const was = marksOf(before)
    const seen = new Set(read()?.seen)
    const fresh = [...marksOf(now)].filter((m) => !was.has(m) && !seen.has(m))
    if (!fresh.length) return
    const s = state.current!
    state.current = { last: new Set(s.looked ? fresh : [...s.last, ...fresh]), looked: false, tell: true }
  }, [])
  const tell = useCallback(() => {
    const s = state.current!
    if (!s.tell) return
    s.tell = false
    const changes = list(live.current)
    if (changes.length) sayRef.current(sinceLine(changes))
  }, [list, live])
  const look = useCallback(() => {
    state.current!.tell = false
    keep()
  }, [keep])
  const looked = useCallback(() => {
    state.current!.looked = true
  }, [])

  // Leaving is having seen: what was not looked at is not brought up again.
  useEffect(() => {
    const leave = () => {
      if (state.current!.tell) return
      look()
      looked()
    }
    const onVisibility = () => document.visibilityState === 'hidden' && leave()
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', onVisibility)
    tell()
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [look, looked, tell])

  return useMemo(() => ({ list, arrived, tell, look, looked }), [list, arrived, tell, look, looked])
}
