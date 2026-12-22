import { describe, expect, it } from 'vitest'
import { byId, claim, logEvent, sanitizeDoc, setStatus, updateNode } from './doc'
import { byFolder, changesWhere, marksOf, sinceSeen, takeAllBack, takeBack, type Change } from './since'
import type { Doc } from './types'
import { push, report, type PushTask } from './verbs'

const AT = Date.parse('2026-12-22T15:12:00Z')
const board = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      { id: 2, title: 'NETWORK MAP', status: 'pending', parent: 1, due: '2026-12-24' },
      { id: 3, title: 'motion pass', status: 'pending', parent: 2 },
      { id: 4, title: 'SALES DECK', status: 'rnd', parent: 1 },
    ],
    notes: [],
    events: [{ at: 1, kind: 'note', text: 'mine', node: 2 }],
  })
const pushed = (doc: Doc, tasks: PushTask[], at = AT, folder = 'harbour', agreed = true) => push(doc, { folder, agreed, tasks }, at).doc
const since = (doc: Doc, was: Doc = board()) => sinceSeen(doc, marksOf(was))
const brief = (list: Change[]) => list.map((c) => `${c.kind} ${c.folder}/${c.name} ${c.act.do}${c.act.do === 'add' ? ` ${c.act.rows.length}` : ''}`)
/** What the rows say, without when they were touched. */
const rows = (d: Doc) => d.nodes.map(({ touched: _, ...n }) => n)

describe('what Claude did', () => {
  it('a new task is one thing with its subtasks and dates; each tick, field and lane is one of its own', () => {
    const doc = pushed(board(), [
      { title: 'PRESS KIT', due: '2027-01-30', subtasks: ['logo', 'photos'] },
      { title: 'NETWORK MAP', next: 'call petra', subtasks: ['legend', 'edges', { title: 'motion pass', done: true }] },
      { title: 'SALES DECK', status: 'active' },
    ])
    expect(brief(since(doc))).toEqual(['added harbour/PRESS KIT add 1', 'changed harbour/NETWORK MAP field', 'added harbour/NETWORK MAP add 2', 'ticked harbour/NETWORK MAP tick', 'changed harbour/SALES DECK lane'])
  })
  it('what waits for a yes is there too, and folders are grouped as they come', () => {
    const doc = pushed(pushed(board(), [{ title: 'NETWORK MAP', due: '2027-01-30' }]), [{ title: 'ALT TEXT', subtasks: ['home'] }], AT + 1, 'kiln', false)
    expect(brief(since(doc))).toEqual(['waiting harbour/NETWORK MAP ask', 'waiting kiln/ALT TEXT proposal'])
    expect(byFolder(since(doc)).map((g) => [g.folder, g.changes.length])).toEqual([['harbour', 1], ['kiln', 1]])
  })
  it('is only what Claude signed, whatever the clock says: seen is what was on the board', () => {
    let doc = logEvent(board(), 'created', 'agent: created "X" in harbour/', 2, AT)
    doc = logEvent(doc, 'moved', '→ ACTIVE', 2, AT)
    expect(since(doc)).toEqual([])
    const late = pushed(doc, [{ title: 'EARLY', subtasks: [] }], 5)
    expect(brief(since(late, doc))).toEqual(['added harbour/EARLY add 1'])
    expect(since(late, late)).toEqual([])
  })
  it('text on the board is only ever text: a note that reads like a change is a note', () => {
    const doc = report(board(), 'NETWORK MAP', { note: 'due to rain, "created" in x' }, AT).doc
    expect(brief(since(doc))).toEqual(['changed harbour/NETWORK MAP note'])
  })
})

