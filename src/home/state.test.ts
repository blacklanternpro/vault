import { describe, expect, it } from 'vitest'
import { clipOf } from '../model/clip'
import { removeNode, removeNote } from '../model/doc'
import { addDraft, parseTree } from '../model/draft'
import { seedDoc } from '../model/seed'
import { INITIAL_UI, reduce, type Say, type Ui, type UiEvent } from './state'

/* Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8, brand 9, … archive 20. */

const run = (ui: Ui, ...events: UiEvent[]): Ui => events.reduce(reduce, ui)

describe('INITIAL_UI', () => {
  it('opens on the board with nothing chosen', () => {
    expect(INITIAL_UI).toEqual({
      face: 'board',
      zone: 'board',
      cursor: null,
      cwd: null,
      open: null,
      card: 0,
      folded: [],
      dusted: false,
      edit: null,
      line: '',
      menu: null,
      picker: null,
      confirm: null,
      say: null,
      sheet: null,
      offer: null,
      marks: [],
      clip: null,
      draft: null,
      notes: false,
      filing: null,
    })
  })
})

describe('the offer', () => {
  const offer: Say = { text: "took vault-agent's copy (rev 41). yours is in snapshots", code: 0, act: { label: 'restore mine', run: () => {} } }
  it('an offer outlives the next message; only an offer event clears it', () => {
    const ui = run(INITIAL_UI, { type: 'offer', say: offer }, { type: 'say', say: { text: 'rm X · gone. undo', code: 0 } })
    expect(ui.offer).toBe(offer)
    expect(ui.say).toEqual({ text: 'rm X · gone. undo', code: 0 })
    expect(reduce(ui, { type: 'offer', say: null }).offer).toBeNull()
    expect(reduce(ui, { type: 'offer', say: null }).say).toBe(ui.say)
  })
  it('escape and a sheet leave it; a swap (reset) drops it with the board it was offered on', () => {
    const ui = run(INITIAL_UI, { type: 'offer', say: offer }, { type: 'line', text: 'hero' })
    expect(run(ui, { type: 'escape' }, { type: 'escape' }).offer).toBe(offer)
    expect(reduce(ui, { type: 'sheet', sheet: { kind: 'wire' } }).offer).toBe(offer)
    expect(reduce(ui, { type: 'reset' }).offer).toBeNull()
  })
})

describe('the sheet', () => {
  const s = run(INITIAL_UI, { type: 'open', id: 2 }, { type: 'sheet', sheet: { kind: 'settings' } })
  it('a sheet closes the task card and a task card closes the sheet: never both', () => {
    expect(s).toMatchObject({ sheet: { kind: 'settings' }, open: null, zone: 'board' })
    expect(reduce(s, { type: 'open', id: 2 })).toMatchObject({ sheet: null, open: 2, zone: 'drawer' })
    const tree = run(INITIAL_UI, { type: 'face', face: 'tree' }, { type: 'open', id: 8 }, { type: 'sheet', sheet: { kind: 'settings' } })
    expect(tree).toMatchObject({ sheet: { kind: 'settings' }, open: null, zone: 'tree' })
    expect(reduce(s, { type: 'sheet', sheet: null }).sheet).toBeNull()
  })
  it('escape closes it at the task card’s level, before the line and cwd', () => {
    expect(reduce({ ...s, line: 'hero', cwd: 1 }, { type: 'escape' })).toMatchObject({ sheet: null, line: 'hero', cwd: 1 })
    const menu = reduce(s, { type: 'menu', menu: { id: 8, x: -1, y: -1 } })
    expect(reduce(menu, { type: 'escape' })).toMatchObject({ menu: null, sheet: { kind: 'settings' } })
  })
  it('a view opens over nothing: the menu, the picker and a field close with it', () => {
    const busy: Ui = { ...INITIAL_UI, cursor: 8, menu: { id: 8, x: -1, y: -1 }, picker: 8, edit: { kind: 'rename', id: 8 } }
    expect(reduce(busy, { type: 'sheet', sheet: { kind: 'settings' } })).toMatchObject({ sheet: { kind: 'settings' }, menu: null, picker: null, edit: null, cursor: 8 })
    // Closing the sheet touches nothing else.
    const open: Ui = { ...busy, sheet: { kind: 'settings' } }
    expect(reduce(open, { type: 'sheet', sheet: null })).toEqual({ ...busy, sheet: null })
  })
  it('settle closes a report sheet whose row went, and leaves the rest', () => {
    const r = reduce(INITIAL_UI, { type: 'sheet', sheet: { kind: 'report', id: 8 } })
    expect(reduce(r, { type: 'settle', doc: removeNode(seedDoc(), 8) }).sheet).toBeNull()
    expect(reduce(r, { type: 'settle', doc: seedDoc() }).sheet).toEqual({ kind: 'report', id: 8 })
    expect(reduce(s, { type: 'settle', doc: removeNode(seedDoc(), 8) })).toBe(s)
  })
})

