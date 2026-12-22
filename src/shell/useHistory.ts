import { useCallback, useRef, useState } from 'react'
import { highId, withSeq } from '../model/doc'
import { sameDoc } from '../model/merge'
import type { Doc } from '../model/types'

const LIMIT = 200
/** Edits to the same thing this close together undo as one step (typing in a note, say). */
const COALESCE_MS = 1200

type History = { past: Doc[]; present: Doc; future: Doc[] }

export type DocHistory = {
  doc: Doc
  /** Always the latest doc, for handlers that outlive a render. */
  ref: { readonly current: Doc }
  /** Commits with the same key inside `windowMs` undo as one step. */
  commit: (next: Doc, coalesceKey?: string, windowMs?: number) => void
  /** A doc this tab chose to load (an import, a snapshot). Undo goes back to what was here. */
  replace: (next: Doc) => void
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
export function useHistory(initial: Doc): DocHistory {
  const [state, setState] = useState<History>({ past: [], present: initial, future: [] })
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

  const set = useCallback((next: History) => {
    stateRef.current = next
    docRef.current = next.present
    setState(next)
  }, [])

  const commit = useCallback(
    (to: Doc, coalesceKey?: string, windowMs = COALESCE_MS) => {
      const cur = stateRef.current
      const next = counted(to)
      if (next === cur.present) return
      const now = Date.now()
      const merge = coalesceKey != null && last.current?.key === coalesceKey && now - last.current.at < windowMs
      last.current = coalesceKey != null ? { key: coalesceKey, at: now } : null
      set({
        past: merge ? cur.past : [...cur.past, cur.present].slice(-LIMIT),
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
      set({ past: [...cur.past, cur.present].slice(-LIMIT), present: counted(next), future: [] })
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
    set({ past: cur.past.slice(0, -1), present: counted(prev), future: [cur.present, ...cur.future] })
    return true
  }, [counted, set])

  const redo = useCallback(() => {
    const cur = stateRef.current
    const nxt = cur.future[0]
    if (!nxt) return false
    last.current = null
    set({ past: [...cur.past, cur.present], present: counted(nxt), future: cur.future.slice(1) })
    return true
  }, [counted, set])

  return {
    doc: state.present,
    ref: docRef,
    commit,
    replace,
    adopt,
    amend,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  }
}
