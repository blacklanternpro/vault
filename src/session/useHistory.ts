import { useCallback, useRef, useState } from 'react'
import { byId, highId, withSeq } from '../model/doc'
import { moveIds, sameDoc } from '../model/merge'
import type { Doc } from '../model/types'

const LIMIT = 200
/** Edits to the same thing this close together undo as one step (typing in a note, say). */
const COALESCE_MS = 1200

/** A board one step away. `mark` is what the caller said about the change between it and the board next to it. */
type Step<M> = { doc: Doc; mark?: M }
type History<M> = { past: Step<M>[]; present: Doc; future: Step<M>[] }
export type Way = 'undo' | 'redo'

export type DocHistory<M = never> = {
  doc: Doc
  /** Always the latest doc, for handlers that outlive a render. */
  ref: { readonly current: Doc }
  /** Commits with the same key inside `windowMs` undo as one step. A `mark` stays on the step: `crossed` is told it whenever undo or redo goes over it. */
  commit: (next: Doc, coalesceKey?: string, windowMs?: number, mark?: M) => void
  /** A doc this tab chose to load (an import, a snapshot). Undo goes back to what was here. */
  replace: (next: Doc) => void
  /**
   * A copy another writer changed (the bridge's), as one step. Undo must not
   * bring a row back under an id that now names a row of theirs, so the boards
   * behind it move with the merge: `moved` is the merge's old → new. Returns
   * the board undo goes back to.
   */
  receive: (next: Doc, moved?: ReadonlyMap<number, number>) => Doc
  /** A doc another tab saved. Taken as is, and the undo history is cleared: those changes are not this tab's to undo. The board already on screen is no change, and keeps it. */
  adopt: (next: Doc) => void
  /** The same board with bookkeeping changed (a session's time booked before the change that ends it). Not an edit, so not a step: past and future stay as they are. */
  amend: (next: Doc) => void
  undo: () => boolean
  redo: () => boolean
  canUndo: boolean
  canRedo: boolean
}

/*
 * The id counter never goes down in a session: whatever doc is shown next (an
 * undo's, an import's, another tab's) carries the highest one seen, so a row
 * made after an undo never takes the undone row's id. A doc already counted
 * that far is held as the same object; an undo step is never added for it.
 */
export function useHistory<M = never>(initial: Doc, crossed?: (mark: M, way: Way) => void): DocHistory<M> {
  const crossedRef = useRef(crossed)
  crossedRef.current = crossed
  const [state, setState] = useState<History<M>>({ past: [], present: initial, future: [] })
  const stateRef = useRef(state)
  stateRef.current = state
  const docRef = useRef(initial)
  docRef.current = state.present
  const last = useRef<{ key: string; at: number } | null>(null)

  const high = useRef<number | null>(null)
  high.current ??= highId(initial)
  /** The doc as this session shows it: its counter brought up to the highest seen. */
  const counted = useCallback((doc: Doc) => {
    high.current = Math.max(high.current!, highId(doc))
    return withSeq(doc, high.current)
  }, [])

  const set = useCallback((next: History<M>) => {
    stateRef.current = next
    docRef.current = next.present
    setState(next)
  }, [])

  const commit = useCallback(
    (to: Doc, coalesceKey?: string, windowMs = COALESCE_MS, mark?: M) => {
      const cur = stateRef.current
      const next = counted(to)
      if (next === cur.present) return
      const now = Date.now()
      const merge = coalesceKey != null && last.current?.key === coalesceKey && now - last.current.at < windowMs
      last.current = coalesceKey != null ? { key: coalesceKey, at: now } : null
      set({
        past: merge ? cur.past : [...cur.past, { doc: cur.present, ...(mark !== undefined && { mark }) }].slice(-LIMIT),
        present: next,
        future: [],
      })
    },
    [counted, set],
  )

  const replace = useCallback(
    (next: Doc) => {
      const cur = stateRef.current
      last.current = null
      set({ past: [...cur.past, { doc: cur.present }].slice(-LIMIT), present: counted(next), future: [] })
    },
    [counted, set],
  )

  const receive = useCallback(
    (next: Doc, moved?: ReadonlyMap<number, number>) => {
      const cur = stateRef.current
      const behind = [...cur.past, { doc: cur.present }].slice(-LIMIT)
      high.current = Math.max(high.current!, highId(next))
      const map = new Map(moved)
      // A new row of theirs can also have an id that only an undone or deleted row of yours had: that one moves too.
      // The same name is the same row (deleted here, kept by them): it stays.
      for (const n of next.nodes) {
        if (map.has(n.id) || byId(cur.present, n.id)) continue
        const was = behind.flatMap((s) => byId(s.doc, n.id) ?? [])
        if (was.length && was.every((w) => w.title !== n.title)) map.set(n.id, ++high.current)
      }
      const past = map.size ? behind.map((s) => ({ ...s, doc: moveIds(s.doc, map) })) : behind
      last.current = null
      set({ past, present: counted(next), future: [] })
      return past[past.length - 1].doc
    },
    [counted, set],
  )

  const adopt = useCallback(
    (next: Doc) => {
      const cur = stateRef.current
      if (sameDoc(next, cur.present)) {
        const present = withSeq(cur.present, highId(next))
        if (present !== cur.present) set({ ...cur, present: counted(present) })
        return
      }
      last.current = null
      set({ past: [], present: counted(next), future: [] })
    },
    [counted, set],
  )

  const amend = useCallback(
    (to: Doc) => {
      const cur = stateRef.current
      const next = counted(to)
      if (next === cur.present) return
      set({ past: cur.past, present: next, future: cur.future })
    },
    [counted, set],
  )

  const undo = useCallback(() => {
    const cur = stateRef.current
    const prev = cur.past[cur.past.length - 1]
    if (!prev) return false
    last.current = null
    set({ past: cur.past.slice(0, -1), present: counted(prev.doc), future: [{ ...prev, doc: cur.present }, ...cur.future] })
    if (prev.mark !== undefined) crossedRef.current?.(prev.mark, 'undo')
    return true
  }, [counted, set])

  const redo = useCallback(() => {
    const cur = stateRef.current
    const nxt = cur.future[0]
    if (!nxt) return false
    last.current = null
    set({ past: [...cur.past, { ...nxt, doc: cur.present }], present: counted(nxt.doc), future: cur.future.slice(1) })
    if (nxt.mark !== undefined) crossedRef.current?.(nxt.mark, 'redo')
    return true
  }, [counted, set])

  return {
    doc: state.present,
    ref: docRef,
    commit,
    replace,
    receive,
    adopt,
    amend,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  }
}
