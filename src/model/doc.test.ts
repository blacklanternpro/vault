import { describe, expect, it } from 'vitest'
import {
  addNode,
  claim,
  DOC_SCHEMA,
  highId,
  nextId,
  withSeq,
  isWaiting,
  addNote,
  boardCards,
  byId,
  cardHits,
  cardOf,
  childrenOf,
  daysUntil,
  depthOf,
  eventsSince,
  linesOf,
  logEvent,
  MAX_DEPTH,
  MAX_ID,
  staleCards,
  trailOf,
  restoreNote,
  restoreRemoved,
  dockCard,
  hitchNote,
  indentNode,
  kindOf,
  moveCard,
  moveNote,
  outdentNode,
  progressOf,
  pullCard,
  removeNode,
  removeNote,
  sanitizeDoc,
  searchPaths,
  setNoteText,
  setStatus,
  shiftNode,
  toggleDone,
  topRows,
  addTrees,
  reparentNode,
  editRows,
  removeRows,
  updateNode,
} from './doc'
import { seedDoc } from './seed'
import { MAX_EVENTS, type Doc } from './types'

function tiny(): Doc {
  return sanitizeDoc({
    nodes: [
      { id: 1, title: 'proj', status: 'none', parent: null },
      { id: 2, title: 'TASK A', status: 'active', parent: 1 },
      { id: 3, title: 'line one', status: 'done', parent: 2 },
      { id: 4, title: 'line two', status: 'pending', parent: 2 },
      { id: 5, title: 'TASK B', status: 'pending', parent: 1 },
      { id: 6, title: 'other', status: 'none', parent: null },
    ],
    notes: [{ id: 'a', date: '01.01.26', text: 'hitched', node: 3 }],
  })
}

describe('reading the graph', () => {
  it('knows projects, tasks and subtasks by depth', () => {
    const d = tiny()
    expect(kindOf(d, 1)).toBe('project')
    expect(kindOf(d, 2)).toBe('task')
    expect(kindOf(d, 3)).toBe('subtask')
  })

  it('puts tasks and loose subtasks on the board', () => {
    const d = pullCard(tiny(), 4, 'rnd')
    expect(boardCards(d, null).map((n) => n.id)).toEqual([2, 4, 5])
    expect(boardCards(d, 6)).toEqual([])
    expect(cardOf(d, 3)?.id).toBe(2)
    expect(cardOf(d, 4)?.id).toBe(4)
  })

  it('counts subtask progress', () => {
    expect(progressOf(tiny(), 2)).toEqual({ done: 1, total: 2 })
  })

  it('finds cards by a subtask or description hit, and keeps the path to it', () => {
    const d = updateNode(tiny(), 5, { body: 'has the word zebra' })
    expect([...cardHits(d, 'line two')]).toEqual([2])
    expect([...cardHits(d, 'ZEBRA')]).toEqual([5])
    expect([...searchPaths(d, 'line two')].sort()).toEqual([1, 2, 4])
  })
})