describe('taking one thing back', () => {
  const only = (doc: Doc, was?: Doc) => since(doc, was)[0]
  it.each<[string, PushTask]>([
    ['a new task', { title: 'PRESS KIT', due: '2027-01-30', next: 'x', subtasks: ['logo', { title: 'photos', done: true }] }],
    ['subtasks added', { title: 'NETWORK MAP', subtasks: ['legend', 'edges'] }],
    ['a tick', { title: 'NETWORK MAP', subtasks: [{ title: 'motion pass', done: true }] }],
    ['a next step', { title: 'NETWORK MAP', next: 'call (was it) petra' }],
    ['a description', { title: 'NETWORK MAP', body: 'why\nit matters' }],
    ['a lane', { title: 'SALES DECK', status: 'active' }],
    ['a finish', { title: 'SALES DECK', status: 'done' }],
  ])('%s leaves the rows as they were, with a line on the trail, and is not listed again', (_, task) => {
    const doc = pushed(board(), [task])
    const back = takeBack(doc, only(doc), AT + 9)
    expect(back.no).toBeUndefined()
    expect(rows(back.doc!)).toEqual(rows(board()))
    expect(back.doc!.events.some((e) => e.text.startsWith('took back'))).toBe(true)
    expect(since(back.doc!)).toEqual([])
  })
  it('a folder made for it goes when it is empty again, never while something is in it', () => {
    const doc = pushed(board(), [{ title: 'Glaze' }, { title: 'Fire' }], AT, 'kiln')
    const [glaze, fire] = since(doc)
    const one = takeBack(doc, glaze, AT + 1).doc!
    expect(one.nodes.some((n) => n.title === 'kiln')).toBe(true)
    expect(rows(takeBack(one, fire, AT + 2).doc!)).toEqual(rows(board()))
  })
  it('a value of Claude’s own that it changed goes back to the one before, then to nothing', () => {
    const first = pushed(board(), [{ title: 'SALES DECK', due: '2027-01-01', next: 'one' }])
    const doc = pushed(first, [{ title: 'SALES DECK', due: '2027-02-02', next: 'two' }], AT + 1)
    const later = since(doc, first)
    expect(later).toHaveLength(2)
    const back = later.reduce((d, c) => takeBack(d, c, AT + 5).doc!, doc)
    expect(byId(back, 4)).toMatchObject({ due: '2027-01-01', next: 'one' })
    expect(rows(takeAllBack(doc, since(doc), AT + 5).doc)).toEqual(rows(board()))
  })
  it('what he turned down that way is not put straight back', () => {
    const doc = pushed(board(), [{ title: 'SALES DECK', due: '2027-01-01' }])
    const back = takeBack(doc, only(doc), AT + 1).doc!
    const again = push(back, { folder: 'harbour', agreed: true, tasks: [{ title: 'SALES DECK', due: '2027-01-01' }] }, AT + 2)
    expect(byId(again.doc, 4)!.due).toBeUndefined()
    expect(again.receipt.text).toContain('due already turned down')
  })
  it('refuses, and says why, where somebody has been since; and changes nothing then', () => {
    const doc = pushed(board(), [{ title: 'PRESS KIT', subtasks: ['logo'] }, { title: 'NETWORK MAP', next: 'call petra', subtasks: ['legend', { title: 'motion pass', done: true }] }])
    const [kit, next, legend, tick] = since(doc)
    const why = (d: Doc, c: Change) => takeBack(d, c, AT + 9).no
    const id = (d: Doc, title: string) => d.nodes.find((n) => n.title === title)!.id
    expect(why(claim(doc, id(doc, 'logo')), kit)).toBe('you have worked on it since')
    expect(why(logEvent(doc, 'note', 'rang them', id(doc, 'PRESS KIT'), AT + 1), kit)).toBe('you have worked on it since')
    expect(why(pushed(doc, [{ title: 'PRESS KIT', subtasks: ['photos'] }], AT + 1), kit)).toBe('claude did more to it since. take that back first')
    expect(why(pushed(doc, [{ title: 'NETWORK MAP', subtasks: [{ title: 'legend', done: true }] }], AT + 1), legend)).toBe('claude did more to it since. take that back first')
    expect(why(updateNode(doc, 2, { next: 'mine now' }), next)).toBe('it says something else now')
    expect(why(setStatus(doc, 3, 'pending'), tick)).toBe('it says something else now')
    const ask = only(pushed(board(), [{ title: 'NETWORK MAP', due: '2027-01-30' }]))
    expect(why(doc, ask)).toBe('it waits for your yes: y or n')
    const twice = pushed(pushed(board(), [{ title: 'SALES DECK', body: 'one' }]), [{ title: 'SALES DECK', body: 'two' }], AT + 1)
    expect(why(twice, since(twice)[1])).toBe('what it said before is only in snapshots')
  })
  it('leaves what came later alone', () => {
    let doc = pushed(board(), [{ title: 'NETWORK MAP', next: 'call petra', subtasks: ['legend'] }])
    const [next] = since(doc)
    doc = updateNode(claim(doc, 2), 2, { title: 'THE MAP', leftOff: 'nodes done' })
    doc = pushed(doc, [{ title: 'THE MAP', start: '2027-01-01' }], AT + 1)
    const back = takeBack(doc, next, AT + 2).doc!
    expect(byId(back, 2)).toMatchObject({ title: 'THE MAP', leftOff: 'nodes done', start: '2027-01-01' })
    expect(byId(back, 2)!.next).toBeUndefined()
    expect(back.nodes.some((n) => n.title === 'legend')).toBe(true)
  })
  it('the lot: newest first, so what rests on another goes before it; what cannot is left and named', () => {
    const first = pushed(board(), [{ title: 'PRESS KIT', subtasks: ['logo'] }, { title: 'SALES DECK', status: 'active' }])
    const doc = pushed(first, [{ title: 'PRESS KIT', due: '2027-01-30', subtasks: ['photos', { title: 'logo', done: true }] }], AT + 1)
    const all = takeAllBack(doc, since(doc), AT + 5)
    expect([all.back, all.left]).toEqual([5, []])
    expect(rows(all.doc)).toEqual(rows(board()))
    const his = setStatus(doc, 4, 'done')
    const some = takeAllBack(his, since(his), AT + 5)
    expect(some.left.map((l) => [l.change.name, l.no])).toEqual([['SALES DECK', 'it says something else now']])
    expect(byId(some.doc, 4)!.status).toBe('done')
  })
  it('the last lot can be listed again by its marks', () => {
    const doc = pushed(board(), [{ title: 'PRESS KIT' }])
    const last = new Set(since(doc).flatMap((c) => c.lines).map((e) => e.text))
    expect(last.size).toBe(1)
    const marks = [...marksOf(doc)]
    expect(changesWhere(doc, (m) => marks.includes(m))).toHaveLength(1)
  })
})
