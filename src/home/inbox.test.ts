import { describe, expect, it } from 'vitest'
import { addDraft, parseTree } from '../model/draft'
import { removeNode, sanitizeDoc } from '../model/doc'
import { seedDoc } from '../model/seed'
import { ageWord, inboxLines, isReportKey, lineName, nextLine, NOTES_SHOWN, reportKey, sameReports, shownLines, taskOf, waitingReports, type Report } from './inbox'

/* Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8. */

const report = (more: Partial<Report> = {}): Report => {
  const r = { at: 1000, taskId: 2, text: '- [x] a', ...more }
  return { key: reportKey(r), ...r }
}

describe('waitingReports', () => {
  it('the same report from the helper and from this browser is one line; oldest first', () => {
    const a = { at: 2000, taskId: 2, text: 'a' }
    const b = { at: 1000, text: 'b' }
    const list = waitingReports([a], [{ id: 'i1', ...a }, { id: 'i2', ...b }], () => false)
    expect(list.map((r) => r.text)).toEqual(['b', 'a'])
    expect(new Set(list.map((r) => r.key)).size).toBe(2)
  })
  it('two reports differ by task, time or words; one that was answered is not listed', () => {
    const a = { at: 1, taskId: 2, text: 'a' }
    const all = [a, { ...a, taskId: 8 }, { ...a, at: 2 }, { ...a, text: 'b' }]
    expect(waitingReports(all, [], () => false)).toHaveLength(4)
    expect(waitingReports(all, all, (key) => key === reportKey(a))).toHaveLength(3)
  })
  it('sameReports: a poll that brings the same reports is no change', () => {
    expect(sameReports([report()], [report()])).toBe(true)
    expect(sameReports([report()], [report({ at: 5 })])).toBe(false)
    expect(sameReports([], [report()])).toBe(false)
  })
})

describe('the task a report is for', () => {
  it('its card, also for a subtask; none when it is gone, a folder, or never named', () => {
    const doc = seedDoc()
    expect(taskOf(doc, report())?.id).toBe(2)
    expect(taskOf(doc, report({ taskId: 5 }))?.id).toBe(2)
    expect(taskOf(doc, report({ taskId: 1 }))).toBeUndefined()
    expect(taskOf(doc, report({ taskId: undefined }))).toBeUndefined()
    expect(taskOf(removeNode(doc, 2), report())).toBeUndefined()
  })
})

describe('inboxLines', () => {
  const made = addDraft(seedDoc(), parseTree('site/\n  HERO\n  NAV')!)
  const r = report()
  const lost = report({ at: 1001, taskId: 999 })
  const lines = inboxLines(made.doc, [r, lost])

  it('reports first, then drafts, each with its name', () => {
    expect(lines.map((l) => [l.kind, l.id, lineName(l)])).toEqual([
      ['report', r.key, 'SITE REDESIGN'],
      ['report', lost.key, 'no task'],
      ['draft', made.id, 'site'],
    ])
    expect(isReportKey(r.key)).toBe(true)
    expect(isReportKey(made.id)).toBe(false)
  })
  it('the notes Jake wrote come last, by their first words, with the row each is about; five show until all are asked for', () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({ id: `n${i}`, date: '', text: `note ${i}\nmore`, ...(i === 0 && { node: 8 }) }))
    const doc = sanitizeDoc({ ...made.doc, notes: [...notes, ...made.doc.notes] })
    const all = inboxLines(doc, [r])
    expect(all.map((l) => l.kind)).toEqual(['report', 'draft', ...Array(8).fill('note')])
    expect(lineName(all[2])).toBe('note 0')
    expect(all[2]).toMatchObject({ about: { id: 8 } })
    expect(shownLines(all, false)).toHaveLength(2 + NOTES_SHOWN)
    expect(shownLines(all, true)).toBe(all)
    expect(shownLines(lines, false)).toBe(lines)
  })
  it('nextLine: the line below, else the one above, else none', () => {
    expect(nextLine(lines, r.key)).toBe(lost.key)
    expect(nextLine(lines, made.id)).toBe(lost.key)
    expect(nextLine(lines.slice(0, 1), r.key)).toBeNull()
    expect(nextLine(lines, 'gone')).toBeNull()
  })
})

it('ageWord: one unit, and nothing for a report with no time', () => {
  const now = 1_800_000_000_000
  const of = (ms: number) => ageWord(now - ms, now)
  expect([of(-5000), of(30_000), of(4 * 60_000), of(2.5 * 3_600_000), of(50 * 3_600_000)]).toEqual(['now', 'now', '4m', '2h', '2d'])
  expect(ageWord(0, now)).toBe('')
})