describe('writing', () => {
  it('never mutates the doc it was given', () => {
    const d = tiny()
    const before = JSON.stringify(d)
    updateNode(d, 2, { title: 'x' })
    moveCard(d, 2, 'done')
    removeNode(d, 1)
    indentNode(d, 5)
    expect(JSON.stringify(d)).toBe(before)
  })

  it('adds with the right default status for where it lands', () => {
    let r = addNode(tiny(), { parent: null, title: 'new proj' })
    expect(byId(r.doc, r.id)?.status).toBe('none')
    r = addNode(tiny(), { parent: 1, title: 'new task' })
    expect(byId(r.doc, r.id)?.status).toBe('pending')
    r = addNode(tiny(), { parent: 2, title: 'line', before: 4 })
    expect(childrenOf(r.doc, 2).map((n) => n.title)).toEqual(['line one', 'line', 'line two'])
  })

  it('moving a card does not touch its subtasks', () => {
    const d = moveCard(tiny(), 2, 'pending')
    expect(byId(d, 2)?.status).toBe('pending')
    expect(byId(d, 3)?.status).toBe('done')
    expect(byId(d, 4)?.status).toBe('pending')
    const back = moveCard(d, 2, 'active')
    expect(byId(back, 3)?.status).toBe('done')
  })

  it('toggles a subtask between done and not', () => {
    const d = toggleDone(tiny(), 4)
    expect(byId(d, 4)?.status).toBe('done')
    expect(byId(toggleDone(d, 4), 4)?.status).toBe('pending')
  })

  it('removes a subtree and unhitches notes into it', () => {
    const d = removeNode(tiny(), 2)
    expect(d.nodes.map((n) => n.id)).toEqual([1, 5, 6])
    expect(d.notes[0].node).toBeUndefined()
  })

  it('indents under the sibling above and outdents back after the old parent', () => {
    const d = indentNode(tiny(), 5)
    expect(byId(d, 5)?.parent).toBe(2)
    expect(kindOf(d, 5)).toBe('subtask')
    const out = outdentNode(d, 5)
    expect(byId(out, 5)?.parent).toBe(1)
    expect(childrenOf(out, 1).map((n) => n.id)).toEqual([2, 5])
  })

  it('a task outdented to a project and back keeps its lane; a bare project indented lands in PENDING', () => {
    const active = outdentNode(tiny(), 2)
    expect(kindOf(active, 2)).toBe('project')
    const back = indentNode(active, 2)
    expect(kindOf(back, 2)).toBe('task')
    expect(byId(back, 2)?.status).toBe('active')
    const proj = indentNode(tiny(), 6)
    expect(byId(proj, 6)?.parent).toBe(1)
    expect(byId(proj, 6)?.status).toBe('pending')
  })

  it('cannot indent the first child or outdent a project', () => {
    const d = tiny()
    expect(indentNode(d, 2)).toBe(d)
    expect(outdentNode(d, 1)).toBe(d)
  })

  it('shifts among siblings', () => {
    const d = shiftNode(tiny(), 5, -1)
    expect(childrenOf(d, 1).map((n) => n.id)).toEqual([5, 2])
    expect(childrenOf(shiftNode(d, 5, 1), 1).map((n) => n.id)).toEqual([2, 5])
  })

  it('pulls a subtask loose and docks it back', () => {
    const pulled = pullCard(tiny(), 4, 'rnd')
    expect(byId(pulled, 4)).toMatchObject({ loose: true, status: 'rnd', parent: 2 })
    const docked = dockCard(pulled, 4, 5)
    expect(byId(docked, 4)).toMatchObject({ parent: 5 })
    expect(byId(docked, 4)?.loose).toBeUndefined()
  })

  it('refuses to dock a node into its own subtree', () => {
    const d = tiny()
    expect(dockCard(d, 2, 3)).toBe(d)
  })

  it('keeps notes by id through edits and reorders', () => {
    let { doc, id } = addNote(tiny(), '')
    doc = setNoteText(doc, id, 'line one\nline two "quoted"')
    doc = moveNote(doc, 1, 0)
    expect(doc.notes[0]).toMatchObject({ id, text: 'line one\nline two "quoted"' })
    doc = hitchNote(doc, id, 5)
    expect(doc.notes[0].node).toBe(5)
    doc = removeNote(doc, id)
    expect(doc.notes.map((n) => n.id)).toEqual(['a'])
  })
})

describe('restoring after a delete', () => {
  it('puts the deleted subtree back without undoing later changes', () => {
    const before = tiny()
    const after = removeNode(before, 2)
    const later = moveCard(after, 5, 'done')
    const back = restoreRemoved(later, before, [2, 3, 4])
    expect(childrenOf(back, 1).map((n) => n.id)).toEqual([2, 5])
    expect(childrenOf(back, 2).map((n) => n.id)).toEqual([3, 4])
    expect(byId(back, 5)?.status).toBe('done')
    expect(back.notes[0].node).toBe(3)
  })

  it('a note comes back where it was', () => {
    let doc = addNote(tiny(), 'two').doc
    const id = doc.notes[1].id
    const after = removeNote(doc, id)
    doc = restoreNote(after, doc, id)
    expect(doc.notes.map((n) => n.text)).toEqual(['hitched', 'two'])
  })

  it('nested lines are counted and listed in tree order', () => {
    const d = addNode(tiny(), { parent: 3, title: 'deeper' }).doc
    expect(linesOf(d, 2).map((l) => [l.node.title, l.depth])).toEqual([
      ['line one', 1],
      ['deeper', 2],
      ['line two', 1],
    ])
    expect(progressOf(d, 2)).toEqual({ done: 1, total: 3 })
  })
})

