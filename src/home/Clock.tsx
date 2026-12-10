import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { clockFace, type Session } from '../model/session'

/*
 * The running clock as the lines draw it, kept outside React state like
 * hover.ts: the session's clock is copied here after each start or stop, and
 * that repaints only the row and card whose `useClockOn` answer changed and
 * the spine's mark (`useClock`). The time itself ticks inside each
 * `ClockMark`, on its own one-second timer, so a tick repaints only the marks,
 * never a row, a card or the board.
 */

let current: Session | null = null
const watchers = new Map<number, Set<() => void>>()
const everyone = new Set<() => void>()

function ping(id: number) {
  watchers.get(id)?.forEach((f) => f())
}

/** The clock now: a session, or null for none. The same task and start is the same clock (a storage event reads a new copy). */
// oxlint-disable-next-line react/only-export-components -- the plan's interface: the clock's store sits beside the mark that draws it
export function setClock(s: Session | null): void {
  if (s === current || (s && current && s.id === current.id && s.startedAt === current.startedAt)) return
  const was = current
  current = s
  if (was) ping(was.id)
  if (s && s.id !== was?.id) ping(s.id)
  everyone.forEach((f) => f())
}

/** True while the clock runs on `id`. Re-renders only when that answer changes. */
// oxlint-disable-next-line react/only-export-components -- the plan's interface: the clock's store sits beside the mark that draws it
export function useClockOn(id: number): boolean {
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
  return useSyncExternalStore(subscribe, () => current?.id === id)
}

function subscribeAll(f: () => void) {
  everyone.add(f)
  return () => {
    everyone.delete(f)
  }
}

/** The running clock, for the few things that follow every start and stop (the spine's mark, the task card's button). */
// oxlint-disable-next-line react/only-export-components -- the plan's interface: the clock's store sits beside the mark that draws it
export function useClock(): Session | null {
  return useSyncExternalStore(subscribeAll, () => current)
}

/** Whole seconds since the start. */
const elapsed = (s: Session, now: number) => Math.max(0, Math.floor((now - s.startedAt) / 1000))

/** The live dot and the running time (`0:42:10`, VOICE `clock-running`), ticking on its own at each whole second. */
export function ClockMark(): ReactNode {
  const s = useClock()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!s) return
    let t = 0
    // At each next whole second of the clock, so the face never skips one.
    const next = () => {
      t = window.setTimeout(
        () => {
          setNow(Date.now())
          next()
        },
        1000 - (((Date.now() - s.startedAt) % 1000) + 1000) % 1000 + 5,
      )
    }
    next()
    return () => window.clearTimeout(t)
  }, [s])
  if (!s) return null
  return (
    <span className="clock" data-testid="clock">
      <span className="clock-dot" aria-hidden="true" />
      {clockFace(elapsed(s, now))}
    </span>
  )
}