describe('marks', () => {
  it('marks sets them; escape clears them after the task card or sheet and before the line', () => {
    expect(reduce(INITIAL_UI, { type: 'marks', ids: [8, 10] }).marks).toEqual([8, 10])
    let ui: Ui = { ...INITIAL_UI, open: 2, zone: 'drawer', marks: [8, 10], line: 'hero' }
    ui = reduce(ui, { type: 'escape' })
    expect(ui).toMatchObject({ open: null, marks: [8, 10] })
    ui = reduce(ui, { type: 'escape' })
    expect(ui).toMatchObject({ marks: [], line: 'hero' })
    expect(reduce({ ...INITIAL_UI, sheet: { kind: 'settings' }, marks: [8] }, { type: 'escape' })).toMatchObject({ sheet: null, marks: [8] })
  })
  it('settle drops the marks whose rows went; reset drops them all', () => {
    expect(reduce({ ...INITIAL_UI, marks: [8, 10] }, { type: 'settle', doc: removeNode(seedDoc(), 8) }).marks).toEqual([10])
    const kept: Ui = { ...INITIAL_UI, marks: [8, 10] }
    expect(reduce(kept, { type: 'settle', doc: seedDoc() })).toBe(kept)
    expect(reduce({ ...INITIAL_UI, marks: [8, 10] }, { type: 'reset' }).marks).toEqual([])
  })
})

describe('reset', () => {
  it('the board was replaced: whatever pointed into it goes, the side and the line stay', () => {
    const busy: Ui = { ...INITIAL_UI, face: 'tree', zone: 'drawer', cursor: 8, open: 2, cwd: 1, edit: { kind: 'rename', id: 8 }, picker: 8, sheet: { kind: 'settings' }, line: 'hero', folded: [1] }
    expect(reduce(busy, { type: 'reset' })).toEqual({ ...INITIAL_UI, face: 'tree', zone: 'tree', line: 'hero', folded: [1] })
    const asked: Ui = { ...INITIAL_UI, cursor: 1, confirm: { id: 1, count: 7 }, menu: { id: 1, x: 3, y: 4 }, dusted: true }
    expect(reduce(asked, { type: 'reset' })).toEqual({ ...INITIAL_UI, dusted: true })
  })
  it('keeps what was yanked: a clip holds copies, never ids, so it can be put on the new board', () => {
    const clip = clipOf(seedDoc(), [2])
    expect(reduce({ ...INITIAL_UI, clip, cursor: 2 }, { type: 'reset' }).clip).toBe(clip)
  })
})

describe('the clip', () => {
  it('a clip event holds what was yanked, or (null) lets it go; escape and settle leave it', () => {
    const clip = clipOf(seedDoc(), [8])
    const held = run(INITIAL_UI, { type: 'clip', clip })
    expect(held.clip).toBe(clip)
    expect(run(held, { type: 'escape' }, { type: 'settle', doc: removeNode(seedDoc(), 8) }).clip).toBe(clip)
    expect(reduce(held, { type: 'clip', clip: null }).clip).toBeNull()
  })
})