describe('sanitizing', () => {
  it('repairs bad statuses, dangling parents, duplicate ids and cycles', () => {
    const d = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'weird', parent: null },
        { id: 2, title: 'a', status: 'active', parent: 99 },
        { id: 2, title: 'dup', status: 'done', parent: 1 },
        { id: 7, title: 'x', status: 'done', parent: 8 },
        { id: 8, title: 'y', status: 'done', parent: 7 },
        'junk',
      ],
      notes: [{ text: 'no id' }, { id: 'n', text: 't', node: 404 }],
    })
    expect(byId(d, 2)?.parent).toBeNull()
    expect(d.nodes.filter((n) => n.title === 'dup')[0].id).not.toBe(2)
    expect(d.nodes.every((n) => n.parent == null || byId(d, n.parent))).toBe(true)
    expect(d.notes[0].id).toBeTruthy()
    expect(d.notes[1].node).toBeUndefined()
  })

  it('replaces unsafe ids and cuts runaway depth', () => {
    const d = sanitizeDoc({
      nodes: [
        { id: Number.MAX_SAFE_INTEGER + 1, title: 'huge', status: 'none', parent: null },
        { id: Infinity, title: 'inf', status: 'none', parent: null },
        { id: -3, title: 'neg', status: 'none', parent: null },
      ],
      notes: [],
    })
    expect(d.nodes.every((n) => Number.isSafeInteger(n.id) && n.id > 0 && n.id <= MAX_ID)).toBe(true)
    expect(new Set(d.nodes.map((n) => n.id)).size).toBe(3)
    const made = addNode(d, { parent: d.nodes[0].id, title: 'child' })
    expect(made.id).not.toBe(d.nodes[0].id)

    const chain = Array.from({ length: 3000 }, (_, i) => ({ id: i + 1, title: `n${i}`, status: 'pending', parent: i === 0 ? null : i }))
    const deep = sanitizeDoc({ nodes: chain, notes: [] })
    expect(Math.max(...deep.nodes.map((n) => depthOf(deep, n.id)))).toBeLessThanOrEqual(MAX_DEPTH)
  })

  it('throws on something that is not a document at all', () => {
    expect(() => sanitizeDoc('nope')).toThrow()
    expect(() => sanitizeDoc({ foo: 1 })).toThrow()
  })

  it('the seed is valid as shipped', () => {
    const s = seedDoc()
    expect(sanitizeDoc(JSON.parse(JSON.stringify(s)))).toEqual(s)
  })
})

describe('night shift and handoff fields', () => {
  it('due, next, left-off, links, tonight round-trip and clear', () => {
    let d = updateNode(tiny(), 2, { due: '2026-11-07', next: 'wire the form', leftOff: 'hero done', links: [{ label: '', url: 'https://github.com/x/y' }, { label: 'bad', url: 'javascript:alert(1)' }], tonight: true })
    const n = byId(d, 2)!
    expect(n.due).toBe('2026-11-07')
    expect(n.next).toBe('wire the form')
    expect(n.links).toEqual([{ label: 'github.com', url: 'https://github.com/x/y' }])
    expect(n.tonight).toBe(true)
    expect(sanitizeDoc(JSON.parse(JSON.stringify(d)))).toEqual(d)
    d = updateNode(d, 2, { due: 'not a date', next: '', links: [], tonight: false })
    const m = byId(d, 2)!
    expect(m.due).toBeUndefined()
    expect(m.next).toBeUndefined()
    expect(m.links).toBeUndefined()
    expect(m.tonight).toBeUndefined()
  })

  it('a project cannot be on the shelf; a task outdented to a project drops off it', () => {
    const d = outdentNode(updateNode(tiny(), 2, { tonight: true }), 2)
    expect(byId(d, 2)?.tonight).toBeUndefined()
  })

  it('logs a trail, reads it per task and since a time, and caps it', () => {
    let d = logEvent(tiny(), 'moved', 'to ACTIVE', 2, 1000)
    d = logEvent(d, 'ticked', 'line one', 3, 2000)
    d = logEvent(d, 'note', 'board note', undefined, 3000)
    expect(trailOf(d, 2).map((e) => e.text)).toEqual(['to ACTIVE'])
    expect(eventsSince(d, 1500).map((e) => e.at)).toEqual([3000, 2000])
    expect(eventsSince(d, 2500).length).toBe(1)
    for (let i = 0; i < MAX_EVENTS + 5; i++) d = logEvent(d, 'note', `n${i}`, undefined, 5000 + i)
    expect(d.events.length).toBe(MAX_EVENTS)
    expect(sanitizeDoc(JSON.parse(JSON.stringify(d)))).toEqual(d)
  })

  it('deleting a task keeps its trail but drops the pointer when sanitized', () => {
    const d = removeNode(logEvent(tiny(), 'moved', 'x', 2), 2)
    const back = sanitizeDoc(JSON.parse(JSON.stringify(d)))
    expect(back.events[0].node).toBeUndefined()
  })

  it('stale and due helpers', () => {
    const now = Date.UTC(2026, 10, 2)
    const d = updateNode(updateNode(tiny(), 2, { touched: now - 20 * 86_400_000 }), 5, { touched: now - 2 * 86_400_000 })
    expect(staleCards(d, 14, now).map((n) => n.id)).toEqual([2])
    expect(daysUntil('2026-11-07', new Date(2026, 10, 2))).toBe(5)
    expect(daysUntil('2026-11-01', new Date(2026, 10, 2))).toBe(-1)
  })
})

