// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InboxEntry } from '../model/bridge'
import { INBOX_KEY, readInbox } from '../session/useInbox'
import { ANSWERED_KEY, useReports } from './useReports'

/*
 * The reports waiting, from the helper and from this browser, against a
 * helper that can drop off: a report answered once is never shown again, a
 * report not answered is never lost.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Reports = ReturnType<typeof useReports>
const A: InboxEntry = { id: 'i1', at: 1000, taskId: 2, text: '- [x] a' }
const B: InboxEntry = { id: 'i2', at: 2000, taskId: 2, text: '- [x] b' }

const roots: Root[] = []
/** One tab: `poll` is the list a contact with the helper brings, `removed` the ids it was asked to take off. */
function tab(first: InboxEntry[] = []) {
  const removed: string[] = []
  const t = { hook: undefined as unknown as Reports, removed, poll: (_: InboxEntry[]) => {} }
  const dismiss = async (e: InboxEntry) => {
    if (e.id) removed.push(e.id)
    return true
  }
  function Harness({ list }: { list: InboxEntry[] }) {
    t.hook = useReports(list, dismiss)
    return null
  }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  t.poll = (list) => act(() => root.render(<Harness list={list} />))
  t.poll(first)
  return t
}
const texts = (r: Reports) => r.reports.map((x) => x.text)
/** What the browser tells the other tabs after one of them wrote `key`. */
const heard = (key: string) => act(() => void window.dispatchEvent(new StorageEvent('storage', { key })))

beforeEach(() => localStorage.clear())
afterEach(() => {
  act(() => roots.splice(0).forEach((r) => r.unmount()))
  vi.restoreAllMocks()
})

describe('useReports', () => {
  it('a report answered while the helper is off stays answered when it is back, and is taken off it then', () => {
    const t = tab([A, B])
    act(() => t.hook.answer(t.hook.reports[0]))
    expect(texts(t.hook)).toEqual([B.text])
    expect(t.removed).toEqual(['i1'])
    // The removal never reached it: the next contact still lists the report.
    t.poll([{ ...A }, { ...B }])
    expect(texts(t.hook)).toEqual([B.text])
    expect(t.removed).toEqual(['i1', 'i1'])
  })

  it('a reload knows what was answered', () => {
    const t = tab([A])
    act(() => t.hook.answer(t.hook.reports[0]))
    expect(texts(tab([A]).hook)).toEqual([])
  })

  it('answered in one tab, it is gone from the other, and `current` knows before the page is told', () => {
    const [one, two] = [tab([A]), tab([A])]
    const [r] = two.hook.reports
    act(() => one.hook.answer(one.hook.reports[0]))
    expect(texts(two.hook)).toEqual([A.text])
    expect(two.hook.current()).toEqual([])
    heard(ANSWERED_KEY)
    expect(texts(two.hook)).toEqual([])
    act(() => two.hook.answer(r))
    expect(JSON.parse(localStorage.getItem(ANSWERED_KEY)!)).toHaveLength(1)
  })

  it('a report left in this browser shows too, once with the helper’s copy, and an answer clears both', () => {
    localStorage.setItem(INBOX_KEY, JSON.stringify([{ at: A.at, taskId: A.taskId, text: A.text }]))
    const t = tab([A])
    expect(texts(t.hook)).toEqual([A.text])
    act(() => t.hook.answer(t.hook.reports[0]))
    expect(readInbox()).toEqual([])
    expect(t.removed).toEqual(['i1'])
  })

  it('put back: a dismissed report waits again, though the helper has let it go', () => {
    const t = tab([A])
    const [r] = t.hook.reports
    act(() => t.hook.answer(r))
    t.poll([])
    act(() => void expect(t.hook.putBack(r)).toBe(true))
    expect(t.hook.reports).toEqual([r])
    act(() => t.hook.answer(r))
    expect(texts(t.hook)).toEqual([])
  })

  it('a contact that brings the same reports is the same list, so nothing is drawn again', () => {
    const t = tab([A])
    const was = t.hook.reports
    t.poll([{ ...A }])
    expect(t.hook.reports).toBe(was)
  })

  it('storage refused: the answer still holds in this tab; a put-back that cannot be kept says so', () => {
    const t = tab([A])
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    const [r] = t.hook.reports
    act(() => t.hook.answer(r))
    t.poll([{ ...A }])
    expect(texts(t.hook)).toEqual([])
    let kept = true
    act(() => void (kept = t.hook.putBack(r)))
    expect(kept).toBe(false)
    // Its words still wait here, for as long as the tab does; an answer clears them.
    t.poll([])
    expect(t.hook.reports).toEqual([r])
    expect(t.hook.current()).toEqual([r])
    act(() => t.hook.answer(r))
    expect(texts(t.hook)).toEqual([])
    expect(t.hook.current()).toEqual([])
  })

  it('put back in one tab: the other, which hears of the inbox before the answers, does not take it away again', () => {
    const [one, two] = [tab([A]), tab([A])]
    const [r] = one.hook.reports
    act(() => one.hook.answer(r))
    heard(ANSWERED_KEY)
    one.poll([])
    two.poll([])
    act(() => void one.hook.putBack(r))
    heard(INBOX_KEY)
    expect(readInbox()).toHaveLength(1)
    heard(ANSWERED_KEY)
    expect(texts(two.hook)).toEqual([A.text])
    expect(readInbox()).toHaveLength(1)
  })
})
