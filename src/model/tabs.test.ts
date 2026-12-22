import { describe, expect, it } from 'vitest'
import { addNode, byId, sanitizeDoc, updateNode } from './doc'
import { planTab } from './tabs'

const base = sanitizeDoc({ nodes: [{ id: 1, title: 'KILN', status: 'none', parent: null }, { id: 2, title: 'site', status: 'pending', parent: 1 }], notes: [], events: [] })
const mine = updateNode(base, 2, { next: 'mine' })
const theirs = updateNode(base, 2, { title: 'site 2' })

describe('planTab: a board another tab saved', () => {
  it('nothing of ours at stake: taken as it is', () => {
    expect(planTab({ mine: base, unsaved: false, theirs, before: null, since: null })).toEqual({ act: 'take', doc: theirs })
  })

  it('ours went over it since, or is not on disk yet: put together', () => {
    for (const at of [{ unsaved: false, since: mine }, { unsaved: true, since: null }]) {
      const p = planTab({ mine, theirs, before: base, ...at })
      expect(p.act === 'take' && byId(p.doc, 2)).toMatchObject({ title: 'site 2', next: 'mine' })
    }
  })

  it('a third tab’s went over it: that tab puts them together, and word of it is coming', () => {
    expect(planTab({ mine: base, unsaved: false, theirs, before: base, since: mine })).toEqual({ act: 'wait' })
  })

  it('says which ids of ours moved, and when something of theirs lost', () => {
    const p = planTab({
      mine: addNode(updateNode(base, 2, { title: 'ours' }), { parent: 1, title: 'our row' }).doc,
      unsaved: true,
      theirs: addNode(theirs, { parent: 1, title: 'their row' }).doc,
      before: base,
      since: null,
    })
    expect(p).toMatchObject({ act: 'take', moved: new Map([[3, 4]]), clash: true })
  })

  it('with nothing readable before it, neither side’s rows are dropped', () => {
    const p = planTab({ mine: addNode(base, { parent: 1, title: 'our row' }).doc, unsaved: true, theirs: addNode(base, { parent: 1, title: 'their row' }).doc, before: null, since: null })
    expect(p.act === 'take' && p.doc.nodes.map((n) => n.title)).toEqual(expect.arrayContaining(['our row', 'their row']))
  })
})
