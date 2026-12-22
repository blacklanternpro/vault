import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { InboxEntry } from '../model/bridge'
import { INBOX_EVENT, INBOX_KEY, readInbox, useInbox } from '../session/useInbox'
import { reportKey, sameReports, waitingReports, type Report } from './inbox'

/*
 * The reports agents left, from both places they can wait: the PC helper's
 * inbox (what useBridge last read) and this browser's own (`vault:inbox`).
 *
 * A report stays where it was left until it is answered (applied or
 * dismissed), so nothing is lost when the helper, the tab or the browser goes.
 * An answer is written down here first (`vault:inbox:answered`), and that list
 * is what decides: the copies are taken away after it, again on every contact
 * that still lists one, so a helper that dropped off mid-way can never bring
 * an answered report back. Every tab reads the same list.
 */

export const ANSWERED_KEY = 'vault:inbox:answered'
/** Plenty: a key is only needed until the helper has let its report go. */
const KEEP = 500

function readAnswered(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(ANSWERED_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

/** True once it is written. */
function store(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function useReports(helper: readonly InboxEntry[], dismiss: (entry: InboxEntry) => Promise<boolean>) {
  const { entries, remove } = useInbox()
  const [answered, setAnswered] = useState<readonly string[]>(readAnswered)
  /** Answers this browser refused to write down: they hold for as long as the tab does. */
  const unwritten = useRef(new Set<string>())
  const helperRef = useRef(helper)
  helperRef.current = helper

  useEffect(() => {
    const refresh = () => setAnswered(readAnswered())
    const onStorage = (e: StorageEvent) => {
      if (e.key === ANSWERED_KEY || e.key === null) refresh()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  /** The same list object until a report comes or goes: the helper is read every few seconds. */
  const last = useRef<readonly Report[]>([])
  const reports = useMemo(() => {
    const next = waitingReports(entries, helper, (key) => answered.includes(key) || unwritten.current.has(key))
    if (!sameReports(last.current, next)) last.current = next
    return last.current
  }, [entries, helper, answered])

  // Answered, but a copy is still there: take it away. The next contact tries again when the helper could not be reached.
  const done = useCallback((e: InboxEntry) => answered.includes(reportKey(e)) || unwritten.current.has(reportKey(e)), [answered])
  useEffect(() => {
    for (const e of helper) if (done(e)) void dismiss(e)
  }, [done, helper, dismiss])
  useEffect(() => {
    for (const e of entries) if (done(e)) remove(e)
  }, [done, entries, remove])

  /** The reports waiting as storage has it now, ahead of the render: another tab may just have answered one. */
  const current = useCallback((): Report[] => {
    const keys = readAnswered()
    return waitingReports(readInbox(), helperRef.current, (key) => keys.includes(key) || unwritten.current.has(key))
  }, [])

  /** Applied or dismissed: it is not shown again. */
  const answer = useCallback((r: Report) => {
    const keys = [...readAnswered().filter((k) => k !== r.key), r.key].slice(-KEEP)
    if (!store(ANSWERED_KEY, keys)) unwritten.current.add(r.key)
    setAnswered(keys)
  }, [])

  /** A dismissed report waits again, kept in this browser (the helper may have let it go). False when the browser will not keep it. */
  const putBack = useCallback(({ key, ...entry }: Report): boolean => {
    const local = readInbox()
    if (!local.some((e) => reportKey(e) === key) && !store(INBOX_KEY, [...local, entry])) return false
    unwritten.current.delete(key)
    const keys = readAnswered().filter((k) => k !== key)
    store(ANSWERED_KEY, keys)
    setAnswered(keys)
    window.dispatchEvent(new Event(INBOX_EVENT))
    return true
  }, [])

  return { reports, current, answer, putBack }
}