describe('start, prompt and by', () => {
  const base = () => sanitizeDoc({ nodes: [{ id: 1, title: 'P', status: 'none', parent: null }] })

  it('addNode stores due, next, start and by; an invalid start is dropped', () => {
    const r = addNode(base(), { parent: 1, title: 't', due: '2026-12-12', next: 'call petra', start: '2026-12-11', by: 'claude' })
    expect(byId(r.doc, r.id)).toMatchObject({ due: '2026-12-12', next: 'call petra', start: '2026-12-11', by: 'claude' })
    const bad = addNode(base(), { parent: 1, title: 't', start: '12/11' })
    expect(byId(bad.doc, bad.id)?.start).toBeUndefined()
  })

  it('updateNode clears start with an empty string and caps prompt at 20,000 characters', () => {
    const r = addNode(base(), { parent: 1, title: 't', start: '2026-12-11' })
    const cleared = updateNode(r.doc, r.id, { start: '' })
    expect(byId(cleared, r.id)).not.toHaveProperty('start')
    const long = updateNode(r.doc, r.id, { prompt: 'x'.repeat(30000) })
    expect(byId(long, r.id)?.prompt).toHaveLength(20000)
    expect(byId(updateNode(long, r.id, { prompt: '' }), r.id)).not.toHaveProperty('prompt')
  })

  it('claim removes by, and returns the identical doc when there is none', () => {
    const r = addNode(base(), { parent: 1, title: 't', by: 'claude' })
    const claimed = claim(r.doc, r.id)
    expect(byId(claimed, r.id)).not.toHaveProperty('by')
    expect(claim(claimed, r.id)).toBe(claimed)
    expect(claim(claimed, 999)).toBe(claimed)
  })

  it('isWaiting is true only when start is later than today', () => {
    const n = { id: 2, title: 't', status: 'pending', parent: 1 } as const
    expect(isWaiting({ ...n, start: '2026-12-11' }, '2026-12-10')).toBe(true)
    expect(isWaiting({ ...n, start: '2026-12-10' }, '2026-12-10')).toBe(false)
    expect(isWaiting({ ...n }, '2026-12-10')).toBe(false)
  })

  it('DOC_SCHEMA is 3: the schema that keeps start, prompt, by and the id counter', () => {
    expect(DOC_SCHEMA).toBe(3)
  })

  it('sanitizeDoc keeps a valid start, prompt and by, and drops the rest', () => {
    const good = sanitizeDoc({ nodes: [{ id: 1, title: 'a', status: 'none', parent: null, start: '2026-12-11', prompt: 'go', by: 'claude' }] })
    expect(good.nodes[0]).toMatchObject({ start: '2026-12-11', prompt: 'go', by: 'claude' })
    const bad = sanitizeDoc({ nodes: [{ id: 1, title: 'a', status: 'none', parent: null, start: 'soon', prompt: 5, by: 'jake' }] })
    expect(bad.nodes[0]).not.toHaveProperty('start')
    expect(bad.nodes[0]).not.toHaveProperty('prompt')
    expect(bad.nodes[0]).not.toHaveProperty('by')
  })
})