describe('drafts and filing', () => {
  // `d` is a board with one draft note; its id is what the keys are on.
  const d = addDraft(seedDoc(), parseTree('site/\n  HERO\n  NAV')!)
  it('draft with an id sets it and nulls the cursor; the keys go to the open side, the task card closes', () => {
    const ui = run(INITIAL_UI, { type: 'face', face: 'tree' }, { type: 'open', id: 8 }, { type: 'draft', id: d.id })
    expect(ui).toMatchObject({ draft: d.id, cursor: null, open: null, zone: 'tree' })
    expect(reduce(ui, { type: 'draft', id: null })).toMatchObject({ draft: null, cursor: null })
  })
  it('any cursor event nulls the draft; so does opening a task card', () => {
    const on = reduce(INITIAL_UI, { type: 'draft', id: d.id })
    expect(reduce(on, { type: 'cursor', id: 8 })).toMatchObject({ draft: null, cursor: 8 })
    expect(reduce(on, { type: 'cursor', id: null }).draft).toBeNull()
    expect(reduce(on, { type: 'open', id: 8 })).toMatchObject({ draft: null, open: 8 })
    expect(reduce(on, { type: 'open', id: null }).draft).toBe(d.id)
  })
  it('filing is a picker level for escape; a sheet closes it', () => {
    const filing = run(INITIAL_UI, { type: 'draft', id: d.id }, { type: 'filing', id: d.id }, { type: 'line', text: 'hero' })
    expect(filing.filing).toBe(d.id)
    expect(reduce(filing, { type: 'escape' })).toMatchObject({ filing: null, draft: d.id, line: 'hero' })
    expect(reduce({ ...filing, edit: { kind: 'rename', id: 8 } }, { type: 'escape' })).toMatchObject({ filing: d.id, edit: null })
    expect(reduce(filing, { type: 'sheet', sheet: { kind: 'settings' } }).filing).toBeNull()
  })
  it('the note on the sheet: settle closes it once the note is gone; every note shows until a reset', () => {
    const ui = run(INITIAL_UI, { type: 'notes' }, { type: 'sheet', sheet: { kind: 'note', note: d.id } })
    expect(reduce(ui, { type: 'settle', doc: d.doc })).toBe(ui)
    expect(reduce(ui, { type: 'settle', doc: removeNote(d.doc, d.id) })).toMatchObject({ sheet: null, notes: true })
    expect(reduce(ui, { type: 'reset' })).toMatchObject({ sheet: null, notes: false })
  })
  it('settle drops a draft or filing whose note went; reset drops both', () => {
    const ui = run(INITIAL_UI, { type: 'draft', id: d.id }, { type: 'filing', id: d.id })
    expect(reduce(ui, { type: 'settle', doc: d.doc })).toBe(ui)
    expect(reduce(ui, { type: 'settle', doc: removeNote(d.doc, d.id) })).toMatchObject({ draft: null, filing: null })
    expect(reduce(ui, { type: 'reset' })).toMatchObject({ draft: null, filing: null })
  })
})

