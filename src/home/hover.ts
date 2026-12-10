import { useCallback, useSyncExternalStore } from 'react'

/*
 * The row or card under the mouse, kept outside React state: a hover repaints
 * the two elements whose `useHot` answer changed (the one left, the one
 * entered), never the tree. The tree and the board read the same id, so a
 * hover on a row lights its card and the other way round.
 */

let hot: number | null = null
const watchers = new Map<number, Set<() => void>>()
const everyone = new Set<() => void>()

function ping(id: number | null) {
  if (id == null) return
  watchers.get(id)?.forEach((f) => f())
}

export function setHover(id: number | null): void {
  if (id === hot) return
  const was = hot
  hot = id
  ping(was)
  ping(id)
  everyone.forEach((f) => f())
}

/** True while `id` is the hovered row or card. Re-renders only when that answer changes. */
export function useHot(id: number): boolean {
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
  return useSyncExternalStore(subscribe, () => hot === id)
}

function subscribeAll(f: () => void) {
  everyone.add(f)
  return () => {
    everyone.delete(f)
  }
}

/** The hovered id, for the few things that follow every hover (the connector). */
export function useHover(): number | null {
  return useSyncExternalStore(subscribeAll, () => hot)
}