describe('topRows', () => {
  // Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8, MARKET RESEARCH 13.
  it('keeps the ids that still exist and have no ancestor among them, in doc order', () => {
    expect(topRows(seedDoc(), [5, 2, 1, 13, 99])).toEqual([1, 13]) // 2 and 5 sit inside 1; 99 is gone
    expect(topRows(seedDoc(), [5, 8, 2])).toEqual([2, 8]) // 5 rides with 2
    expect(topRows(seedDoc(), [])).toEqual([])
  })
})

describe('addTrees', () => {
  // Seed ids: brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11.
  it('makes whole subtrees with new ids, the top rows under the parent just before `before`', () => {
    const made = addTrees(seedDoc(), [{ title: 'A', status: 'active', kids: [{ title: 'a1', status: 'done' }] }, { title: 'B' }], 9, 10)
    expect(childrenOf(made.doc, 9).map((n) => n.title)).toEqual(['A', 'B', 'UPDATE BRANDING', 'DESIGN EXPLORATION'])
    expect(childrenOf(made.doc, made.ids[0]).map((n) => [n.title, n.status])).toEqual([['a1', 'done']])
    expect([made.ids.length, addTrees(seedDoc(), [{ title: 'x' }], 999).ids.length]).toEqual([3, 0])
  })
  it('ids are every row made, top down, all new; null or missing `before` is last; a gone parent changes nothing', () => {
    const doc = seedDoc()
    const made = addTrees(doc, [{ title: 'A', kids: [{ title: 'a1', kids: [{ title: 'a11' }] }, { title: 'a2' }] }], 9)
    expect(made.ids.map((id) => byId(made.doc, id)!.title)).toEqual(['A', 'a1', 'a11', 'a2'])
    expect(made.ids.every((id) => byId(doc, id) === undefined)).toBe(true)
    expect(childrenOf(made.doc, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'A'])
    expect(childrenOf(addTrees(doc, [{ title: 'A' }], 9, null).doc, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'A'])
    const gone = addTrees(doc, [{ title: 'x' }], 999)
    expect(gone.doc).toBe(doc)
    expect(doc.nodes).toHaveLength(seedDoc().nodes.length) // the doc it was given is untouched
  })
  it('a `before` that is not under the parent puts them last; a null parent makes folders', () => {
    const made = addTrees(seedDoc(), [{ title: 'A' }], 9, 2)
    expect(childrenOf(made.doc, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'A'])
    const top = addTrees(seedDoc(), [{ title: 'clients', status: 'none', kids: [{ title: 'HARBOUR' }] }], null, 9)
    expect(childrenOf(top.doc, null).map((n) => n.title)).toEqual(['homepage', 'clients', 'brand', 'research', 'vault-worldwide', 'archive'])
    expect(byId(top.doc, top.ids[1])).toMatchObject({ title: 'HARBOUR', status: 'pending', parent: top.ids[0] })
  })
  it('carries the fields a seed gives, kept as updateNode keeps them; normalizes once (a folder made a task gets a lane)', () => {
    const made = addTrees(
      seedDoc(),
      [{ title: 'old folder', status: 'none', body: 'b', urgent: true, due: '2026-12-11', start: 'nope', next: 'n', leftOff: 'l', prompt: 'p', links: [{ label: '', url: 'https://x.dev/a' }, { label: 'bad', url: 'javascript:1' }] }],
      2,
    )
    expect(byId(made.doc, made.ids[0])).toEqual({ id: made.ids[0], title: 'old folder', status: 'pending', parent: 2, body: 'b', urgent: true, due: '2026-12-11', next: 'n', leftOff: 'l', prompt: 'p', links: [{ label: 'x.dev', url: 'https://x.dev/a' }] })
  })
  it('makes nothing deeper than MAX_DEPTH', () => {
    const nodes = Array.from({ length: MAX_DEPTH + 1 }, (_, i) => ({ id: i + 1, title: `d${i}`, status: i ? 'pending' : 'none', parent: i ? i : null }))
    const deep = sanitizeDoc({ nodes, notes: [] })
    expect(depthOf(deep, MAX_DEPTH + 1)).toBe(MAX_DEPTH)
    expect(addTrees(deep, [{ title: 'x' }], MAX_DEPTH + 1).ids).toEqual([])
    const one = addTrees(deep, [{ title: 'x', kids: [{ title: 'too deep' }] }], MAX_DEPTH)
    expect(one.ids.map((id) => byId(one.doc, id)!.title)).toEqual(['x'])
  })
})