describe('reduce', () => {
  it('face sets zone to the side that opened', () => {
    const tree = reduce(INITIAL_UI, { type: 'face', face: 'tree' })
    expect(tree).toMatchObject({ face: 'tree', zone: 'tree' })
    expect(reduce(tree, { type: 'face', face: 'board' })).toMatchObject({ face: 'board', zone: 'board' })
  })

  it('cursor sets the row and, when given, the zone', () => {
    expect(reduce(INITIAL_UI, { type: 'cursor', id: 8 })).toMatchObject({ cursor: 8, zone: 'board' })
    expect(reduce(INITIAL_UI, { type: 'cursor', id: 8, zone: 'tree' })).toMatchObject({ cursor: 8, zone: 'tree' })
  })

  it('cwd takes a folder and ignores a task id', () => {
    const doc = seedDoc()
    const r1 = reduce(INITIAL_UI, { type: 'cwd', id: 1, doc })
    expect(r1.cwd).toBe(1)
    expect(reduce(r1, { type: 'cwd', id: 8, doc })).toBe(r1)
    expect(reduce(r1, { type: 'cwd', id: null, doc }).cwd).toBeNull()
  })

  it('open sets cursor and the drawer zone; open null returns zone to the face', () => {
    const open = reduce(INITIAL_UI, { type: 'open', id: 8 })
    expect(open).toMatchObject({ open: 8, cursor: 8, zone: 'drawer' })
    expect(reduce(open, { type: 'open', id: null })).toMatchObject({ open: null, cursor: 8, zone: 'board' })
    const tree = run(INITIAL_UI, { type: 'face', face: 'tree' }, { type: 'open', id: 8 }, { type: 'open', id: null })
    expect(tree.zone).toBe('tree')
  })

  it('fold adds and removes, once each', () => {
    const f = run(INITIAL_UI, { type: 'fold', id: 1, folded: true }, { type: 'fold', id: 1, folded: true })
    expect(f.folded).toEqual([1])
    expect(reduce(f, { type: 'fold', id: 1, folded: false }).folded).toEqual([])
  })

  it('the plain setters', () => {
    const say = { text: 'x', code: 0 as const }
    const ui = run(
      INITIAL_UI,
      { type: 'dusted', show: true },
      { type: 'line', text: 'hero' },
      { type: 'edit', edit: { kind: 'rename', id: 8 } },
      { type: 'menu', menu: { id: 8, x: -1, y: -1 } },
      { type: 'picker', id: 8 },
      { type: 'confirm', confirm: { id: 1, count: 6 } },
      { type: 'say', say },
      { type: 'zone', zone: 'prompt' },
    )
    expect(ui).toMatchObject({
      dusted: true,
      line: 'hero',
      edit: { kind: 'rename', id: 8 },
      menu: { id: 8, x: -1, y: -1 },
      picker: 8,
      confirm: { id: 1, count: 6 },
      say,
      zone: 'prompt',
    })
  })

  it('escape backs out one level per call: confirm or menu, edit, picker, drawer, line, cwd', () => {
    const doc = seedDoc()
    let ui = run(
      INITIAL_UI,
      { type: 'cwd', id: 1, doc },
      { type: 'line', text: 'hero' },
      { type: 'open', id: 8 },
      { type: 'picker', id: 8 },
      { type: 'edit', edit: { kind: 'rename', id: 8 } },
      { type: 'menu', menu: { id: 8, x: -1, y: -1 } },
    )
    ui = reduce(ui, { type: 'escape' })
    expect(ui.menu).toBeNull()
    expect(ui.edit).not.toBeNull()
    ui = reduce(ui, { type: 'escape' })
    expect(ui.edit).toBeNull()
    expect(ui.picker).toBe(8)
    ui = reduce(ui, { type: 'escape' })
    expect(ui.picker).toBeNull()
    expect(ui.open).toBe(8)
    ui = reduce(ui, { type: 'escape' })
    expect(ui).toMatchObject({ open: null, zone: 'board', line: 'hero' })
    ui = reduce(ui, { type: 'escape' })
    expect(ui).toMatchObject({ line: '', cwd: 1 })
    ui = reduce(ui, { type: 'escape' })
    expect(ui.cwd).toBeNull()
    expect(reduce(ui, { type: 'escape' })).toBe(ui)
  })

  it('escape clears a confirm first', () => {
    const ui = run(INITIAL_UI, { type: 'edit', edit: { kind: 'rename', id: 8 } }, { type: 'confirm', confirm: { id: 1, count: 6 } })
    const after = reduce(ui, { type: 'escape' })
    expect(after.confirm).toBeNull()
    expect(after.edit).not.toBeNull()
  })

  describe('settle', () => {
    it('nulls a cursor whose row is gone', () => {
      const ui = reduce(INITIAL_UI, { type: 'cursor', id: 8 })
      expect(reduce(ui, { type: 'settle', doc: removeNode(seedDoc(), 8) }).cursor).toBeNull()
      expect(reduce(ui, { type: 'settle', doc: seedDoc() }).cursor).toBe(8)
    })
    it('nulls an open row that is gone and leaves zone on the face', () => {
      const ui = run(INITIAL_UI, { type: 'face', face: 'tree' }, { type: 'open', id: 8 })
      const after = reduce(ui, { type: 'settle', doc: removeNode(seedDoc(), 8) })
      expect(after).toMatchObject({ open: null, zone: 'tree', cursor: null })
    })
    it('nulls an edit on a row that is gone', () => {
      const doc = removeNode(seedDoc(), 8)
      expect(reduce(reduce(INITIAL_UI, { type: 'edit', edit: { kind: 'rename', id: 8 } }), { type: 'settle', doc }).edit).toBeNull()
      expect(reduce(reduce(INITIAL_UI, { type: 'edit', edit: { kind: 'field', id: 8, field: 'due' } }), { type: 'settle', doc }).edit).toBeNull()
      const under = reduce(INITIAL_UI, { type: 'edit', edit: { kind: 'new', parent: 2, before: null } })
      expect(reduce(under, { type: 'settle', doc: removeNode(seedDoc(), 2) }).edit).toBeNull()
      expect(reduce(under, { type: 'settle', doc }).edit).toEqual({ kind: 'new', parent: 2, before: null })
      const folder = reduce(INITIAL_UI, { type: 'edit', edit: { kind: 'new', parent: null, before: null } })
      expect(reduce(folder, { type: 'settle', doc }).edit).not.toBeNull()
    })
    it('drops unknown ids from folded', () => {
      const ui = run(INITIAL_UI, { type: 'fold', id: 1, folded: true }, { type: 'fold', id: 999, folded: true })
      expect(reduce(ui, { type: 'settle', doc: seedDoc() }).folded).toEqual([1])
    })
    it('drops a cwd, a picker, a confirm and a row menu whose row is gone', () => {
      const doc = seedDoc()
      const ui = run(
        INITIAL_UI,
        { type: 'cwd', id: 1, doc },
        { type: 'picker', id: 2 },
        { type: 'confirm', confirm: { id: 1, count: 6 } },
        { type: 'menu', menu: { id: 2, x: 4, y: 4 } },
      )
      const gone = removeNode(doc, 1)
      expect(reduce(ui, { type: 'settle', doc: gone })).toMatchObject({ cwd: null, picker: null, confirm: null, menu: null })
    })
    it('keeps the same object when nothing is gone', () => {
      const ui = run(INITIAL_UI, { type: 'cursor', id: 8 }, { type: 'fold', id: 1, folded: true })
      expect(reduce(ui, { type: 'settle', doc: seedDoc() })).toBe(ui)
    })
  })
  it('when a merge moves ids, everything that points at those rows follows, and the open card is the same opening', () => {
    const ids = new Map([[6, 12], [1, 11]])
    const ui = run(
      INITIAL_UI,
      { type: 'open', id: 6 },
      { type: 'fold', id: 1, folded: true },
      { type: 'marks', ids: [6, 8] },
      { type: 'cwd', id: 1 },
      { type: 'picker', id: 6 },
      { type: 'confirm', confirm: { id: 6, count: 2 } },
      { type: 'menu', menu: { id: 6, x: 1, y: 1 } },
      { type: 'edit', edit: { kind: 'new', parent: 1, before: 6 } },
    )
    const moved = reduce(ui, { type: 'moved', ids })
    expect(moved).toMatchObject({ open: 12, cursor: 12, folded: [11], marks: [12, 8], cwd: 11, picker: 12, confirm: { id: 12, count: 2 }, menu: { id: 12 }, edit: { kind: 'new', parent: 11, before: 12 } })
    expect(moved.card).toBe(ui.card)
    // Another task under the old id is another opening.
    expect(reduce(moved, { type: 'open', id: 6 }).card).not.toBe(ui.card)
    expect(reduce(ui, { type: 'open', id: 6 }).card).toBe(ui.card)
  })
})

describe('a report waiting in inbox/', () => {
  const key = 'report:1:2:x'
  const at = (ui: Partial<Ui>): Ui => ({ ...INITIAL_UI, ...ui })
  it('settle: the keys stay on it while it waits, and leave it when it goes', () => {
    const ui = at({ draft: key })
    expect(reduce(ui, { type: 'settle', doc: seedDoc(), reports: [key] })).toBe(ui)
    expect(reduce(ui, { type: 'settle', doc: seedDoc(), reports: [] }).draft).toBeNull()
  })
  it('settle: its sheet outlives its task, and closes when it is answered elsewhere', () => {
    const ui = at({ sheet: { kind: 'report', id: 2, report: key } })
    expect(reduce(ui, { type: 'settle', doc: removeNode(seedDoc(), 2), reports: [key] })).toBe(ui)
    expect(reduce(ui, { type: 'settle', doc: seedDoc(), reports: [] }).sheet).toBeNull()
    const pasted = at({ sheet: { kind: 'report', id: 2 } })
    expect(reduce(pasted, { type: 'settle', doc: removeNode(seedDoc(), 2), reports: [key] }).sheet).toBeNull()
  })
})
