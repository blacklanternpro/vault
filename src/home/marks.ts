import { useCallback, useSyncExternalStore } from 'react'

/*
 * The marked rows as the lines draw them, kept outside React state like
 * hover.ts: the session's `ui.marks` is copied here after each change, and a
 * change repaints only the rows and cards whose `useMarked` answer changed
 * (the ones marked, the ones unmarked), never the tree.
 */

let marked: ReadonlySet<number> = new Set()
const watchers = new Map<number, Set<() => void>>()

function ping(id: number) {
  watchers.get(id)?.forEach((f) => f())
}

export function setMarks(ids: readonly number[]): void {
  const was = marked
  if (ids.length === was.size && ids.every((id) => was.has(id))) return
  const next = new Set(ids)
  marked = next
  for (const id of was) if (!next.has(id)) ping(id)
  for (const id of next) if (!was.has(id)) ping(id)
}

/** True while `id` is marked. Re-renders only when that answer changes. */
export function useMarked(id: number): boolean {
  const subscribe = useCallback(
    (f: () => void) => {
      let set = watchers.get(id)
      if (!set) watchers.set(id, (set = new Set()))
      set.add(f)
      return () => {
        set.delete(f)
        if (!set.size) watchers.delete(id)
      }
    },
    [id],
  )
  return useSyncExternalStore(subscribe, () => marked.has(id))
}