describe('editRows', () => {
  // Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8, UPDATE BRANDING 10.
  const AT = 1_765_000_000_000
  it('applies every edit to one copy, trail lines in order: what one edit at a time gives', () => {
    const doc = sanitizeDoc({ ...seedDoc(), nodes: seedDoc().nodes.map((n) => (n.id === 8 ? { ...n, by: 'claude' as const } : n)) })
    const out = editRows(
      doc,
      [
        { id: 8, status: 'dusted', claim: true, touch: [8], event: { kind: 'moved', text: '→ DUSTED', node: 8 } },
        { id: 5, status: 'rnd', loose: true, touch: [5], event: { kind: 'moved', text: 'pulled → R&D', node: 5 } },
        { id: 6, status: 'done', touch: [6, 2], event: { kind: 'ticked', text: 'ticked “Design high-fidelity mockups”', node: 2 } },
      ],
      AT,
    )
    let one = updateNode(setStatus(doc, 8, 'dusted'), 8, { touched: AT })
    one = claim(one, 8)
    one = logEvent(one, 'moved', '→ DUSTED', 8, AT)
    one = updateNode(pullCard(one, 5, 'rnd'), 5, { touched: AT })
    one = logEvent(one, 'moved', 'pulled → R&D', 5, AT)
    one = updateNode(updateNode(setStatus(one, 6, 'done'), 6, { touched: AT }), 2, { touched: AT })
    one = logEvent(one, 'ticked', 'ticked “Design high-fidelity mockups”', 2, AT)
    expect(out).toEqual(one)
    expect(doc).toEqual(sanitizeDoc({ ...seedDoc(), nodes: seedDoc().nodes.map((n) => (n.id === 8 ? { ...n, by: 'claude' as const } : n)) }))
  })
  it('skips a row that is gone, never gives a folder a lane, and keeps the trail under its cap', () => {
    const out = editRows(seedDoc(), [{ id: 99, status: 'rnd', touch: [99] }, { id: 1, status: 'rnd' }], AT)
    expect(out.nodes).toEqual(seedDoc().nodes)
    const full = { ...seedDoc(), events: Array.from({ length: MAX_EVENTS }, (_, i) => ({ at: i, kind: 'note' as const, text: `e${i}` })) }
    const capped = editRows(full, [{ id: 8, status: 'rnd', event: { kind: 'moved', text: '→ R&D', node: 8 } }], AT)
    expect(capped.events).toHaveLength(MAX_EVENTS)
    expect(capped.events.at(-1)).toEqual({ at: AT, kind: 'moved', text: '→ R&D', node: 8 })
  })
  it('no edits: the same doc', () => {
    const doc = seedDoc()
    expect(editRows(doc, [], AT)).toBe(doc)
  })
})

