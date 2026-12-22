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
 * an answered report back. Every tab reads the same list. A report put back
 * (dismissed and wanted after all, or its apply undone) is kept by this browser.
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
  /** Reports put back that this browser refused to keep: they wait for as long as the tab does. */
  const [held, setHeld] = useState<readonly Report[]>([])
  const heldRef = useRef(held)
  const hold = useCallback((next: readonly Report[]) => setHeld((heldRef.current = next)), [])
  const isAnswered = useCallback((key: string, keys: readonly string[]) => unwritten.current.has(key) || (keys.includes(key) && !heldRef.current.some((r) => r.key === key)), [])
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
    const next = waitingReports([...entries, ...held], helper, (key) => isAnswered(key, answered))
    if (!sameReports(last.current, next)) last.current = next
    return last.current
  }, [entries, held, helper, answered, isAnswered])

  // Answered, but a copy is still there: take it away. The next contact tries again when the helper could not be reached.
  // By the list as storage has it now: another tab may have put one back, and this one not heard of it yet.
  useEffect(() => {
    const keys = readAnswered()
    for (const e of helper) if (isAnswered(reportKey(e), keys)) void dismiss(e)
  }, [answered, helper, dismiss, isAnswered])
  useEffect(() => {
    const keys = readAnswered()
    for (const e of entries) if (isAnswered(reportKey(e), keys)) remove(e)
  }, [answered, entries, remove, isAnswered])

  /** The reports waiting as storage has it now, ahead of the render: another tab may just have answered one. */
  const current = useCallback((): Report[] => {
    const keys = readAnswered()
    return waitingReports([...readInbox(), ...heldRef.current], helperRef.current, (key) => isAnswered(key, keys))
  }, [isAnswered])

  /** Applied or dismissed: it is not shown again. */
  const answer = useCallback((r: Report) => {
    if (heldRef.current.some((h) => h.key === r.key)) hold(heldRef.current.filter((h) => h.key !== r.key))
    const keys = [...readAnswered().filter((k) => k !== r.key), r.key].slice(-KEEP)
    if (!store(ANSWERED_KEY, keys)) unwritten.current.add(r.key)
    setAnswered(keys)
  }, [hold])

  /**
   * An answered report waits again, kept in this browser (the helper may have
   * let it go). Off the answered list first: a tab that hears of the inbox
   * before the list would take the copy away. False when the browser will not
   * keep it; then this tab does.
   */
  const putBack = useCallback((r: Report): boolean => {
    const { key, ...entry } = r
    unwritten.current.delete(key)
    const keys = readAnswered().filter((k) => k !== key)
    const local = readInbox()
    const kept = store(ANSWERED_KEY, keys) && (local.some((e) => reportKey(e) === key) || store(INBOX_KEY, [...local, entry]))
    if (!kept) hold([...heldRef.current.filter((h) => h.key !== key), r])
    setAnswered(keys)
    window.dispatchEvent(new Event(INBOX_EVENT))
    return kept
  }, [hold])

  return { reports, current, answer, putBack }
}