describe('editRows: fields, moves and places, on one copy', () => {
  // Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8, brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11, research 12.
  const AT = 1_765_000_000_000
  /** Shifted among its siblings until it sits just above `before`: what the registry's placeAbove does. */
  const above = (doc: Doc, id: number, before: number): Doc => {
    for (let d = doc; ; ) {
      const sibs = childrenOf(d, byId(d, id)!.parent).map((n) => n.id)
      const a = sibs.indexOf(id)
      const b = sibs.indexOf(before)
      if (b === a + 1) return d
      d = shiftNode(d, id, b > a ? 1 : -1)
    }
  }
  it('a patch sets and clears fields as updateNode does', () => {
    const doc = updateNode(updateNode(seedDoc(), 10, { tonight: true, start: '2026-12-01' }), 8, { urgent: true })
    const out = editRows(
      doc,
      [
        { id: 8, patch: { urgent: false, due: '2026-12-11' }, touch: [8] },
        { id: 10, patch: { tonight: false, start: '' } },
        { id: 11, patch: { urgent: true, tonight: true, due: 'soon' } },
      ],
      AT,
    )
    const one = updateNode(updateNode(updateNode(doc, 8, { urgent: false, due: '2026-12-11', touched: AT }), 10, { tonight: false, start: '' }), 11, { urgent: true, tonight: true, due: 'soon' })
    expect(out).toEqual(one)
  })
  it('reparent moves the row and what is under it as reparentNode does, then places it as placeAbove does; dock as dockCard does', () => {
    const doc = pullCard(seedDoc(), 5, 'rnd') // 5 is loose
    const out = editRows(
      doc,
      [
        { id: 2, reparent: 9, before: 10, claim: true, touch: [2] },
        { id: 13, reparent: 9 },
        { id: 8, reparent: null },
      ],
      AT,
    )
    let one = above(reparentNode(doc, 2, 9), 2, 10)
    one = updateNode(one, 2, { touched: AT })
    one = reparentNode(reparentNode(one, 13, 9), 8, null)
    expect(out).toEqual(one)
    expect(editRows(doc, [{ id: 5, dock: 8 }], AT)).toEqual(dockCard(doc, 5, 8))
  })
  it('a lane with a place, as moveCard places a card', () => {
    const out = editRows(seedDoc(), [{ id: 14, status: 'pending', before: 8 }, { id: 13, status: 'pending', before: 8 }], AT)
    expect(out).toEqual(moveCard(moveCard(seedDoc(), 14, 'pending', 8), 13, 'pending', 8))
  })
})

describe('removeRows', () => {
  const AT = 1_765_000_000_000
  const line = (n: { title: string }) => `deleted “${n.title}”`
  it('takes rows and everything under them on one copy, a trail line each: what one at a time gives', () => {
    const doc = addNote(seedDoc(), 'pinned').doc
    const pinned = hitchNote(doc, doc.notes.at(-1)!.id, 5)
    const out = removeRows(pinned, [13, 2, 5], AT, line) // 5 rides with 2
    let one = logEvent(removeNode(pinned, 2), 'deleted', 'deleted “SITE REDESIGN”', undefined, AT)
    one = logEvent(removeNode(one, 13), 'deleted', 'deleted “MARKET RESEARCH”', undefined, AT)
    expect(out).toEqual(one)
    expect(out.notes.at(-1)!.node).toBeUndefined()
  })
  it('nothing there: the same doc', () => {
    const doc = seedDoc()
    expect(removeRows(doc, [99], AT, line)).toBe(doc)
  })
})

describe('the id counter', () => {
  const three = (): Doc =>
    sanitizeDoc({
      nodes: [
        { id: 1, title: 'harbour', status: 'none', parent: null },
        { id: 2, title: 'KILN', status: 'pending', parent: 1 },
        { id: 3, title: 'OLD TASK', status: 'pending', parent: 1 },
      ],
    })

  it('an id is never reused after the highest row is deleted', () => {
    const removers: Array<(d: Doc) => Doc> = [(d) => removeNode(d, 3), (d) => removeRows(d, [3], 5, () => 'deleted')]
    for (const remove of removers) {
      const gone = remove(three())
      expect(addNode(gone, { parent: 1, title: 'new' }).id).toBe(4)
      expect(addTrees(gone, [{ title: 'new', kids: [{ title: 'under' }] }], 1).ids).toEqual([4, 5])
    }
  })

  it('a doc built by hand, with no counter yet, is counted before the delete too', () => {
    const { seq, ...bare } = three()
    expect(seq).toBe(3)
    expect(addNode(removeNode(bare, 3), { parent: 1, title: 'new' }).id).toBe(4)
  })

  it('a new row has an empty trail after the last one was deleted', () => {
    let d = logEvent(three(), 'report', 'an agent was here', 3, 10)
    d = removeRows(d, [3], 20, (n) => `deleted "${n.title}"`)
    const made = addNode(d, { parent: 1, title: 'SEND THE INVOICE' })
    d = logEvent(made.doc, 'created', 'created', made.id, 30)
    expect(d.events.filter((e) => e.node === made.id).map((e) => e.text)).toEqual(['created'])
  })

  it('an old save starts its counter above ids its trail remembers', () => {
    const d = sanitizeDoc({ nodes: [{ id: 1, title: 'harbour', status: 'none', parent: null }], events: [{ at: 5, kind: 'moved', text: 'x', node: 9 }] })
    expect(d.events[0]).not.toHaveProperty('node')
    expect(nextId(d)).toBe(10)
    // A line past the cap, or one that is dropped, still counts.
    const old = Array.from({ length: MAX_EVENTS + 1 }, (_, i) => ({ at: i, kind: 'note', text: 'n', node: i === 0 ? 40 : 1 }))
    expect(nextId(sanitizeDoc({ nodes: [{ id: 1, title: 'a', status: 'none', parent: null }], events: old }))).toBe(41)
    expect(nextId(sanitizeDoc({ nodes: [{ id: 1, title: 'a', status: 'none', parent: null }], events: [{ at: 1, kind: 'gone-kind', text: 'n', node: 7 }] }))).toBe(8)
  })

  it('a row renumbered on the way in does not take an id the board has handed out', () => {
    const d = sanitizeDoc({ nodes: [{ id: 1, title: 'a', status: 'none', parent: null }, { id: 1, title: 'dup', status: 'none', parent: null }], seq: 8 })
    expect(d.nodes.map((n) => n.id)).toEqual([1, 9])
    expect(d.seq).toBe(9)
  })

  it('a counter that is no use as one is read past', () => {
    const nodes = [{ id: 4, title: 'a', status: 'none', parent: null }]
    for (const seq of [undefined, null, '9', 2, -1, 9.5, Number.NaN, MAX_ID, MAX_ID + 5]) expect(nextId(sanitizeDoc({ nodes, seq }))).toBe(5)
    // A bogus one never leaves a board that cannot be read back after its next row.
    const events = [{ at: 1, kind: 'note', text: 'n', node: MAX_ID }]
    const made = addNode(sanitizeDoc({ nodes, events, seq: MAX_ID }), { parent: null, title: 'b' }).doc
    expect(sanitizeDoc(JSON.parse(JSON.stringify(made)))).toEqual(made)
  })

  it('a row with a huge id does not leave a board that cannot be read back after its next row', () => {
    for (const id of [MAX_ID, MAX_ID - 1, 1_766_000_000_000]) {
      const raw = {
        nodes: [{ id, title: 'F', status: 'none', parent: null }, { id: 2, title: 'kid', status: 'pending', parent: id }],
        notes: [{ id: 'n', date: '', text: 'x', node: id }],
        events: [{ at: 1, kind: 'note', text: 'l', node: id }],
      }
      const d = sanitizeDoc(raw)
      // Renumbered, and what pointed at it follows.
      const f = d.nodes[0].id
      expect([f, d.nodes[1].id, d.nodes[1].parent, d.notes[0].node, d.events[0].node]).toEqual([3, 2, f, f, f])
      const made = addNode(addNode(d, { parent: f, title: 'b' }).doc, { parent: f, title: 'c' }).doc
      expect(sanitizeDoc(JSON.parse(JSON.stringify(made)))).toEqual(made)
    }
  })

  it('every kind of change carries the counter', () => {
    const d = withSeq(three(), 20)
    const after = [
      updateNode(d, 2, { title: 'x' }), setStatus(d, 2, 'done'), logEvent(d, 'note', 'n'), addNote(d, 'n').doc,
      removeNode(d, 1), editRows(d, [{ id: 2, status: 'rnd' }], 1), reparentNode(d, 3, 2), restoreRemoved(removeNode(d, 3), d, [3]),
    ]
    for (const a of after) expect(highId(a)).toBe(20)
  })

  it('withSeq gives back the same doc when the counter is already there', () => {
    const d = three()
    expect(withSeq(d, 3)).toBe(d)
    expect(withSeq(d, 0)).toBe(d)
    const up = withSeq(d, 7)
    expect(up).toEqual({ ...d, seq: 7 })
    expect(Object.isFrozen(up)).toBe(true)
    expect(d.seq).toBe(3)
  })
})
