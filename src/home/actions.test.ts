import { describe, expect, it } from 'vitest'
import { briefOf } from '../model/brief'
import { coworkLink, coworkText } from '../model/cowork'
import { NOT_A_DATE } from '../model/dates'
import { addNode, byId, cardOf, childrenOf, pullCard, removeNode, sanitizeDoc, topRows, updateNode } from '../model/doc'
import { seedDoc } from '../model/seed'
import { clipOf } from '../model/clip'
import { addDraft, draftsOf, parseTree } from '../model/draft'
import { writeOne } from '../model/verbs'
import { exportText, importText, sizeLabel, snapStamp } from '../model/store'
import { treeText } from '../model/tree'
import type { Doc } from '../model/types'
import { matchReport, parseReport } from '../model/report'
import { ACTIONS, BATCH, LATER, actionForKey, batches, menuFor, perform, performBatch, wireLine, type Ctx, type Target, type WireState } from './actions'
import type { Session } from '../model/session'
import { reportKey, type Report } from './inbox'
import { INITIAL_UI, type Say, type Ui } from './state'

/*
 * Seed ids: homepage 1, SITE REDESIGN 2 (active; subtasks 3–7, 3 and 4 done),
 * NAV RESTRUCTURE 8 (pending), brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11 (rnd),
 * research 12, MARKET RESEARCH 13 (rnd), TECH SPIKE 14 (rnd), vault-worldwide 15,
 * 16–18 done, AESTHETIC PASS 19 (active), archive 20, OLD LANDING PAGE 21 (dusted).
 */

const NOW = new Date(2026, 11, 10, 21, 0).getTime() // Thu 10 Dec 2026, 21:00 local
const TODAY = '2026-12-10'

const ctx = (doc: Doc = seedDoc(), ui: Partial<Ui> = {}): Ctx => ({ doc, ui: { ...INITIAL_UI, ...ui }, today: TODAY, now: NOW })

/** The seed with NAV RESTRUCTURE and SITE REDESIGN written by Claude. */
const claudeDoc = (): Doc => {
  const d = seedDoc()
  return sanitizeDoc({ ...d, nodes: d.nodes.map((n) => (n.id === 8 || n.id === 2 || n.id === 5 ? { ...n, by: 'claude' } : n)) })
}

const key = (k: string, mods: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}) => ({
  key: k,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
})

const lastEvent = (doc: Doc) => doc.events[doc.events.length - 1]

describe('the registry', () => {
  it('holds this slice and nothing twice', () => {
    const ids = ACTIONS.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ['focus-project', 'set-start', 'set-body', 'set-prompt', 'cowork', 'copy-prompt', 'cursor-move', 'ls-a', 'help', 'settings']) expect(ids).toContain(id)
    for (const id of LATER) expect(ids).not.toContain(id)
  })
  it('perform refuses an id it does not know', () => {
    expect(() => perform('frobnicate', ctx())).toThrow()
  })
})

describe('a change is Jake’s, stamped now, with its trail line', () => {
  type Case = [action: string, target: { id?: number; text?: string; parent?: number | null; before?: number | null }, row: number, event: { kind: string; text: string; node?: number } | null]
  const cases: Case[] = [
    ['set-active', { id: 8 }, 8, { kind: 'moved', text: '→ ACTIVE', node: 8 }],
    ['set-rnd', { id: 8 }, 8, { kind: 'moved', text: '→ R&D', node: 8 }],
    ['set-dusted', { id: 8 }, 8, { kind: 'moved', text: '→ DUSTED', node: 8 }],
    ['set-done', { id: 8 }, 8, { kind: 'moved', text: '→ DONE', node: 8 }],
    ['set-done', { id: 5 }, 5, { kind: 'ticked', text: 'ticked “Create wireframes”', node: 2 }],
    ['tick', { id: 5 }, 5, { kind: 'ticked', text: 'ticked “Create wireframes”', node: 2 }],
    ['set-active', { id: 5 }, 5, { kind: 'moved', text: 'pulled → ACTIVE', node: 5 }],
    ['shove', { id: 8 }, 8, { kind: 'moved', text: '→ R&D', node: 8 }],
    ['rename', { id: 8, text: 'NAV' }, 8, { kind: 'renamed', text: 'renamed from “NAV RESTRUCTURE”', node: 8 }],
    ['rename', { id: 5, text: 'wires' }, 5, { kind: 'renamed', text: 'renamed “Create wireframes” to “wires”', node: 2 }],
    ['set-due', { id: 8, text: 'fri' }, 8, { kind: 'due', text: 'due Fri 11 Dec', node: 8 }],
    ['tonight', { id: 8 }, 8, { kind: 'tonight', text: "on tonight's shelf", node: 8 }],
    ['left-off', { id: 8, text: 'got to the footer' }, 8, { kind: 'leftoff', text: 'left off: got to the footer', node: 8 }],
    ['set-body', { id: 8, text: 'new words' }, 8, { kind: 'note', text: 'description edited', node: 8 }],
    ['set-urgent', { id: 8 }, 8, null],
    ['set-next', { id: 8, text: 'call petra' }, 8, null],
    ['set-start', { id: 8, text: 'fri' }, 8, null],
    ['set-prompt', { id: 8, text: 'do it' }, 8, null],
    ['link', { id: 8, text: 'https://github.com/x/y repo' }, 8, null],
    ['move', { id: 8, parent: 9 }, 8, null],
    ['reorder', { id: 8, text: '↑' }, 8, null],
  ]
  for (const [action, t, row, event] of cases) {
    it(`${action} ${JSON.stringify(t)}`, () => {
      const before = claudeDoc()
      const out = perform(action, ctx(before, { face: 'tree', zone: 'tree' }), t)
      expect(out.doc, 'a doc').toBeDefined()
      const node = byId(out.doc!, row)!
      expect(node.by).toBeUndefined()
      expect(node.touched).toBe(NOW)
      if (event) expect(lastEvent(out.doc!)).toEqual({ at: NOW, ...event })
      else expect(out.doc!.events).toHaveLength(before.events.length)
    })
  }
  it('a note is a line on the trail, as typed; the row itself is left as it was', () => {
    const before = claudeDoc()
    const out = perform('note', ctx(before), { id: 8, text: '  petra wants   the legend moved ' })
    expect(lastEvent(out.doc!)).toEqual({ at: NOW, kind: 'note', text: 'petra wants the legend moved', node: 8 })
    expect(byId(out.doc!, 8)).toEqual(byId(before, 8)) // still Claude's, same touched: a note is said about a row, not done to it
    expect(out.say).toEqual({ code: 0, text: 'NAV RESTRUCTURE noted' })
    // On a subtask it goes on its card's trail and names the subtask.
    expect(lastEvent(perform('note', ctx(), { id: 5, text: 'needs the new grid' }).doc!)).toEqual({ at: NOW, kind: 'note', text: '“Create wireframes”: needs the new grid', node: 2 })
    // An empty note is no note; a long one is cut at 500; a folder takes none; no text opens the field.
    expect(perform('note', ctx(), { id: 8, text: '   ' }).doc).toBeUndefined()
    expect(lastEvent(perform('note', ctx(), { id: 8, text: 'x'.repeat(900) }).doc!).text).toHaveLength(500)
    expect(perform('note', ctx(), { id: 1, text: 'hello' }).doc).toBeUndefined()
    expect(perform('note', ctx(), { id: 8 }).ui).toEqual([{ type: 'edit', edit: { kind: 'field', id: 8, field: 'note' } }])
    expect(actionForKey(key('n'), ctx(seedDoc(), { cursor: 8, zone: 'tree', face: 'tree' }))?.id).toBe('note')
  })
  it('a new row is stamped created, or added on its card', () => {
    const task = perform('new-task', ctx(), { parent: 1, text: 'NETWORK MAP' })
    const id = task.ui!.find((e) => e.type === 'cursor')!
    expect(id.type === 'cursor' && byId(task.doc!, id.id!)).toMatchObject({ title: 'NETWORK MAP', touched: NOW })
    expect(lastEvent(task.doc!)).toMatchObject({ kind: 'created', text: 'created', at: NOW })
    const sub = perform('new-subtask', ctx(), { parent: 8, text: 'wires' })
    expect(lastEvent(sub.doc!)).toEqual({ at: NOW, kind: 'created', text: 'added “wires”', node: 8 })
  })
  it('a delete is a board line', () => {
    const out = perform('delete', ctx(claudeDoc()), { id: 8 })
    expect(byId(out.doc!, 8)).toBeUndefined()
    expect(lastEvent(out.doc!)).toEqual({ at: NOW, kind: 'deleted', text: 'deleted “NAV RESTRUCTURE”' })
  })
})

describe('says what VOICE says', () => {
  const say = (action: string, t: object, doc: Doc = seedDoc(), ui: Partial<Ui> = {}) => perform(action, ctx(doc, ui), t).say
  it('lanes', () => {
    expect(say('set-rnd', { id: 8 })).toEqual({ text: 'NAV RESTRUCTURE → R&D', code: 0 })
    expect(say('set-dusted', { id: 8 })).toEqual({ text: 'NAV RESTRUCTURE → .dusted/', code: 0 })
    expect(say('set-done', { id: 8 })).toEqual({ text: 'done. NAV RESTRUCTURE ↓', code: 0 })
    expect(say('set-done', { id: 16 })).toEqual({ text: 'undone CREATE REPO → PENDING', code: 0 })
    expect(say('set-done', { id: 5 })).toEqual({ text: '[x] Create wireframes', code: 0 })
    expect(say('tick', { id: 3 })).toEqual({ text: '[ ] Review current homepage analytics', code: 0 })
    expect(say('set-rnd', { id: 5 })).toEqual({ text: 'Create wireframes → R&D · own card now', code: 0 })
  })
  it('edits', () => {
    expect(say('rename', { id: 8, text: 'NAV' })).toEqual({ text: 'rename NAV RESTRUCTURE → NAV', code: 0 })
    expect(say('set-urgent', { id: 8 })).toEqual({ text: '^ NAV RESTRUCTURE', code: 0 })
    const urgent = updateNode(seedDoc(), 8, { urgent: true })
    expect(say('set-urgent', { id: 8 }, urgent)).toEqual({ text: 'no ^ NAV RESTRUCTURE', code: 0 })
    expect(say('set-due', { id: 8, text: 'FRI' })).toEqual({ text: 'NAV RESTRUCTURE !fri', code: 0 })
    expect(say('set-due', { id: 8, text: '-' }, updateNode(seedDoc(), 8, { due: '2026-12-11' }))).toEqual({ text: 'no due', code: 0 })
    expect(say('set-start', { id: 8, text: 'fri' })).toEqual({ text: 'NAV RESTRUCTURE waits till fri', code: 0 })
    expect(say('set-start', { id: 8, text: '-' }, updateNode(seedDoc(), 8, { start: '2026-12-11' }))).toEqual({ text: 'no wait', code: 0 })
    expect(say('set-next', { id: 8, text: 'call petra' })).toEqual({ text: 'NAV RESTRUCTURE > call petra', code: 0 })
    expect(say('tonight', { id: 8 })).toEqual({ text: '→ tonight 1/3', code: 0 })
    expect(say('new-folder', { text: 'harbour' })).toEqual({ text: 'mkdir harbour/', code: 0 })
    expect(say('new-task', { parent: 1, text: 'NETWORK MAP !fri' })).toEqual({ text: 'touch homepage/NETWORK MAP', code: 0 })
    expect(say('move', { id: 8, parent: 9 })).toEqual({ text: 'mv NAV RESTRUCTURE → brand/', code: 0 })
    expect(say('reorder', { id: 8, text: '↑' }, seedDoc(), { face: 'tree', zone: 'tree' })).toEqual({ text: 'mv NAV RESTRUCTURE ↑ above SITE REDESIGN', code: 0 })
    expect(say('reorder', { id: 2, text: '↓' }, seedDoc(), { face: 'tree', zone: 'tree' })).toEqual({ text: 'mv SITE REDESIGN ↓ below NAV RESTRUCTURE', code: 0 })
  })
  it('deletes', () => {
    expect(say('delete', { id: 8 })).toEqual({ text: 'rm NAV RESTRUCTURE · gone. undo', code: 0 })
    expect(say('delete', { id: 2 })).toEqual({ text: 'rm -r SITE REDESIGN (+5) · gone. undo', code: 0 })
  })
  it('tonight holds three', () => {
    let doc = seedDoc()
    for (const id of [8, 2, 19]) doc = perform('tonight', ctx(doc), { id }).doc!
    const out = perform('tonight', ctx(doc), { id: 13 })
    expect(out.doc).toBeUndefined()
    expect(out.say).toEqual({ text: 'tonight holds three. drop one first.', code: 1 })
  })
})

describe('text-taking actions work in two steps', () => {
  it('rename without text opens the field; with text applies it', () => {
    expect(perform('rename', ctx(), { id: 8 })).toEqual({ ui: [{ type: 'edit', edit: { kind: 'rename', id: 8 } }] })
    const out = perform('rename', ctx(), { id: 8, text: 'NAV' })
    expect(byId(out.doc!, 8)?.title).toBe('NAV')
    expect(out.ui).toContainEqual({ type: 'edit', edit: null })
  })
  it('rename never parses sigils', () => {
    const out = perform('rename', ctx(), { id: 8, text: 'A > B !fri ^' })
    expect(byId(out.doc!, 8)).toMatchObject({ title: 'A > B !fri ^' })
    expect(byId(out.doc!, 8)?.due).toBeUndefined()
  })
  it('due, start, next, leftOff and link type on the row, closed card or open', () => {
    for (const [action, field] of [
      ['set-due', 'due'],
      ['set-start', 'start'],
      ['set-next', 'next'],
      ['left-off', 'leftOff'],
      ['link', 'link'],
    ] as const) {
      const want = { ui: [{ type: 'edit', edit: { kind: 'field', id: 8, field } }] }
      expect(perform(action, ctx(seedDoc(), { cursor: 8 })), action).toEqual(want)
      expect(perform(action, ctx(seedDoc(), { cursor: 8, open: 8, zone: 'drawer' })), action).toEqual(want)
    }
  })
  it('body and prompt open the card first', () => {
    expect(perform('set-body', ctx(seedDoc(), { cursor: 8 }))).toEqual({
      ui: [
        { type: 'open', id: 8 },
        { type: 'edit', edit: { kind: 'field', id: 8, field: 'body' } },
      ],
    })
    expect(perform('set-prompt', ctx(), { id: 8 }).ui).toEqual([
      { type: 'open', id: 8 },
      { type: 'edit', edit: { kind: 'field', id: 8, field: 'prompt' } },
    ])
  })
  it('a bad date says so and leaves the field open', () => {
    for (const action of ['set-due', 'set-start']) {
      const out = perform(action, ctx(), { id: 8, text: 'soon' })
      expect(out.doc).toBeUndefined()
      expect(out.say).toEqual({ text: NOT_A_DATE, code: 1 })
      expect(out.ui ?? []).not.toContainEqual({ type: 'edit', edit: null })
    }
  })
  it('new-task opens a new row inside a folder or below a task', () => {
    expect(perform('new-task', ctx(seedDoc(), { cursor: 1 })).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 1, before: null } }])
    expect(perform('new-task', ctx(seedDoc(), { cursor: 2, face: 'tree', zone: 'tree' })).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 1, before: 8 } }])
    expect(perform('new-task', ctx(seedDoc(), { cursor: 2, zone: 'board' })).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 1, before: 8, lane: 'active' } }])
    expect(perform('new-task', ctx(), { parent: 9, lane: 'rnd' }).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 9, before: null, lane: 'rnd' } }])
  })
  it('new-subtask opens a new row inside a task or below a subtask', () => {
    expect(perform('new-subtask', ctx(seedDoc(), { cursor: 8 })).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 8, before: null } }])
    expect(perform('new-subtask', ctx(seedDoc(), { cursor: 5 })).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 2, before: 6 } }])
  })
  it('new-task, new-subtask and capture parse the line', () => {
    const out = perform('new-task', ctx(), { parent: 1, lane: 'rnd', text: 'NETWORK MAP !fri ^urgent > call petra' })
    const made = out.doc!.nodes.find((n) => n.title === 'NETWORK MAP')!
    expect(made).toMatchObject({ parent: 1, status: 'rnd', due: '2026-12-11', urgent: true, next: 'call petra' })
    expect(out.ui).toEqual([
      { type: 'edit', edit: null },
      { type: 'cursor', id: made.id },
    ])
    const sub = perform('new-subtask', ctx(), { parent: 2, before: 6, text: 'check copy ^' })
    expect(childrenOf(sub.doc!, 2).map((n) => n.title)).toEqual([
      'Review current homepage analytics',
      'Define new information hierarchy',
      'Create wireframes',
      'check copy',
      'Design high-fidelity mockups',
      'Add motion prototypes',
    ])
    const cap = perform('capture', ctx(), { parent: 9, text: 'logo ^' })
    expect(cap.doc!.nodes.find((n) => n.title === 'logo')).toMatchObject({ parent: 9, urgent: true })
    expect(perform('new-task', ctx(), { parent: 1, text: 'x !5/12' })).toEqual({ say: { text: NOT_A_DATE, code: 1 } })
    expect(perform('new-task', ctx(), { parent: 1, text: '!fri' })).toEqual({ say: { text: 'needs a name.', code: 1 } })
  })
  it('an empty new row is dropped', () => {
    expect(perform('new-task', ctx(), { parent: 1, text: '  ' })).toEqual({ ui: [{ type: 'edit', edit: null }] })
  })
  it('the same value again changes nothing', () => {
    expect(perform('rename', ctx(), { id: 8, text: 'NAV RESTRUCTURE' }).doc).toBeUndefined()
    const next = updateNode(seedDoc(), 8, { next: 'call' })
    expect(perform('set-next', ctx(next), { id: 8, text: 'call' }).doc).toBeUndefined()
  })
  it('prompt is cut at 20,000', () => {
    expect(byId(perform('set-prompt', ctx(), { id: 8, text: 'x'.repeat(21_000) }).doc!, 8)?.prompt).toHaveLength(20_000)
  })
  it('link refuses what is not http', () => {
    expect(perform('link', ctx(), { id: 8, text: 'javascript:alert(1)' })).toEqual({ say: { text: 'not a link. http or https only.', code: 1 } })
  })
  it('in the task card, x Delete and Backspace choose no delete for the open task', () => {
    const open = ctx(seedDoc(), { open: 8, cursor: 8, zone: 'drawer' })
    for (const key of ['x', 'Delete', 'Backspace']) expect(actionForKey({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, open)?.id ?? 'none', key).not.toMatch(/delete|rm-r-folder/)
    expect(actionForKey({ key: 'x', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false }, ctx(seedDoc(), { cursor: 8, zone: 'tree' }))?.id).toBe('delete')
    expect(menuFor(open, 8).map((a) => a.id)).toContain('delete')
  })
  it('link-remove takes one link off as one change, and says what it cannot find', () => {
    const doc = updateNode(seedDoc(), 8, { links: [{ label: 'repo', url: 'https://github.com/x/y' }, { label: 'preview', url: 'https://p.example.com' }] })
    const out = perform('link-remove', ctx(doc), { id: 8, text: 'https://github.com/x/y' })
    expect(byId(out.doc!, 8)?.links).toEqual([{ label: 'preview', url: 'https://p.example.com' }])
    expect(out.say).toEqual({ text: 'NAV RESTRUCTURE unlinked repo', code: 0 })
    expect(perform('link-remove', ctx(doc), { id: 8, text: 'figma' })).toEqual({ say: { text: 'figma: no such link', code: 1 } })
    expect(perform('link-remove', ctx(doc), { id: 8 })).toEqual({})
  })
})

describe('menus', () => {
  it('context-menu opens at the cursor row; help opens the keys sheet', () => {
    expect(perform('context-menu', ctx(seedDoc(), { cursor: 8 })).ui).toEqual([{ type: 'menu', menu: { id: 8, x: -1, y: -1 } }])
    expect(perform('help', ctx()).ui).toEqual([{ type: 'menu', menu: { id: null, x: -1, y: -1, all: true } }])
  })
  it('menuFor lists what applies, in table order', () => {
    const folder = menuFor(ctx(seedDoc(), { face: 'tree', zone: 'tree' }), 1).map((a) => a.id)
    expect(folder).toContain('new-task')
    expect(folder).toContain('focus-project')
    expect(folder).toContain('delete')
    expect(folder).not.toContain('set-done')
    expect(folder).not.toContain('cowork')
    const task = menuFor(ctx(seedDoc(), { face: 'tree', zone: 'tree' }), 8).map((a) => a.id)
    for (const id of ['drawer-open', 'rename', 'delete', 'move', 'set-active', 'set-done', 'set-due', 'cowork', 'help']) expect(task).toContain(id)
    expect(task).not.toContain('set-pending')
    expect(task).not.toContain('cursor-move')
    const order = ACTIONS.map((a) => a.id)
    expect(task).toEqual([...task].sort((a, b) => order.indexOf(a) - order.indexOf(b)))
    const ground = menuFor(ctx(), null).map((a) => a.id)
    expect(ground).toContain('new-folder')
    expect(ground).not.toContain('delete')
  })
})

describe('lanes', () => {
  it('with before, moveCard places it', () => {
    const out = perform('set-active', ctx(), { id: 8, before: 2 })
    const ids = out.doc!.nodes.map((n) => n.id)
    expect(byId(out.doc!, 8)?.status).toBe('active')
    expect(ids.indexOf(8)).toBe(ids.indexOf(2) - 1)
  })
  it('a subtask sent to a lane is pulled out as its own card', () => {
    expect(byId(perform('set-rnd', ctx(), { id: 5 }).doc!, 5)).toMatchObject({ status: 'rnd', loose: true, parent: 2 })
  })
  it('done on a subtask ticks it and back', () => {
    const once = perform('set-done', ctx(), { id: 5 }).doc!
    expect(byId(once, 5)?.status).toBe('done')
    expect(byId(perform('set-done', ctx(once), { id: 5 }).doc!, 5)?.status).toBe('pending')
  })
  it('a fourth ACTIVE goes in and says so', () => {
    const three = perform('set-active', ctx(), { id: 13 }).doc!
    const out = perform('set-active', ctx(three), { id: 8 })
    expect(byId(out.doc!, 8)?.status).toBe('active')
    expect(out.say).toEqual({ text: 'no. finish something.', code: 0 })
  })
  it('shove goes one lane along, both ways', () => {
    expect(byId(perform('shove', ctx(), { id: 8, text: 'Shift+L' }).doc!, 8)?.status).toBe('rnd')
    expect(byId(perform('shove', ctx(), { id: 11, text: 'Shift+H' }).doc!, 11)?.status).toBe('pending')
    expect(perform('shove', ctx(), { id: 8, text: 'Shift+H' }).doc).toBeUndefined()
  })
})

describe('delete', () => {
  it('a non-empty folder asks, and only asks', () => {
    expect(perform('delete', ctx(), { id: 1 })).toEqual({ ui: [{ type: 'confirm', confirm: { id: 1, count: 7 } }] })
  })
  it('rm-r-folder: y deletes, anything else clears the confirm', () => {
    const asked = ctx(seedDoc(), { confirm: { id: 1, count: 7 } })
    const yes = perform('rm-r-folder', asked, { id: 1, text: 'y' })
    expect(byId(yes.doc!, 1)).toBeUndefined()
    expect(byId(yes.doc!, 2)).toBeUndefined()
    expect(yes.ui).toContainEqual({ type: 'confirm', confirm: null })
    expect(yes.say).toEqual({ text: 'rm -r homepage (+7) · gone. undo', code: 0 })
    expect(perform('rm-r-folder', asked, { id: 1, text: 'n' })).toEqual({ ui: [{ type: 'confirm', confirm: null }] })
  })
  it('an empty folder just goes', () => {
    const doc = perform('new-folder', ctx(), { text: 'harbour' }).doc!
    const id = doc.nodes.find((n) => n.title === 'harbour')!.id
    expect(byId(perform('delete', ctx(doc), { id }).doc!, id)).toBeUndefined()
  })
})

describe('move, focus, pivot, prompt', () => {
  it('move without a parent opens the picker; with one, reparents', () => {
    expect(perform('move', ctx(seedDoc(), { cursor: 8 }))).toEqual({ ui: [{ type: 'picker', id: 8 }] })
    const out = perform('move', ctx(seedDoc(), { picker: 8 }), { id: 8, parent: 9 })
    expect(byId(out.doc!, 8)?.parent).toBe(9)
    expect(out.ui).toContainEqual({ type: 'picker', id: null })
  })
  it('focus-project sets cwd on a folder, clears on null, ignores a task', () => {
    const doc = seedDoc()
    expect(perform('focus-project', ctx(doc, { cursor: 1 })).ui).toEqual([{ type: 'cwd', id: 1, doc }])
    expect(perform('focus-project', ctx(doc), { id: 9 }).ui).toEqual([{ type: 'cwd', id: 9, doc }])
    expect(perform('focus-project', ctx(doc, { cwd: 1 }), { id: null }).ui).toEqual([{ type: 'cwd', id: null, doc }])
    expect(perform('focus-project', ctx(doc), { id: 8 })).toEqual({})
  })
  it('pivot flips the face', () => {
    expect(perform('pivot', ctx()).ui).toEqual([{ type: 'face', face: 'tree' }])
    expect(perform('pivot', ctx(seedDoc(), { face: 'tree', zone: 'tree' })).ui).toEqual([{ type: 'face', face: 'board' }])
  })
  it('find, palette and prompt go to the prompt line', () => {
    for (const a of ['find', 'palette', 'prompt']) expect(perform(a, ctx()).ui).toEqual([{ type: 'zone', zone: 'prompt' }])
  })
  it('drawer-open opens the card; drawer-close closes it', () => {
    expect(perform('drawer-open', ctx(seedDoc(), { cursor: 8 })).ui).toEqual([{ type: 'open', id: 8 }])
    expect(perform('drawer-close', ctx(seedDoc(), { open: 8, zone: 'drawer' })).ui).toEqual([{ type: 'open', id: null }])
  })
  it('ls-a shows and hides .dusted/', () => {
    expect(perform('ls-a', ctx()).ui).toEqual([{ type: 'dusted', show: true }])
    expect(perform('ls-a', ctx(seedDoc(), { dusted: true })).ui).toEqual([{ type: 'dusted', show: false }])
  })
  it('undo and redo hand over to history', () => {
    expect(perform('undo', ctx())).toEqual({ history: 'undo' })
    expect(perform('redo', ctx())).toEqual({ history: 'redo' })
  })
  it('indent and outdent on the board are tree only', () => {
    for (const a of ['indent', 'outdent']) expect(perform(a, ctx(seedDoc(), { cursor: 8 }))).toEqual({ say: { text: 'tree only. v', code: 1 } })
    const out = perform('indent', ctx(seedDoc(), { cursor: 8, face: 'tree', zone: 'tree' }))
    expect(byId(out.doc!, 8)?.parent).toBe(2)
    expect(out.say).toEqual({ text: 'mv NAV RESTRUCTURE → SITE REDESIGN/', code: 0 })
    const back = perform('outdent', ctx(out.doc!, { cursor: 8, face: 'tree', zone: 'tree' }))
    expect(byId(back.doc!, 8)?.parent).toBe(1)
  })
  it('dock puts a loose card back as a line', () => {
    const loose = perform('set-rnd', ctx(), { id: 5 }).doc!
    expect(perform('dock', ctx(loose), { id: 5 })).toEqual({ ui: [{ type: 'picker', id: 5 }] })
    const out = perform('dock', ctx(loose), { id: 5, parent: 2 })
    expect(byId(out.doc!, 5)?.loose).toBeUndefined()
    expect(lastEvent(out.doc!)).toEqual({ at: NOW, kind: 'moved', text: 'docked “Create wireframes”', node: 2 })
  })
})

describe('a task with no folder', () => {
  const loose = { type: 'edit', edit: { kind: 'new', parent: null, before: null, lane: 'rnd' } }
  const folders = (doc: Doc) => childrenOf(doc, null).map((f) => f.title)
  const made = (doc: Doc, title: string) => doc.nodes.find((n) => n.title === title)!

  it('the lane + opens a field on an empty board', () => {
    const empty = sanitizeDoc({ nodes: [], notes: [] })
    expect(perform('new-task', ctx(empty), { lane: 'rnd' })).toEqual({ ui: [loose] })
    expect(perform('new-task', ctx(), { lane: 'rnd' })).toEqual({ ui: [loose] })
  })
  it('o and + open it with no row under the cursor, in pending, or in the folder in scope; never over a draft', () => {
    for (const k of [key('o'), key('+', { shiftKey: true })]) {
      expect(actionForKey(k, ctx())?.id).toBe('new-task')
      expect(actionForKey(k, ctx(seedDoc(), { face: 'tree', zone: 'tree' }))?.id).toBe('new-task')
      expect(actionForKey(k, ctx(seedDoc(), { draft: 'd1' }))).toBeUndefined()
    }
    expect(perform('new-task', ctx()).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: null, before: null, lane: 'pending' } }])
    expect(perform('new-task', ctx(seedDoc(), { cwd: 9 })).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 9, before: null } }])
  })
  it('a loose task lands in unsorted/ in the lane it was typed in, one undo step', () => {
    const out = perform('new-task', ctx(), { parent: null, lane: 'rnd', text: 'CALL THE BANK !fri' })
    const task = made(out.doc!, 'CALL THE BANK')
    expect(task).toMatchObject({ status: 'rnd', due: '2026-12-11', touched: NOW })
    expect(byId(out.doc!, task.parent)).toMatchObject({ title: 'unsorted', status: 'none', parent: null, touched: NOW })
    expect(folders(out.doc!)).toEqual([...folders(seedDoc()), 'unsorted'])
    // The folder and the task come in one doc (one undo step); the folder the board is on stays as it was.
    expect(out.say).toEqual({ text: 'touch unsorted/CALL THE BANK', code: 0 })
    expect(out.ui).toEqual([{ type: 'edit', edit: null }, { type: 'cursor', id: task.id }])
  })
  it('a second loose task reuses unsorted/; renamed, the next one makes a new one', () => {
    const one = perform('new-task', ctx(), { parent: null, lane: 'rnd', text: 'A' }).doc!
    const two = perform('new-task', ctx(one), { parent: null, text: 'B' }).doc!
    expect(made(two, 'B')).toMatchObject({ parent: made(two, 'A').parent, status: 'pending' })
    const renamed = updateNode(two, made(two, 'A').parent!, { title: 'money' })
    const three = perform('new-task', ctx(renamed), { parent: null, text: 'C' }).doc!
    expect(folders(three).slice(-2)).toEqual(['money', 'unsorted'])
    expect(byId(three, made(three, 'C').parent)!.title).toBe('unsorted')
  })
  it('homepage/ SEND THE INVOICE !fri files into homepage, over the folder in scope and the row it was typed under', () => {
    for (const t of [{ parent: null }, { parent: 9 }, { parent: 1, before: 8 }]) {
      const out = perform('new-task', ctx(), { ...t, lane: 'active', text: 'Homepage/ SEND THE INVOICE !fri' })
      expect(made(out.doc!, 'SEND THE INVOICE')).toMatchObject({ parent: 1, status: 'active', due: '2026-12-11' })
      expect(folders(out.doc!)).not.toContain('unsorted')
      expect(out.say).toEqual({ text: 'touch homepage/SEND THE INVOICE', code: 0 })
    }
  })
  it('fix a/b test is a title', () => {
    expect(perform('new-task', ctx(), { parent: null, text: 'fix a/b test' }).say).toEqual({ text: 'touch unsorted/fix a/b test', code: 0 })
  })
  it('the folder of the row under the cursor is still where a lane + goes', () => {
    expect(perform('new-task', ctx(seedDoc(), { cursor: 10 }), { lane: 'rnd' }).ui).toEqual([{ type: 'edit', edit: { kind: 'new', parent: 9, before: 11, lane: 'rnd' } }])
  })
  it('nothing is made, folder included, when the line is refused or empty', () => {
    expect(perform('new-task', ctx(), { parent: null, text: 'x !5/12' })).toEqual({ say: { text: NOT_A_DATE, code: 1 } })
    expect(perform('new-task', ctx(), { parent: null, text: 'homepage/ ' })).toEqual({ say: { text: 'needs a name.', code: 1 } })
    expect(perform('new-task', ctx(), { parent: null, text: '  ' })).toEqual({ ui: [{ type: 'edit', edit: null }] })
  })
})

describe('copying', () => {
  it('cowork copies the text and opens the link', () => {
    const doc = seedDoc()
    const text = coworkText(doc, 8, NOW)
    expect(perform('cowork', ctx(doc), { id: 8 })).toEqual({ copy: text, open: coworkLink(text), say: { text: 'copied. opening cowork. you press send.', code: 0 } })
  })
  it('copy-prompt copies the saved prompt, or says there is none', () => {
    const doc = updateNode(seedDoc(), 8, { prompt: 'build it' })
    expect(perform('copy-prompt', ctx(doc), { id: 8 })).toEqual({ copy: 'build it', say: { text: 'prompt copied.', code: 0 } })
    expect(perform('copy-prompt', ctx(), { id: 8 })).toEqual({ say: { text: 'no prompt yet.', code: 1 } })
  })
  it('brief copies briefOf', () => {
    const doc = seedDoc()
    const text = briefOf(doc, 8, NOW)
    expect(perform('brief', ctx(doc), { id: 8 })).toEqual({ copy: text, say: { text: `brief copied · ${text.split('\n').length} lines`, code: 0 } })
  })
})

describe('drops that mean nothing (Review Focus 1 and 5)', () => {
  it('a row onto itself', () => {
    expect(perform('move', ctx(), { id: 8, parent: 8 }).doc).toBeUndefined()
    expect(perform('dock', ctx(), { id: 5, parent: 5 }).doc).toBeUndefined()
    expect(perform('reorder', ctx(), { id: 8, before: 8 }).doc).toBeUndefined()
  })
  it('a task into its own subtask', () => {
    const out = perform('move', ctx(), { id: 2, parent: 5 })
    expect(out.doc).toBeUndefined()
    expect(out.say).toEqual({ text: "can't move SITE REDESIGN into itself", code: 1 })
  })
  it('a folder onto a lane', () => {
    for (const a of ['set-pending', 'set-rnd', 'set-active', 'set-done', 'set-dusted']) expect(perform(a, ctx(), { id: 1 }).doc, a).toBeUndefined()
  })
  it('a card onto the lane it is in, at the same place', () => {
    // SITE REDESIGN (2) is ACTIVE and the next ACTIVE card is AESTHETIC PASS (19).
    expect(perform('set-active', ctx(), { id: 2, before: 19 }).doc).toBeUndefined()
    expect(perform('set-active', ctx(), { id: 2 }).doc).toBeUndefined()
    expect(perform('set-active', ctx(), { id: 19, before: null }).doc).toBeUndefined()
    expect(perform('reorder', ctx(), { id: 2, before: 8 }).doc).toBeUndefined()
  })
  it('a reorder past the end', () => {
    expect(perform('reorder', ctx(seedDoc(), { face: 'tree', zone: 'tree' }), { id: 2, text: '↑' }).doc).toBeUndefined()
  })
})

describe('the cursor', () => {
  const tree = (cursor: number | null, extra: Partial<Ui> = {}) => ctx(seedDoc(), { face: 'tree', zone: 'tree', cursor, ...extra })
  const lands = (out: ReturnType<typeof perform>) => out.ui?.find((e) => e.type === 'cursor')
  it('j k g G walk the tree', () => {
    expect(lands(perform('cursor-move', tree(null), { text: 'j' }))).toEqual({ type: 'cursor', id: 1 })
    expect(lands(perform('cursor-move', tree(1), { text: 'j' }))).toEqual({ type: 'cursor', id: 2 })
    expect(lands(perform('cursor-move', tree(2), { text: 'ArrowDown' }))).toEqual({ type: 'cursor', id: 3 })
    expect(lands(perform('cursor-move', tree(2, { folded: [2] }), { text: 'j' }))).toEqual({ type: 'cursor', id: 8 })
    expect(lands(perform('cursor-move', tree(2), { text: 'k' }))).toEqual({ type: 'cursor', id: 1 })
    expect(lands(perform('cursor-move', tree(8), { text: 'g' }))).toEqual({ type: 'cursor', id: 1 })
    expect(lands(perform('cursor-move', tree(8), { text: 'G' }))).toEqual({ type: 'cursor', id: 20 }) // .dusted/ rows hidden
    expect(lands(perform('cursor-move', tree(8), { id: 13 }))).toEqual({ type: 'cursor', id: 13 })
  })
  it('j k stay in the lane on the board; h l cross lanes', () => {
    const board = (cursor: number) => ctx(seedDoc(), { cursor })
    expect(lands(perform('cursor-move', board(2), { text: 'j' }))).toEqual({ type: 'cursor', id: 19 })
    expect(lands(perform('cursor-move', board(11), { text: 'j' }))).toEqual({ type: 'cursor', id: 13 })
    expect(lands(perform('cursor-lane', board(8), { text: 'l' }))).toEqual({ type: 'cursor', id: 11 })
    expect(lands(perform('cursor-lane', board(11), { text: 'l' }))).toEqual({ type: 'cursor', id: 2 })
    expect(lands(perform('cursor-lane', board(11), { text: 'h' }))).toEqual({ type: 'cursor', id: 8 })
  })
  it('fold folds an open row and goes to the parent from a leaf; unfold opens and goes to the first child', () => {
    expect(perform('fold', tree(1)).ui).toEqual([{ type: 'fold', id: 1, folded: true }])
    expect(lands(perform('fold', tree(8)))).toEqual({ type: 'cursor', id: 1 })
    expect(lands(perform('fold', tree(2, { folded: [2] })))).toEqual({ type: 'cursor', id: 1 })
    expect(perform('unfold', tree(2, { folded: [2] })).ui).toEqual([{ type: 'fold', id: 2, folded: false }])
    expect(lands(perform('unfold', tree(2)))).toEqual({ type: 'cursor', id: 3 })
  })
})

describe('actionForKey', () => {
  const pick = (k: ReturnType<typeof key>, ui: Partial<Ui>) => actionForKey(k, ctx(seedDoc(), ui))?.id
  it('the row decides between new-task and new-subtask', () => {
    const t = { face: 'tree' as const, zone: 'tree' as const }
    expect(pick(key('+', { shiftKey: true }), { ...t, cursor: 1 })).toBe('new-task')
    expect(pick(key('+', { shiftKey: true }), { ...t, cursor: 2 })).toBe('new-subtask')
    expect(pick(key('o'), { ...t, cursor: 2 })).toBe('new-task')
    expect(pick(key('o'), { ...t, cursor: 5 })).toBe('new-subtask')
  })
  it('Enter focuses a folder and opens a task', () => {
    expect(pick(key('Enter'), { face: 'tree', zone: 'tree', cursor: 1 })).toBe('focus-project')
    expect(pick(key('Enter'), { face: 'tree', zone: 'tree', cursor: 8 })).toBe('drawer-open')
  })
  it('h and l are tree folds and board lanes', () => {
    expect(pick(key('h'), { face: 'tree', zone: 'tree', cursor: 8 })).toBe('fold')
    expect(pick(key('h'), { cursor: 8 })).toBe('cursor-lane')
    expect(pick(key('Tab'), { cursor: 8 })).toBeUndefined()
    expect(pick(key('Tab'), { face: 'tree', zone: 'tree', cursor: 8 })).toBe('indent')
    expect(pick(key('Tab', { shiftKey: true }), { face: 'tree', zone: 'tree', cursor: 8 })).toBe('outdent')
  })
  it('d finishes a card and ticks a line', () => {
    expect(pick(key('d'), { cursor: 8 })).toBe('set-done')
    expect(pick(key('d'), { face: 'tree', zone: 'tree', cursor: 5 })).toBe('tick')
    expect(pick(key('d', { ctrlKey: true }), { cursor: 8 })).toBeUndefined()
  })
  it('a text field takes every key but the all-focus ones', () => {
    const typing = { cursor: 8, edit: { kind: 'rename' as const, id: 8 } }
    expect(pick(key('d'), typing)).toBeUndefined()
    expect(pick(key('?', { shiftKey: true }), { ...typing })).toBeUndefined()
    expect(pick(key('k', { ctrlKey: true }), typing)).toBe('palette')
    expect(pick(key('d'), { cursor: 8, zone: 'prompt' })).toBeUndefined()
  })
  it('an open menu, picker or confirm takes the keys', () => {
    expect(pick(key('d'), { cursor: 8, menu: { id: 8, x: -1, y: -1 } })).toBeUndefined()
    expect(pick(key('d'), { cursor: 8, picker: 8 })).toBeUndefined()
    expect(pick(key('x'), { cursor: 1, confirm: { id: 1, count: 7 } })).toBeUndefined()
  })
  it('the rest', () => {
    expect(pick(key('?', { shiftKey: true }), {})).toBe('help')
    expect(pick(key('z', { ctrlKey: true }), {})).toBe('undo')
    expect(pick(key('Z', { ctrlKey: true, shiftKey: true }), {})).toBe('redo')
    expect(pick(key('v'), {})).toBe('pivot')
    expect(pick(key('N', { shiftKey: true }), {})).toBe('new-folder')
    expect(pick(key('Escape'), { cursor: 8, open: 8, zone: 'drawer' })).toBe('drawer-close')
    expect(pick(key('3'), { cursor: 8 })).toBe('set-active')
    expect(pick(key('C', { shiftKey: true }), { cursor: 8 })).toBe('cowork')
    expect(pick(key('x'), { cursor: 1, face: 'tree', zone: 'tree' })).toBe('delete')
  })
})

describe('the sheet', () => {
  it('settings opens the sheet on the short list; `,` is its key, and it is no row action', () => {
    expect(perform('settings', ctx()).ui).toEqual([{ type: 'sheet', sheet: { kind: 'settings' } }])
    expect(actionForKey(key(','), ctx())?.id).toBe('settings')
    expect(actionForKey(key(','), ctx(seedDoc(), { cursor: 8, open: 8, zone: 'drawer' }))?.id).toBe('settings')
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('settings')
  })
  it('an open sheet has the keys: only the all-focus ones pass', () => {
    const under = ctx(seedDoc(), { cursor: 8, zone: 'tree', sheet: { kind: 'settings' } })
    expect(actionForKey(key('d'), under)).toBeUndefined() // the sheet has the keys
    expect(actionForKey(key(','), under)).toBeUndefined()
    expect(actionForKey(key('?', { shiftKey: true }), under)).toBeUndefined()
    expect(actionForKey(key('k', { ctrlKey: true }), under)?.id).toBe('palette')
  })
  it('undo and redo pass an open sheet: a dust from the review is one key away', () => {
    const under = ctx(seedDoc(), { cursor: 8, zone: 'tree', sheet: { kind: 'review' } })
    expect(actionForKey(key('z', { ctrlKey: true }), under)?.id).toBe('undo')
    expect(actionForKey(key('u'), under)?.id).toBe('undo')
    expect(actionForKey(key('y', { ctrlKey: true }), under)?.id).toBe('redo')
    expect(actionForKey(key('Z', { ctrlKey: true, shiftKey: true }), under)?.id).toBe('redo')
    // Only the sheet: a menu, the picker or the confirm over it still takes every key; so does a text field.
    expect(actionForKey(key('z', { ctrlKey: true }), ctx(seedDoc(), { sheet: { kind: 'review' }, menu: { id: 8, x: -1, y: -1 } }))).toBeUndefined()
    expect(actionForKey(key('z', { ctrlKey: true }), ctx(seedDoc(), { sheet: { kind: 'review' }, confirm: { id: 1, count: 7 } }))).toBeUndefined()
    expect(actionForKey(key('u'), ctx(seedDoc(), { sheet: { kind: 'review' }, zone: 'prompt' }))).toBeUndefined()
  })
})

describe('export and import a file', () => {
  it('export writes the board to vault-YYYY-MM-DD-HHMM.json and says its size; the board is untouched', () => {
    const out = perform('export-file', ctx())
    expect(out.file!.name).toBe('vault-2026-12-10-2100.json')
    expect(importText(out.file!.text)).toEqual(seedDoc())
    expect(out.say!.text).toMatch(/^wrote vault-2026-12-10-2100\.json · \d+ KB$/)
    expect(out.doc).toBeUndefined()
    // The size is the file's UTF-8 bytes, not its UTF-16 length.
    const wide = updateNode(seedDoc(), 8, { body: '🔥'.repeat(2000) })
    const big = perform('export-file', ctx(wide))
    expect(big.say!.text).toBe(`wrote vault-2026-12-10-2100.json · ${sizeLabel(new TextEncoder().encode(big.file!.text).length)}`)
  })
  it('import without a file asks for one; with one it replaces the board as one step', () => {
    expect(perform('import-file', ctx())).toEqual({ pick: 'import' })
    const read = perform('import-file', ctx(), { text: exportText(removeNode(seedDoc(), 20)), name: 'board.json' })
    expect(read.swap).toBe(true)
    expect(read.doc!.nodes).toHaveLength(seedDoc().nodes.length - 2)
    expect(read.say).toEqual({ text: `read board.json · ${read.doc!.nodes.length} rows · undo puts yours back`, code: 0 })
    // An old SPECK save reads too.
    expect(perform('import-file', ctx(), { text: 'NEST\n  NODE 1 "p" status none', name: 'speck.txt' }).say).toEqual({ text: 'read speck.txt · 1 rows · undo puts yours back', code: 0 })
  })
  it('a file that is neither changes nothing and says so', () => {
    expect(perform('import-file', ctx(), { text: 'hello', name: 'notes.txt' })).toEqual({ say: { text: "notes.txt isn't a VAULT export or a SPECK save. nothing changed.", code: 1 } })
    expect(perform('import-file', ctx(), { text: '{"nodes": [', name: 'half.json' }).say).toEqual({ text: "half.json isn't a VAULT export or a SPECK save. nothing changed.", code: 1 })
  })
  it('Ctrl+S and Ctrl+O work anywhere, a text field and the sheet included; neither is a row action', () => {
    const s = key('s', { ctrlKey: true })
    const o = key('o', { ctrlKey: true })
    for (const ui of [{}, { zone: 'prompt' as const }, { cursor: 8, edit: { kind: 'rename' as const, id: 8 } }, { sheet: { kind: 'settings' as const } }, { menu: { id: 8, x: -1, y: -1 } }]) {
      expect(actionForKey(s, ctx(seedDoc(), ui))?.id).toBe('export-file')
      expect(actionForKey(o, ctx(seedDoc(), ui))?.id).toBe('import-file')
    }
    expect(actionForKey(key('s', { metaKey: true }), ctx())?.id).toBe('export-file')
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('export-file')
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('import-file')
  })
})

describe('snapshots', () => {
  const T1 = NOW - 3_600_000
  const snaps = () => [
    { at: NOW - 60_000, doc: seedDoc() },
    { at: T1, doc: removeNode(seedDoc(), 15) },
  ]
  const c = { ...ctx(), snaps }
  it('opens the sheet; restore N swaps the Nth in, as one step, and says so', () => {
    expect(perform('snapshots', c).ui).toEqual([{ type: 'sheet', sheet: { kind: 'snapshots' } }])
    const out = perform('snapshots', c, { text: '2' })
    expect(out.swap).toBe(true)
    expect(out.doc!.nodes).toEqual(snaps()[1].doc.nodes)
    expect(out.say).toEqual({ text: `restored the ${snapStamp(T1)} snapshot · undo puts the newer one back`, code: 0 })
  })
  it('a number past the list, or not a number, changes nothing', () => {
    expect(perform('snapshots', c, { text: '9' })).toEqual({ say: { text: 'no snapshot 9. snapshots lists them', code: 1 } })
    expect(perform('snapshots', c, { text: '0' }).say).toEqual({ text: 'no snapshot 0. snapshots lists them', code: 1 })
    expect(perform('snapshots', c, { text: 'mine' }).doc).toBeUndefined()
    expect(perform('snapshots', ctx(), { text: '1' }).say).toEqual({ text: 'no snapshot 1. snapshots lists them', code: 1 })
  })
  it('a sheet row restores its own snapshot by time, even when a newer one has been prepended since', () => {
    const newer = { at: NOW - 1000, doc: removeNode(seedDoc(), 20) }
    const later = { ...c, snaps: () => [newer, ...snaps()] }
    const out = perform('snapshots', later, { at: T1 })
    expect(out.swap).toBe(true)
    expect(out.doc!.nodes).toEqual(snaps()[1].doc.nodes)
    expect(out.say!.text).toBe(`restored the ${snapStamp(T1)} snapshot · undo puts the newer one back`)
    expect(perform('snapshots', c, { at: 12345 }).doc).toBeUndefined()
    expect(perform('snapshots', c, { at: 12345 }).say!.code).toBe(1)
  })
  it('S opens it from anywhere but a text field; it is not a row action', () => {
    expect(actionForKey(key('S', { shiftKey: true }), ctx())?.id).toBe('snapshots')
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('snapshots')
  })
})

describe('the wire', () => {
  const wired = (w: Partial<WireState> = {}): Ctx => ({ ...ctx(), wire: { on: false, status: 'off', url: 'http://localhost:7331', token: false, ...w } })
  const status = (w: Partial<WireState>) => perform('wire', wired(w), { text: 'status' }).say!.text
  it('bare, it opens the wire sheet; w is its key from anywhere but a text field; it is no row action', () => {
    expect(perform('wire', wired()).ui).toEqual([{ type: 'sheet', sheet: { kind: 'wire' } }])
    expect(actionForKey(key('w'), ctx())?.id).toBe('wire')
    expect(actionForKey(key('w'), ctx(seedDoc(), { cursor: 8, open: 8, zone: 'drawer' }))?.id).toBe('wire')
    expect(actionForKey(key('w'), ctx(seedDoc(), { zone: 'prompt' }))).toBeUndefined()
    expect(actionForKey(key('w'), ctx(seedDoc(), { sheet: { kind: 'settings' } }))).toBeUndefined()
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('wire')
  })
  it('on and off flip the switch, never the board; what is already so changes nothing', () => {
    expect(perform('wire', wired(), { text: 'on' })).toEqual({ wire: 'on', say: { text: 'bridge connecting · localhost:7331', code: 0 } })
    expect(perform('wire', wired({ url: 'http://127.0.0.1:41234' }), { text: 'on' }).say!.text).toBe('bridge connecting · 127.0.0.1:41234')
    expect(perform('wire', wired({ on: true, status: 'online' }), { text: 'on' })).toEqual({ say: { text: 'nothing changed.', code: 0 } })
    expect(perform('wire', wired({ on: true, status: 'online' }), { text: 'off' })).toEqual({ wire: 'off', say: { text: 'bridge off · local only', code: 0 } })
    expect(perform('wire', wired(), { text: 'off' })).toEqual({ say: { text: 'nothing changed.', code: 0 } })
    expect(perform('wire', wired({ on: true, status: 'offline' }), { text: 'off' }).wire).toBe('off')
    expect(perform('wire', wired(), { text: 'sideways' })).toEqual({ say: { text: 'wire on — or wire off, wire status', code: 1 } })
  })
  it('status says the bridge and whether a token is saved, never the token', () => {
    expect(status({})).toBe('bridge off · local only · no token. run vault-agent token (or serve) for the link')
    expect(status({ on: true, status: 'online', token: true })).toBe('bridge on · localhost:7331 · token saved')
    expect(status({ on: true, status: 'connecting', url: 'http://127.0.0.1:41234', token: true })).toBe('bridge connecting · 127.0.0.1:41234 · token saved')
    expect(status({ on: true, status: 'offline' })).toBe('bridge offline · working locally · no token. run vault-agent token (or serve) for the link')
    expect(wireLine({ on: true, status: 'refused', url: 'http://localhost:7331', token: true })).toMatch(/^bridge refused this address\. start it with --origin /)
    expect(wireLine({ on: false, status: 'off', url: 'http://localhost:7331', token: true })).toBe('bridge off · local only')
  })
})

describe('restore mine', () => {
  const offer: Say = { text: "took vault-agent's copy (rev 41). yours is in snapshots", code: 0, act: { label: 'restore mine', run: () => {} } }
  it('M answers only a standing offer of restore mine', () => {
    expect(actionForKey(key('M', { shiftKey: true }), ctx())).toBeUndefined() // M answers only a standing offer
    expect(actionForKey(key('M', { shiftKey: true }), ctx(seedDoc(), { offer }))?.id).toBe('restore-mine')
    expect(actionForKey(key('M', { shiftKey: true }), ctx(seedDoc(), { offer, cursor: 8, zone: 'tree' }))?.id).toBe('restore-mine')
    // Something else holds the keys: a field, the prompt line, the sheet.
    expect(actionForKey(key('M', { shiftKey: true }), ctx(seedDoc(), { offer, zone: 'prompt' }))).toBeUndefined()
    expect(actionForKey(key('M', { shiftKey: true }), ctx(seedDoc(), { offer, sheet: { kind: 'wire' } }))).toBeUndefined()
    // Another offer (`redo` after undoing the helper's change) is not restore mine.
    const redo: Say = { text: "undid vault-agent's change", code: 0, act: { label: 'redo', run: () => {} } }
    expect(actionForKey(key('M', { shiftKey: true }), ctx(seedDoc(), { offer: redo }))?.id).not.toBe('restore-mine')
    expect(menuFor(ctx(seedDoc(), { offer }), 8).map((a) => a.id)).not.toContain('restore-mine')
  })
  it('takes the standing offer, or says there is nothing to restore', () => {
    expect(perform('restore-mine', ctx(seedDoc(), { offer }))).toEqual({ offer: 'take' })
    expect(perform('restore-mine', ctx())).toEqual({ say: { text: 'nothing to restore.', code: 1 } })
    const redo: Say = { text: "undid vault-agent's change", code: 0, act: { label: 'redo', run: () => {} } }
    expect(perform('restore-mine', ctx(seedDoc(), { offer: redo }))).toEqual({ say: { text: 'nothing to restore.', code: 1 } })
  })
})

describe('fix wave: reorder, dock, body on a subtask, the delete trail', () => {
  it('reorder with a `before` under another parent is refused: not siblings', () => {
    // Create wireframes (5, in SITE REDESIGN) above NAV RESTRUCTURE (8, in homepage).
    const out = perform('reorder', ctx(), { id: 5, before: 8 })
    expect(out.doc).toBeUndefined()
    expect(out.say).toEqual({ text: 'Create wireframes and NAV RESTRUCTURE are not siblings. mv it there first', code: 1 })
  })
  it('move with a `before` lands in the new parent, above that row, in one step', () => {
    const out = perform('move', ctx(), { id: 5, parent: 1, before: 8 })
    expect(byId(out.doc!, 5)?.parent).toBe(1)
    const sibs = childrenOf(out.doc!, 1).map((n) => n.id)
    expect(sibs.indexOf(5)).toBe(sibs.indexOf(8) - 1)
  })
  it('m on a loose card picked back onto its own parent docks it', () => {
    const loose = perform('set-rnd', ctx(), { id: 5 }).doc!
    const out = perform('move', ctx(loose), { id: 5, parent: 2 })
    expect(byId(out.doc!, 5)?.loose).toBeUndefined()
    expect(lastEvent(out.doc!)).toEqual({ at: NOW, kind: 'moved', text: 'docked “Create wireframes”', node: 2 })
  })
  it('body and prompt on a subtask open the card it belongs to, and edit the card', () => {
    for (const [action, field] of [
      ['set-body', 'body'],
      ['set-prompt', 'prompt'],
    ] as const) {
      expect(perform(action, ctx(), { id: 5 }).ui, action).toEqual([
        { type: 'open', id: 2 },
        { type: 'cursor', id: 5, zone: 'drawer' },
        { type: 'edit', edit: { kind: 'field', id: 2, field } },
      ])
    }
  })
  it('the delete trail names an untitled row `_`, as everything else does', () => {
    const doc = updateNode(seedDoc(), 8, { title: '   ' })
    const out = perform('delete', ctx(doc), { id: 8 })
    expect(lastEvent(out.doc!)).toEqual({ at: NOW, kind: 'deleted', text: 'deleted “_”' })
  })
})

describe('marks', () => {
  const tree = (ui: Partial<Ui>, doc = seedDoc()) => ctx(doc, { zone: 'tree', face: 'tree', ...ui })
  it('Space toggles the cursor row (or t.id, and the cursor goes to the row named); it changes nothing but the ui', () => {
    expect(perform('mark', tree({ cursor: 8 }), { text: 'Space' }).ui).toEqual([{ type: 'marks', ids: [8] }])
    expect(perform('mark', tree({ cursor: 8, marks: [8] }), { text: 'Space' }).ui).toEqual([{ type: 'marks', ids: [] }])
    expect(perform('mark', tree({ cursor: 8, marks: [10] }), { id: 2 })).toEqual({ ui: [{ type: 'marks', ids: [10, 2] }, { type: 'cursor', id: 2 }] })
    expect(perform('mark', tree({ cursor: 8, marks: [10] }), { id: 8 })).toEqual({ ui: [{ type: 'marks', ids: [10, 8] }] })
    expect(perform('mark', tree({ cursor: null }), { text: 'Space' })).toEqual({})
  })
  it('J and Shift+↓ mark the cursor row and the one below and move there; K and Shift+↑ go up', () => {
    expect(perform('mark', tree({ cursor: 2, folded: [2] }), { text: 'J' }).ui).toEqual([{ type: 'marks', ids: [2, 8] }, { type: 'cursor', id: 8 }])
    expect(perform('mark', tree({ cursor: 2, folded: [2] }), { text: 'Shift+↓' }).ui).toEqual([{ type: 'marks', ids: [2, 8] }, { type: 'cursor', id: 8 }])
    expect(perform('mark', tree({ cursor: 8, folded: [2] }), { text: 'K' }).ui).toEqual([{ type: 'marks', ids: [8, 2] }, { type: 'cursor', id: 2 }])
    expect(perform('mark', tree({ cursor: 8, folded: [2] }), { text: 'Shift+↑' }).ui).toEqual([{ type: 'marks', ids: [8, 2] }, { type: 'cursor', id: 2 }])
    // In the task card they walk its lines, as j and k do.
    const card = ctx(seedDoc(), { zone: 'drawer', face: 'board', open: 2, cursor: 2 })
    expect(perform('mark', card, { text: 'J' }).ui).toEqual([{ type: 'marks', ids: [2, 3] }, { type: 'cursor', id: 3 }])
    // At the end it marks the cursor row and stays.
    expect(perform('mark', tree({ cursor: 1 }), { text: 'K' }).ui).toEqual([{ type: 'marks', ids: [1] }])
  })
  it('range adds every shown row from the cursor to t.id; Ctrl+A marks every row shown, or clears when all are', () => {
    expect(perform('mark', tree({ cursor: 8, marks: [8] }), { id: 10, text: 'range' }).ui).toEqual([{ type: 'marks', ids: [8, 9, 10] }, { type: 'cursor', id: 10 }])
    expect(perform('mark', tree({ cursor: 10 }), { id: 8, text: 'range' }).ui).toEqual([{ type: 'marks', ids: [8, 9, 10] }, { type: 'cursor', id: 8 }])
    expect(perform('mark', tree({ folded: [1, 9, 12, 15, 20] }), { text: 'Ctrl+A' }).ui).toEqual([{ type: 'marks', ids: [1, 9, 12, 15, 20] }])
    expect(perform('mark', tree({ folded: [1, 9, 12, 15, 20], marks: [20, 15, 12, 9, 1] }), { text: 'Ctrl+A' }).ui).toEqual([{ type: 'marks', ids: [] }])
  })
  it('on the board the order is the lanes’', () => {
    const board = ctx(seedDoc(), { zone: 'board', face: 'board', cursor: 8 })
    // pending 8 10, r&d 11 13 14, active 2 19
    expect(perform('mark', board, { text: 'J' }).ui).toEqual([{ type: 'marks', ids: [8, 10] }, { type: 'cursor', id: 10 }])
    expect(perform('mark', board, { id: 13, text: 'range' }).ui).toEqual([{ type: 'marks', ids: [8, 10, 11, 13] }, { type: 'cursor', id: 13 }])
    expect(perform('mark', ctx(seedDoc(), { zone: 'board', face: 'board' }), { text: 'Ctrl+A' }).ui).toEqual([{ type: 'marks', ids: [8, 10, 11, 13, 14, 2, 19] }])
  })
  it('its keys: Space, J, K, Shift+↓, Shift+↑, Ctrl+A, with field focus', () => {
    const c = tree({ cursor: 8 })
    expect(actionForKey(key(' '), c)?.id).toBe('mark')
    expect(actionForKey(key('J', { shiftKey: true }), c)?.id).toBe('mark')
    expect(actionForKey(key('K', { shiftKey: true }), c)?.id).toBe('mark')
    expect(actionForKey(key('ArrowDown', { shiftKey: true }), c)?.id).toBe('mark')
    expect(actionForKey(key('ArrowUp', { shiftKey: true }), c)?.id).toBe('mark')
    expect(actionForKey(key('a', { ctrlKey: true }), c)?.id).toBe('mark')
    expect(actionForKey(key('ArrowDown'), c)?.id).toBe('cursor-move')
    expect(actionForKey(key('j'), c)?.id).toBe('cursor-move')
    expect(actionForKey(key('a', { ctrlKey: true }), tree({ cursor: 8, zone: 'prompt' }))).toBeUndefined()
    expect(actionForKey(key(' '), tree({ cursor: 8, edit: { kind: 'rename', id: 8 } }))).toBeUndefined()
  })
})

describe('batch: an action on a marked row acts on every marked row', () => {
  const tree = (ui: Partial<Ui>, doc = seedDoc()) => ctx(doc, { zone: 'tree', face: 'tree', ...ui })
  it('folds the action over the marked rows into one doc and says how many', () => {
    const moved = performBatch('set-rnd', tree({ marks: [8, 10, 11] })) // 11 is r&d already
    expect([8, 10, 11].map((id) => byId(moved.doc!, id)!.status)).toEqual(['rnd', 'rnd', 'rnd'])
    expect(moved.say).toEqual({ text: 'r&d · 2 rows', code: 0 })
    expect(moved.ui).toContainEqual({ type: 'marks', ids: [] })
    // Each row gets its own trail line, as by key.
    expect(moved.doc!.events.slice(-2)).toEqual([
      { at: NOW, kind: 'moved', text: '→ R&D', node: 8 },
      { at: NOW, kind: 'moved', text: '→ R&D', node: 10 },
    ])
  })
  it('one row changed: that row’s own words; nothing changed: says so, or the first refusal', () => {
    expect(performBatch('set-rnd', tree({ marks: [8, 11] })).say).toEqual({ text: 'NAV RESTRUCTURE → R&D', code: 0 })
    const none = performBatch('set-rnd', tree({ marks: [11, 13] }))
    expect(none).toEqual({ say: { text: 'nothing changed.', code: 0 } })
    const full = { ...seedDoc(), nodes: seedDoc().nodes.map((n) => ([2, 8, 10].includes(n.id) ? { ...n, tonight: true } : n)) }
    expect(performBatch('tonight', tree({ marks: [13] }, sanitizeDoc(full))).say).toEqual({ text: 'tonight holds three. drop one first.', code: 1 })
  })
  it('a key acts on the marks: the when holds if it holds for any marked row', () => {
    expect(actionForKey(key('2'), tree({ cursor: null, marks: [8, 10] }))?.id).toBe('set-rnd')
    expect(actionForKey(key('d'), tree({ cursor: 1, marks: [5] }))?.id).toBe('tick')
    expect(actionForKey(key('d'), tree({ cursor: 1 }))).toBeUndefined()
  })
  it('batches: a BATCH action aimed at a marked row (a key: the cursor\'s row), while rows are marked', () => {
    const c = tree({ cursor: 8, marks: [10, 11] })
    // Marks left behind do not ride along: the cursor is on an unmarked row, so a key takes that row alone.
    expect(batches('set-rnd', c, {})).toBe(false)
    expect(batches('set-rnd', tree({ cursor: 10, marks: [10, 11] }), {})).toBe(true)
    expect(batches('set-rnd', tree({ cursor: 10, marks: [10, 11] }), { text: 'x' })).toBe(true)
    expect(batches('set-rnd', tree({ cursor: null, marks: [10, 11] }), {})).toBe(false)
    expect(batches('set-rnd', c, { id: 10 })).toBe(true)
    expect(batches('set-rnd', c, { id: 8 })).toBe(false) // the mouse on an unmarked row: that row alone
    expect(batches('rename', c, {})).toBe(false)
    expect(batches('set-rnd', tree({ cursor: 8 }), {})).toBe(false)
    expect([...BATCH].sort()).toEqual(['delete', 'move', 'rm-r-folder', 'set-active', 'set-done', 'set-due', 'set-dusted', 'set-pending', 'set-rnd', 'set-start', 'set-urgent', 'shove', 'tick', 'tonight', 'yank'])
  })
  it('the menu on a marked row lists what applies to any marked row', () => {
    const c = tree({ cursor: 1, marks: [1, 8] })
    expect(menuFor(c, 1).map((a) => a.id)).toContain('set-rnd')
    expect(menuFor(c, 9).map((a) => a.id)).not.toContain('set-rnd') // 9 is not marked
    expect(menuFor(c, 8).map((a) => a.id)).toContain('mark')
    expect(menuFor(c, 8).map((a) => a.id)).not.toContain('batch')
  })
  // Review Focus 2: homepage/ (1), SITE REDESIGN inside it (2), MARKET RESEARCH elsewhere (13)
  it('a folder and its own child: the child rides with the folder; the one confirm asks once with the true count', () => {
    const c = tree({ marks: [1, 2, 13] })
    // With rows marked the confirm counts every row that goes: homepage/ and its 7, and MARKET RESEARCH.
    expect(performBatch('delete', c)).toEqual({ ui: [{ type: 'confirm', confirm: { id: 1, count: 9, rows: true } }] })
    // One marked folder reads exactly as the same delete unmarked.
    expect(performBatch('delete', tree({ marks: [1] }))).toEqual(perform('delete', tree({}), { id: 1 }))
    // A marked task's own subtasks count too, outside the marked folder: SITE REDESIGN and its 5, brand/ and its 2.
    expect(performBatch('delete', tree({ marks: [9, 2] }))).toEqual({ ui: [{ type: 'confirm', confirm: { id: 9, count: 9, rows: true } }] })
    const gone = performBatch('rm-r-folder', c, { id: 1, text: 'y' })
    expect(gone.doc!.nodes.map((n) => n.id)).toEqual(seedDoc().nodes.map((n) => n.id).filter((id) => id > 8 && id !== 13))
    expect(gone.say!.text).toBe('rm 2 rows · gone. undo')
    expect(gone.ui).toContainEqual({ type: 'confirm', confirm: null })
    expect(gone.ui).toContainEqual({ type: 'marks', ids: [] })
    expect(performBatch('rm-r-folder', c, { id: 1, text: 'n' })).toEqual({ ui: [{ type: 'confirm', confirm: null }] })
  })
  it('without a non-empty folder a delete just goes, top rows only', () => {
    const out = performBatch('delete', tree({ marks: [2, 5, 8], cursor: 8 }))
    expect(out.doc!.nodes.map((n) => n.id).filter((id) => id <= 8)).toEqual([1])
    expect(out.say).toEqual({ text: 'rm 2 rows · gone. undo', code: 0 })
    expect(out.ui).toContainEqual({ type: 'cursor', id: 9 })
  })
  it('move takes the top rows; a row moved into itself is skipped', () => {
    const out = performBatch('move', tree({ marks: [2, 5, 13] }), { parent: 9 })
    expect([2, 5, 13].map((id) => byId(out.doc!, id)!.parent)).toEqual([9, 2, 9])
    expect(out.say).toEqual({ text: 'move · 2 rows', code: 0 })
    // 8 rides with 1, and 1 cannot go into its own 2: nothing changed, and the refusal says why.
    expect(performBatch('move', tree({ marks: [1, 8] }), { parent: 2 })).toEqual({ say: { text: "can't move homepage into itself", code: 1 } })
  })
  it('a two-step action without its answer opens its picker or field once, on a marked row', () => {
    expect(performBatch('move', tree({ marks: [10, 8], cursor: 1 }))).toEqual({ ui: [{ type: 'picker', id: 8 }] })
    expect(performBatch('move', tree({ marks: [10, 8], cursor: 10 }))).toEqual({ ui: [{ type: 'picker', id: 10 }] })
    expect(performBatch('set-due', tree({ marks: [10, 8] }))).toEqual({ ui: [{ type: 'edit', edit: { kind: 'field', id: 8, field: 'due' } }] })
    // A folder takes no due date: the field opens on the first marked row that does.
    expect(performBatch('set-due', tree({ marks: [1, 10] }))).toEqual({ ui: [{ type: 'edit', edit: { kind: 'field', id: 10, field: 'due' } }] })
    const due = performBatch('set-due', tree({ marks: [10, 8] }), { id: 8, text: 'fri' })
    expect([8, 10].map((id) => byId(due.doc!, id)!.due)).toEqual(['2026-12-11', '2026-12-11'])
    expect(due.say).toEqual({ text: 'due · 2 rows', code: 0 })
    expect(due.ui).toContainEqual({ type: 'edit', edit: null })
    expect(performBatch('set-due', tree({ marks: [10, 8] }), { id: 8, text: 'soonish' })).toEqual({ say: { text: NOT_A_DATE, code: 1 } })
  })
  it('a drag with a `before` places the rows beside it; a row from another folder just changes lane, its place in the tree kept', () => {
    // MARKET RESEARCH (13, research) and UPDATE BRANDING (10, brand) dropped onto r&d above DESIGN EXPLORATION (11, brand).
    const out = performBatch('set-rnd', tree({ marks: [13, 10] }), { id: 10, before: 11 })
    expect([10, 13].map((id) => byId(out.doc!, id)!.status)).toEqual(['rnd', 'rnd'])
    expect(childrenOf(out.doc!, 12).map((n) => n.id)).toEqual([13, 14])
    const ids = out.doc!.nodes.map((n) => n.id)
    expect(ids.indexOf(10)).toBe(ids.indexOf(11) - 1)
    expect(ids.indexOf(13)).toBeGreaterThan(ids.indexOf(12))
  })
  it('a row that went is skipped without an error', () => {
    expect(byId(performBatch('set-dusted', tree({ marks: [8, 10] }, removeNode(seedDoc(), 10))).doc!, 8)!.status).toBe('dusted')
  })
  it('done never flips a done row back; urgent and tonight go one way', () => {
    expect([16, 8].map((id) => byId(performBatch('set-done', tree({ marks: [16, 8] })).doc!, id)!.status)).toEqual(['done', 'done'])
    expect(byId(performBatch('tick', tree({ marks: [3, 5] })).doc!, 3)!.status).toBe('done')
    const one = updateNode(seedDoc(), 8, { urgent: true })
    const on = performBatch('set-urgent', tree({ marks: [8, 10] }, one))
    expect([8, 10].map((id) => byId(on.doc!, id)!.urgent)).toEqual([true, true])
    const off = performBatch('set-urgent', tree({ marks: [8, 10] }, on.doc!))
    expect([8, 10].map((id) => byId(off.doc!, id)!.urgent)).toEqual([undefined, undefined])
    const lit = performBatch('tonight', tree({ marks: [2, 5, 8] })) // 5 is inside 2: one card
    expect([2, 8].map((id) => byId(lit.doc!, id)!.tonight)).toEqual([true, true])
  })
  it('every BATCH action has a batch of its own', () => {
    for (const id of BATCH) expect(() => performBatch(id, tree({ marks: [8, 10] }), { parent: 9, text: 'fri' }), id).not.toThrow()
    expect(() => performBatch('rename', tree({ marks: [8] }))).toThrow('no batch for rename')
  })
  it('batch is no key and no menu row: it runs the action its text names', () => {
    const out = perform('batch', tree({ marks: [8, 10] }), { text: 'set-active' })
    expect([8, 10].map((id) => byId(out.doc!, id)!.status)).toEqual(['active', 'active'])
    expect(menuFor(tree({ marks: [8] }), 8).map((a) => a.id)).not.toContain('batch')
  })
})

describe('yank and put', () => {
  // Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8, brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11, MARKET RESEARCH 13.
  const tree = (ui: Partial<Ui>, doc = seedDoc()) => ctx(doc, { zone: 'tree', face: 'tree', ...ui })
  const yanked = (ids: number[], ui: Partial<Ui> = {}) => tree({ clip: clipOf(seedDoc(), ids), ...ui })
  it('y copies the row and what is in it: the clip, and its tree text on the clipboard', () => {
    expect(perform('yank', tree({ cursor: 2 }))).toEqual({ copy: treeText(seedDoc(), 2), say: { text: 'yanked 1 row', code: 0 }, ui: [{ type: 'clip', clip: clipOf(seedDoc(), [2]) }] })
    expect(perform('yank', tree({ cursor: 8 }), { id: 1 }).ui).toEqual([{ type: 'clip', clip: clipOf(seedDoc(), [1]) }])
    expect(perform('yank', tree({ cursor: null }))).toEqual({})
  })
  it('p lands the copies after the cursor row, P inside it; a copy, not a move', () => {
    const after = perform('put', yanked([8], { cursor: 10 }), { text: 'p' })
    expect(childrenOf(after.doc!, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'NAV RESTRUCTURE', 'DESIGN EXPLORATION'])
    expect(after.say!.text).toBe('put 1 row → brand/')
    expect(byId(after.doc!, 8)).toBeDefined() // a copy, not a move
    expect(childrenOf(perform('put', yanked([8], { cursor: 10 }), { text: 'P' }).doc!, 10).map((n) => n.title)).toEqual(['NAV RESTRUCTURE'])
    const own = perform('put', yanked([2], { cursor: 5 }), { text: 'P' }) // into its own subtask: one copy, then it stops
    expect([own.doc!.nodes.length, childrenOf(own.doc!, 5).map((n) => n.title)]).toEqual([seedDoc().nodes.length + 6, ['SITE REDESIGN']])
    expect(perform('put', tree({ cursor: 8 }), { text: 'p' })).toEqual({ say: { text: 'nothing yanked.', code: 1 } })
    expect(perform('put', yanked([8]), { text: 'p' })).toEqual({ say: { text: 'which folder? cd into one first.', code: 1 } })
  })
  it('on a folder, p puts tasks inside it, last; a clip of folders goes after it; no key (the menu) is p', () => {
    const tasks = perform('put', yanked([8, 13], { cursor: 9 }), { text: 'p' })
    expect(childrenOf(tasks.doc!, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'NAV RESTRUCTURE', 'MARKET RESEARCH'])
    expect(tasks.say!.text).toBe('put 2 rows → brand/')
    const folders = perform('put', yanked([12], { cursor: 9 }), { text: 'p' })
    expect(childrenOf(folders.doc!, null).map((n) => n.title)).toEqual(['homepage', 'brand', 'research', 'research', 'vault-worldwide', 'archive'])
    expect(folders.say!.text).toBe('put 1 row → ~')
    expect(childrenOf(perform('put', yanked([8], { cursor: 10 }), { id: 10 }).doc!, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'NAV RESTRUCTURE', 'DESIGN EXPLORATION'])
  })
  it('put DEST/ (a given parent) lands them inside it, last; with no row, inside the folder in scope', () => {
    const into = perform('put', yanked([8]), { parent: 13 })
    expect(childrenOf(into.doc!, 13).map((n) => n.title)).toEqual(['NAV RESTRUCTURE'])
    expect(into.say!.text).toBe('put 1 row → MARKET RESEARCH/')
    expect(childrenOf(perform('put', yanked([8], { cwd: 9 }), { text: 'p' }).doc!, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'NAV RESTRUCTURE'])
    expect(childrenOf(perform('put', yanked([8], { cwd: 9, cursor: 8 }), { id: null }).doc!, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'NAV RESTRUCTURE'])
  })
  it('each top copy is stamped as a created row, its own (no claude mark, not on tonight, no time); the cursor goes to the first', () => {
    const doc = updateNode(claudeDoc(), 8, { tonight: true, spent: 600, touched: 5 })
    const out = perform('put', tree({ clip: clipOf(doc, [8, 2]), cursor: 10 }, doc), { text: 'p' })
    const [site, nav] = childrenOf(out.doc!, 9).slice(1, 3)
    expect([site.title, nav.title]).toEqual(['SITE REDESIGN', 'NAV RESTRUCTURE'])
    for (const n of [site, nav]) {
      expect(n.touched).toBe(NOW)
      for (const k of ['by', 'tonight', 'spent']) expect(n).not.toHaveProperty(k)
    }
    expect(childrenOf(out.doc!, site.id).every((n) => n.by === undefined && n.touched === undefined)).toBe(true)
    expect(out.doc!.events.slice(-2)).toEqual([
      { at: NOW, kind: 'created', text: 'created', node: site.id },
      { at: NOW, kind: 'created', text: 'created', node: nav.id },
    ])
    expect(out.ui).toEqual([{ type: 'cursor', id: site.id }])
    // A copy that lands as a line inside a task writes its line on that card, as a new subtask does.
    const line = perform('put', yanked([8], { cursor: 10 }), { text: 'P' })
    expect(lastEvent(line.doc!)).toEqual({ at: NOW, kind: 'created', text: 'added “NAV RESTRUCTURE”', node: 10 })
    expect(byId(line.doc!, 10)!.touched).toBe(NOW)
  })
  it('yank is a batch: on a marked row it yanks every marked row, the top rows only, and the marks go', () => {
    const out = performBatch('yank', tree({ marks: [5, 2, 13], cursor: 8 }))
    expect(out).toEqual({ copy: clipOf(seedDoc(), [2, 13]).text, say: { text: 'yanked 2 rows', code: 0 }, ui: [{ type: 'clip', clip: clipOf(seedDoc(), [2, 13]) }, { type: 'marks', ids: [] }] })
    expect(batches('yank', tree({ marks: [5], cursor: 5 }), {})).toBe(true)
    expect(batches('yank', tree({ marks: [5], cursor: 8 }), {})).toBe(false)
    expect(batches('yank', tree({ marks: [5] }), { id: 8 })).toBe(false)
  })
  it('keys: y and Ctrl+C yank a row; p and P put while a clip is held; never in a text field', () => {
    const c = yanked([8], { cursor: 10 })
    expect(actionForKey(key('y'), c)?.id).toBe('yank')
    expect(actionForKey(key('c', { ctrlKey: true }), c)?.id).toBe('yank')
    expect(actionForKey(key('c', { metaKey: true }), c)?.id).toBe('yank')
    expect(actionForKey(key('C', { ctrlKey: true, shiftKey: true }), c)).toBeUndefined()
    expect(actionForKey(key('c', { ctrlKey: true }), tree({ cursor: null }))).toBeUndefined() // no row: the browser's own copy
    expect(actionForKey(key('c', { ctrlKey: true }), yanked([8], { cursor: 10, zone: 'prompt' }))).toBeUndefined()
    expect(actionForKey(key('p'), c)?.id).toBe('put')
    expect(actionForKey(key('P', { shiftKey: true }), c)?.id).toBe('put')
    expect(actionForKey(key('p'), tree({ cursor: 10 }))).toBeUndefined()
    expect(actionForKey(key('y'), yanked([8], { cursor: 10, edit: { kind: 'rename', id: 10 } }))).toBeUndefined()
  })
  it('the menu: copy on any row, paste here while a clip is held', () => {
    expect(menuFor(tree({}), 8).map((a) => a.id)).toContain('yank')
    expect(menuFor(tree({}), 8).map((a) => a.id)).not.toContain('put')
    expect(menuFor(yanked([8]), 9).map((a) => a.id)).toContain('put')
    expect(menuFor(yanked([8]), null).map((a) => a.id)).toContain('put')
    expect(ACTIONS.find((a) => a.id === 'yank')!.label).toBe('copy')
    expect(ACTIONS.find((a) => a.id === 'put')!.label).toBe('paste here')
  })
})

describe('batch on the lane keys: one copy of the board, exactly what one row at a time gives', () => {
  // Every row of the seed, Claude's rows and a three-deep line included: folders, cards in every lane, done cards, lines ticked and not.
  const deep = addNode(claudeDoc(), { parent: 5, title: 'deep line' })
  const doc = deep.doc
  const marks = doc.nodes.map((n) => n.id)
  const c = ctx(doc, { zone: 'tree', face: 'tree', marks })
  /** The per-row registry runs, one after another, skipping what a batch skips. */
  const oneByOne = (id: string, t: Target = {}) => {
    let d = doc
    let changed = 0
    for (const r of marks) {
      const node = byId(d, r)
      if (!node || ((id === 'set-done' || id === 'tick') && node.status === 'done')) continue
      // shove takes cards only (its own when); the lane keys take any row.
      if (id === 'shove' && !ACTIONS.find((a) => a.id === 'shove')!.when!(c, r)) continue
      const out = perform(id, { ...c, doc: d }, { ...t, id: r })
      if (out.doc) {
        d = out.doc
        changed += 1
      }
    }
    return { doc: d, changed }
  }
  const cases: Array<[string, Target]> = [
    ['set-pending', {}],
    ['set-rnd', {}],
    ['set-active', {}],
    ['set-done', {}],
    ['tick', {}],
    ['set-dusted', {}],
    ['shove', { text: 'Shift+L' }],
    ['shove', { text: 'Shift+H' }],
  ]
  for (const [id, t] of cases) {
    it(`${id} ${t.text ?? ''}`, () => {
      const want = oneByOne(id, t)
      const got = performBatch(id, c, t)
      expect(want.changed).toBeGreaterThan(1)
      expect(got.doc).toEqual(want.doc)
      expect(got.say).toEqual({ text: `${ACTIONS.find((a) => a.id === id)!.label} · ${want.changed} rows`, code: 0 })
      expect(got.ui).toEqual([{ type: 'marks', ids: [] }])
    })
  }
})

describe('every batch on one copy: exactly what one row at a time gives', () => {
  // The seed with Claude's rows, a three-deep line, a due date, an urgent row and one loose card.
  const doc = (() => {
    let d = addNode(claudeDoc(), { parent: 5, title: 'deep line' }).doc
    d = updateNode(updateNode(updateNode(d, 10, { due: '2026-12-11', urgent: true }), 13, { urgent: true }), 2, { due: '2026-12-20' })
    return pullCard(d, 7, 'rnd')
  })()
  const tree = (marks: number[]) => ctx(doc, { zone: 'tree', face: 'tree', marks })
  /** The registry's own runs, one row after another, passing over what a batch passes over. */
  const oneByOne = (id: string, c: Ctx, t: Target = {}) => {
    const def = ACTIONS.find((a) => a.id === id)!
    const marked = new Set(c.ui.marks)
    const all = c.doc.nodes.filter((n) => marked.has(n.id)).map((n) => n.id)
    // A lane key's own when only says the row is there already; with a place it may still move, so any row will do.
    const lanes = ['set-pending', 'set-rnd', 'set-active', 'set-done', 'tick', 'set-dusted']
    const applies = (r: number) => id === 'rm-r-folder' || (lanes.includes(id) ? byId(c.doc, r)?.parent != null : !def.when || def.when(c, r))
    const rows = (['delete', 'rm-r-folder', 'move'].includes(id) ? topRows(c.doc, all) : all).filter(applies)
    const on =
      id === 'set-urgent' ? !rows.every((r) => byId(c.doc, r)!.urgent === true) : id === 'tonight' ? !rows.every((r) => cardOf(c.doc, r)?.tonight === true) : null
    let d = c.doc
    let changed = 0
    for (const r of rows) {
      const node = byId(d, r)
      if (!node) continue
      if ((id === 'set-done' || id === 'tick') && node.status === 'done') continue
      if (id === 'set-urgent' && (node.urgent === true) === on) continue
      if (id === 'tonight' && (cardOf(d, r)?.tonight === true) === on) continue
      const elsewhere = lanes.includes(id) && t.before != null && byId(d, t.before)?.parent !== node.parent
      const out = perform(id, { ...c, doc: d }, elsewhere ? { ...t, id: r, before: undefined } : { ...t, id: r })
      if (out.doc) {
        d = out.doc
        changed += 1
      }
    }
    return { doc: d, changed }
  }
  const label = (id: string) => ACTIONS.find((a) => a.id === id)!.label
  const cases: Array<[string, string, number[], Target, string]> = [
    ['urgent: on for all, one way', 'set-urgent', [8, 10, 13, 5, 1], {}, 'urgent'],
    ['tonight: three, then refused', 'tonight', [2, 5, 8, 10, 11, 13, 14], {}, 'tonight'],
    ['due fri', 'set-due', [2, 5, 8, 10, 1], { id: 8, text: 'fri' }, 'due'],
    ['due cleared', 'set-due', [2, 8, 10], { id: 10, text: '-' }, 'due'],
    ['start +3d', 'set-start', [2, 5, 8], { id: 8, text: '+3d' }, 'start'],
    ['move into brand', 'move', [2, 5, 8, 13, 14, 19, 21, 3], { id: 8, parent: 9 }, 'move'],
    ['move into brand, above UPDATE BRANDING', 'move', [2, 8, 13], { id: 8, parent: 9, before: 10 }, 'move'],
    ['move back into SITE REDESIGN: the loose one docks', 'move', [7, 8, 13], { id: 8, parent: 2 }, 'move'],
    ['drop on r&d above MARKET RESEARCH', 'set-rnd', [2, 8, 13, 14], { id: 14, before: 13 }, 'r&d'],
  ]
  for (const [what, id, marks, t, word] of cases) {
    it(what, () => {
      const want = oneByOne(id, tree(marks), t)
      const got = performBatch(id, tree(marks), t)
      expect(want.changed, what).toBeGreaterThan(1)
      expect(got.doc).toEqual(want.doc)
      expect(got.say).toEqual({ text: `${word} · ${want.changed} rows`, code: 0 })
      expect(got.ui).toContainEqual({ type: 'marks', ids: [] })
      expect(word).toBe(label(id))
    })
  }
  it('delete and rm -r: the rows that go, on one copy, as one at a time', () => {
    const plain = tree([2, 5, 8, 13])
    expect(performBatch('delete', plain).doc).toEqual(oneByOne('delete', plain).doc)
    const folders = tree([1, 2, 13, 20])
    expect(performBatch('rm-r-folder', folders, { id: 1, text: 'y' }).doc).toEqual(oneByOne('rm-r-folder', folders, { text: 'y' }).doc)
  })
  it('a batch respects each row’s when: shove passes over a line; d finishes a card and ticks a line', () => {
    const shoved = performBatch('shove', tree([5, 8]), { text: 'Shift+L' })
    expect([5, 8].map((id) => byId(shoved.doc!, id)!.status)).toEqual(['pending', 'rnd'])
    expect(byId(shoved.doc!, 5)!.loose).toBeUndefined()
    expect(shoved.say).toEqual({ text: 'NAV RESTRUCTURE → R&D', code: 0 })
    expect(actionForKey(key('d'), tree([5, 8]))?.id).toBe('set-done')
    const done = performBatch('set-done', tree([5, 8]))
    expect([5, 8].map((id) => byId(done.doc!, id)!.status)).toEqual(['done', 'done'])
    expect(actionForKey(key('d'), tree([5, 6]))?.id).toBe('tick')
    expect(performBatch('set-done', tree([1, 9])).say).toEqual({ text: 'nothing changed.', code: 0 }) // folders: nothing to finish
  })
})

describe('a report applied by hand', () => {
  it('its left-off note is still Claude’s to bring up to date', () => {
    const out = perform('report', ctx(seedDoc()), { id: 2, rows: [{ kind: 'leftOff', text: 'at the hero' }] })
    expect(writeOne(out.doc!, 2, 'leftOff', 'at the foot', 1).how).toBe('done')
    expect(writeOne(perform('left-off', ctx(out.doc!), { id: 2, text: 'my own' }).doc!, 2, 'leftOff', 'x', 1).how).toBe('waits')
  })
})

describe('paste a tree, inbox drafts, copy as tree', () => {
  // `d`: the seed with one draft, `site/` holding HERO and NAV.
  const d = addDraft(seedDoc(), parseTree('site/\n  HERO\n  NAV')!)
  it('the brief’s', () => {
    expect(perform('paste-tree', ctx())).toEqual({ paste: true })
    const out = perform('paste-tree', ctx(), { text: 'LAUNCH\n  write copy\n  [x] book venue\nFOLLOW UP' })
    expect([out.doc!.nodes, draftsOf(out.doc!).length]).toEqual([seedDoc().nodes, 1])
    expect(out.say).toEqual({ text: 'pasted a tree → inbox/ · 4 lines', code: 0 })
    expect(out.ui).toEqual([{ type: 'face', face: 'tree' }, { type: 'draft', id: draftsOf(out.doc!)[0].id }])
    expect(perform('paste-tree', ctx(), { text: 'just a sentence' })).toEqual({ say: { text: "can't read that as a tree. nothing changed.", code: 1 } })
    expect(perform('paste-tree', ctx(), { text: Array.from({ length: 2000 }, (_, i) => `line ${i}`).join('\n') }).say!.text).toBe('pasted a tree → inbox/ · 500 lines · 1500 cut')
    const on = ctx(d.doc, { zone: 'tree', face: 'tree', draft: d.id }) // on a draft, x discards and m files
    expect([actionForKey(key('x'), on)?.id, actionForKey(key('m'), on)?.id]).toEqual(['discard-draft', 'file-draft'])
    expect(perform('discard-draft', on).say).toEqual({ text: 'draft dropped. undo', code: 0 })
    expect(perform('file-draft', on).ui).toEqual([{ type: 'filing', id: d.id }])
    expect(perform('file-draft', on, { text: d.id, parent: 9 }).say!.text).toBe('filed 2 rows → brand/ · undo')
    expect(perform('export-tree', ctx(), { id: 9 })).toMatchObject({ copy: treeText(seedDoc(), 9), say: { text: 'copied the tree · 3 lines', code: 0 } })
  })
  it('a paste only ever makes a draft: text that looks like commands changes no row (Review Focus 3)', () => {
    const out = perform('paste-tree', ctx(), { text: 'rm -r homepage\n:mv brand archive/\n> done *' })
    expect(out.doc!.nodes).toEqual(seedDoc().nodes)
    expect(draftsOf(out.doc!)[0].draft.lines.map((l) => l.text)).toEqual(['rm -r homepage', ':mv brand archive/', '> done *'])
    expect(perform('paste-tree', ctx(), { text: '' }).say!.code).toBe(1)
  })
  it('a pasted tree of one line is `1 line`; a tree of one row copies as `1 line`', () => {
    expect(perform('paste-tree', ctx(), { text: 'site/\n  HERO' }).say!.text).toBe('pasted a tree → inbox/ · 1 line')
    expect(perform('export-tree', ctx(), { id: 5 }).say).toEqual({ text: 'copied the tree · 1 line', code: 0 })
  })
  it('jump-inbox: the directory opens and the keys go to the first draft, or to none', () => {
    const two = addDraft(d.doc, parseTree('a\nb')!)
    expect(perform('jump-inbox', ctx(two.doc, { cursor: 8 })).ui).toEqual([{ type: 'face', face: 'tree' }, { type: 'draft', id: d.id }])
    expect(perform('jump-inbox', ctx()).ui).toEqual([{ type: 'face', face: 'tree' }, { type: 'draft', id: null }])
    expect(actionForKey(key('i'), ctx())?.id).toBe('jump-inbox')
  })
  it('file-draft: into a folder, or (parent null) a new folder named after the draft; each top row stamped as created; the picker closes, the cursor goes to the first', () => {
    const into = perform('file-draft', ctx(d.doc), { text: d.id, parent: 9 })
    const [hero, nav] = childrenOf(into.doc!, 9).slice(2)
    expect([hero.title, nav.title, hero.touched]).toEqual(['HERO', 'NAV', NOW])
    expect(into.doc!.events.slice(-2)).toEqual([
      { at: NOW, kind: 'created', text: 'created', node: hero.id },
      { at: NOW, kind: 'created', text: 'created', node: nav.id },
    ])
    expect(draftsOf(into.doc!)).toEqual([])
    expect(into.ui).toEqual([{ type: 'filing', id: null }, { type: 'cursor', id: hero.id }])
    const folder = perform('file-draft', ctx(d.doc, { draft: d.id }), { parent: null })
    const site = childrenOf(folder.doc!, null).at(-1)!
    expect([site.title, childrenOf(folder.doc!, site.id).map((n) => n.title)]).toEqual(['site', ['HERO', 'NAV']])
    expect(folder.say).toEqual({ text: 'filed 2 rows → site/ · undo', code: 0 })
    expect(folder.ui).toEqual([{ type: 'filing', id: null }, { type: 'cursor', id: site.id }])
  })
  it('file-draft and discard-draft on a draft that is gone change nothing', () => {
    expect(perform('file-draft', ctx(), { text: d.id, parent: 9 })).toEqual({})
    expect(perform('file-draft', ctx(d.doc), { text: d.id, parent: 999 })).toEqual({})
    expect(perform('discard-draft', ctx(), { text: d.id })).toEqual({})
    expect(perform('file-draft', ctx())).toEqual({})
  })
  it('discard-draft: the keys go to the next draft, else the one before, else none', () => {
    const two = addDraft(d.doc, parseTree('a\nb')!)
    const out = perform('discard-draft', ctx(two.doc, { draft: d.id }))
    expect(draftsOf(out.doc!).map((x) => x.id)).toEqual([two.id])
    expect(out.ui).toEqual([{ type: 'draft', id: two.id }])
    expect(perform('discard-draft', ctx(two.doc, { draft: two.id })).ui).toEqual([{ type: 'draft', id: d.id }])
    expect(perform('discard-draft', ctx(d.doc, { draft: d.id })).ui).toEqual([{ type: 'draft', id: null }])
  })
  it('the draft keys only while a draft has them; marks never take them from it', () => {
    expect(actionForKey(key('x'), ctx(d.doc, { zone: 'tree', cursor: 8 }))?.id).toBe('delete')
    expect(actionForKey(key('m'), ctx(d.doc, { zone: 'tree', cursor: 8 }))?.id).toBe('move')
    const marked = ctx(d.doc, { zone: 'tree', face: 'tree', draft: d.id, marks: [8, 10] })
    expect([actionForKey(key('x'), marked)?.id, actionForKey(key('m'), marked)?.id]).toEqual(['discard-draft', 'file-draft'])
    // The filing picker holds the keys, as the move picker does.
    expect(actionForKey(key('x'), ctx(d.doc, { zone: 'tree', draft: d.id, filing: d.id }))).toBeUndefined()
    expect(actionForKey(key('j'), ctx(d.doc, { zone: 'tree', filing: d.id }))).toBeUndefined()
  })
  it('Ctrl+V is paste a tree, anywhere but a text field; E copies as tree', () => {
    expect(actionForKey(key('v', { ctrlKey: true }), ctx())?.id).toBe('paste-tree')
    expect(actionForKey(key('v', { ctrlKey: true }), ctx(seedDoc(), { zone: 'prompt' }))).toBeUndefined()
    expect(actionForKey(key('v'), ctx())?.id).toBe('pivot')
    expect(actionForKey(key('E', { shiftKey: true }), ctx())?.id).toBe('export-tree')
  })
  it('export-tree: the row given, else the cursor, else the working folder, else the whole board', () => {
    expect(perform('export-tree', ctx(seedDoc(), { cursor: 2 })).copy).toBe(treeText(seedDoc(), 2))
    expect(perform('export-tree', ctx(seedDoc(), { cwd: 12 })).copy).toBe(treeText(seedDoc(), 12))
    expect(perform('export-tree', ctx()).copy).toBe(treeText(seedDoc(), null))
    expect(perform('export-tree', ctx(seedDoc(), { cursor: 2 }), { id: null }).copy).toBe(treeText(seedDoc(), null))
    expect(perform('export-tree', ctx({ nodes: [], notes: [], events: [] }))).toEqual({})
  })
  it('the menu: paste a tree on any row and the ground; copy as tree on a folder or task; the inbox keys are not menu rows', () => {
    const t = ctx(seedDoc(), { face: 'tree', zone: 'tree' })
    for (const id of [1, 8, 5, null]) expect(menuFor(t, id).map((a) => a.id), String(id)).toContain('paste-tree')
    expect(menuFor(t, 1).map((a) => a.id)).toContain('export-tree')
    expect(menuFor(t, 8).map((a) => a.id)).toContain('export-tree')
    expect(menuFor(t, 5).map((a) => a.id)).not.toContain('export-tree')
    expect(menuFor(t, null).map((a) => a.id)).not.toContain('export-tree')
    const on = ctx(d.doc, { face: 'tree', zone: 'tree', draft: d.id })
    for (const id of ['jump-inbox', 'file-draft', 'discard-draft']) expect(menuFor(on, 8).map((a) => a.id)).not.toContain(id)
    expect(['paste-tree', 'export-tree'].map((id) => ACTIONS.find((a) => a.id === id)!.label)).toEqual(['paste a tree', 'copy as tree'])
  })
})

describe('a note in inbox/', () => {
  const notes = [
    { id: 'n1', date: '09.09.26', text: 'call petra\nabout the kiln', node: 8 },
    ...Array.from({ length: 6 }, (_, i) => ({ id: `m${i}`, date: '', text: `old ${i}` })),
  ]
  const doc = sanitizeDoc({ ...seedDoc(), notes })
  const on = (draft: string, more: Partial<Ui> = {}) => ctx(doc, { face: 'tree', zone: 'tree', draft, marks: [8], ...more })
  it('its keys: Enter reads it, m files it, x removes it, + shows the rest', () => {
    expect(['Enter', 'm', 'x', '+'].map((k) => actionForKey(key(k), on('n1'))?.id)).toEqual(['open-note', 'file-line', 'remove-note', 'more-notes'])
    expect(actionForKey(key('+'), on('n1', { notes: true }))).toBeUndefined()
    for (const id of ['open-note', 'file-line', 'remove-note', 'more-notes']) expect(menuFor(on('n1'), 8).map((a) => a.id)).not.toContain(id)
  })
  it('open-note: the sheet, the keys on its line; a hidden one shows them all', () => {
    expect(perform('open-note', on('n1')).ui).toEqual([{ type: 'draft', id: 'n1' }, { type: 'sheet', sheet: { kind: 'note', note: 'n1' } }])
    expect(perform('open-note', on('n1'), { text: 'm5' }).ui![0]).toEqual({ type: 'notes' })
  })
  it('more-notes: the keys go to the first that was hidden', () => {
    expect(perform('more-notes', on('n1')).ui).toEqual([{ type: 'face', face: 'tree' }, { type: 'notes' }, { type: 'draft', id: 'm4' }])
  })
  it('file-line: the picker; then a task, or a subtask, that is Jake’s and says on the trail where it came from', () => {
    expect(perform('file-line', on('n1')).ui).toEqual([{ type: 'sheet', sheet: null }, { type: 'filing', id: 'n1' }])
    const task = perform('file-line', on('n1'), { parent: 9 })
    expect(task.say).toEqual({ text: 'filed 1 row → brand/ · undo', code: 0 })
    const made = task.doc!.nodes.find((n) => n.title === 'call petra')!
    expect(made).toMatchObject({ parent: 9, body: 'about the kiln', touched: NOW })
    expect(made.by).toBeUndefined()
    expect(lastEvent(task.doc!)).toMatchObject({ kind: 'created', node: made.id, text: 'created from a note of 09.09.26' })
    expect(task.ui).toContainEqual({ type: 'cursor', id: made.id })
    const sub = perform('file-line', on('m0'), { parent: 8 })
    expect(lastEvent(sub.doc!)).toMatchObject({ node: 8, text: 'added “old 0” from a note' })
    expect(sub.doc!.notes.map((n) => n.id)).not.toContain('m0')
  })
  it('remove-note: gone, the sheet closed, the keys on the next line; a note that is gone changes nothing', () => {
    const out = perform('remove-note', on('n1'))
    expect(out.say).toEqual({ text: 'rm note · gone. undo', code: 0 })
    expect(out.ui).toEqual([{ type: 'sheet', sheet: null }, { type: 'draft', id: 'm0' }])
    expect(out.doc!.notes).toHaveLength(6)
    for (const id of ['open-note', 'file-line', 'remove-note']) expect(perform(id, on('n1'), { text: 'gone', parent: 9 })).toEqual({})
  })
})

describe('the session clock', () => {
  const clocked = (clock: Session | null, ui: Partial<Ui> = {}): Ctx => ({ ...ctx(seedDoc(), ui), clock })
  it('none running: starts on the row’s card, and the board does not change', () => {
    expect(perform('clock', clocked(null, { cursor: 5 }))).toEqual({ clock: { id: 2, startedAt: NOW }, say: { text: 'clock on SITE REDESIGN', code: 0 } })
    expect(perform('clock', clocked(null), { id: 8 })).toEqual({ clock: { id: 8, startedAt: NOW }, say: { text: 'clock on NAV RESTRUCTURE', code: 0 } })
  })
  it('running on this card: stops and books it, one undo step', () => {
    const booked = perform('clock', clocked({ id: 2, startedAt: NOW - 3_720_000 }, { cursor: 2 }))
    expect([booked.clock, byId(booked.doc!, 2)!.spent, booked.say!.text]).toEqual([null, 3720, '+1h 02m → SITE REDESIGN · undo'])
    expect(lastEvent(booked.doc!)).toEqual({ at: NOW, kind: 'note', node: 2, text: 'session 1h 02m' })
    // From a line inside the card too.
    expect(perform('clock', clocked({ id: 2, startedAt: NOW - 60_000 }, { cursor: 6 })).clock).toBeNull()
  })
  it('running on another: books that one and starts this, in one doc', () => {
    const swapped = perform('clock', clocked({ id: 2, startedAt: NOW - 60_000 }, { cursor: 8 }))
    expect([swapped.clock, byId(swapped.doc!, 2)!.spent, swapped.say!.text]).toEqual([{ id: 8, startedAt: NOW }, 60, 'clock on NAV RESTRUCTURE'])
    // The other under half a second, or gone: nothing booked, no doc.
    expect(perform('clock', clocked({ id: 2, startedAt: NOW - 400 }, { cursor: 8 }))).toEqual({ clock: { id: 8, startedAt: NOW }, say: { text: 'clock on NAV RESTRUCTURE', code: 0 } })
    expect(perform('clock', clocked({ id: 999, startedAt: NOW - 60_000 }, { cursor: 8 })).doc).toBeUndefined()
  })
  it('stop stops whichever runs; with none, says so; under half a second books nothing', () => {
    expect(perform('clock', clocked({ id: 2, startedAt: NOW - 60_000 }), { text: 'stop' }).clock).toBeNull()
    expect(perform('clock', clocked(null), { text: 'stop' })).toEqual({ say: { text: 'no clock running.', code: 1 } })
    expect(perform('clock', clocked({ id: 2, startedAt: NOW - 400 }), { text: 'stop' })).toEqual({ clock: null, say: { text: 'clock off', code: 0 } })
    // Its task went (another writer): stopped, nothing booked.
    expect(perform('clock', clocked({ id: 999, startedAt: NOW - 60_000 }), { text: 'stop' })).toEqual({ clock: null, say: { text: 'clock off', code: 0 } })
  })
  it('a folder or no row: nothing', () => {
    expect(perform('clock', clocked(null, { cursor: 1 }))).toEqual({})
    expect(perform('clock', clocked(null))).toEqual({})
  })
  it('deleting the clock’s task books the session onto it first and stops the clock; undo brings the task back with its time (ruling M1)', () => {
    const hour = { id: 2, startedAt: NOW - 3_720_000 }
    const one = perform('delete', clocked(hour, { cursor: 2 }))
    expect([one.clock, one.say]).toEqual([null, { text: 'rm -r SITE REDESIGN (+5) · clock off · gone. undo', code: 0 }])
    // The time lands under the delete, as the board undo comes back to: the task with its hour on it.
    expect(byId(one.booked!, 2)).toMatchObject({ spent: 3720, touched: NOW })
    expect(lastEvent(one.booked!)).toEqual({ at: NOW, kind: 'note', node: 2, text: 'session 1h 02m' })
    expect(byId(one.doc!, 2)).toBeUndefined()
    expect(one.doc!.events.filter((e) => e.text === 'session 1h 02m')).toHaveLength(1)
    // Its folder, after the one confirm; a line inside the card, or the card's own subtask, leaves the clock alone.
    const folder = perform('rm-r-folder', clocked(hour, { confirm: { id: 1, count: 7 } }), { id: 1, text: 'y' })
    expect([folder.clock, byId(folder.booked!, 2)!.spent, folder.say!.text]).toEqual([null, 3720, 'rm -r homepage (+7) · clock off · gone. undo'])
    const line = perform('delete', clocked(hour), { id: 5 })
    expect([line.clock, line.booked, line.say!.text]).toEqual([undefined, undefined, 'rm Create wireframes · gone. undo'])
    // Marked rows: one change, the clock's among them.
    const marked = performBatch('delete', clocked(hour, { marks: [2, 8] }))
    expect([marked.clock, byId(marked.booked!, 2)!.spent, byId(marked.doc!, 8), marked.say!.text]).toEqual([null, 3720, undefined, 'rm 2 rows · clock off · gone. undo'])
    // Under half a second: nothing to book, but the clock still stops and says so.
    const short = perform('delete', clocked({ id: 8, startedAt: NOW - 400 }), { id: 8 })
    expect([short.clock, short.booked, short.say!.text]).toEqual([null, undefined, 'rm NAV RESTRUCTURE · clock off · gone. undo'])
  })
  it('s on a task or a line (field focus), never a folder; one clock, so never a batch', () => {
    expect(actionForKey(key('s'), clocked(null, { cursor: 8, zone: 'tree' }))?.id).toBe('clock')
    expect(actionForKey(key('s'), clocked(null, { cursor: 5, zone: 'board' }))?.id).toBe('clock')
    expect(actionForKey(key('s'), clocked(null, { cursor: 1, zone: 'tree' }))).toBeUndefined()
    expect(actionForKey(key('s'), clocked(null, { cursor: 8, zone: 'prompt' }))).toBeUndefined()
    expect(actionForKey(key('S', { shiftKey: true }), clocked(null, { cursor: 8, zone: 'tree' }))?.id).toBe('snapshots')
    expect(BATCH.has('clock')).toBe(false)
    expect(batches('clock', clocked(null, { marks: [8, 13] }), { id: 8 })).toBe(false)
    expect(LATER).not.toContain('clock')
  })
})

describe('timesheet and review', () => {
  it('open the sheet on the month asked for, or say why not', () => {
    expect(perform('timesheet', ctx()).ui).toEqual([{ type: 'sheet', sheet: { kind: 'time', month: '2026-12' } }])
    expect(perform('timesheet', ctx(), { text: 'nov' }).ui).toEqual([{ type: 'sheet', sheet: { kind: 'time', month: '2026-11' } }])
    expect(perform('timesheet', ctx(), { text: '2025-02' }).ui).toEqual([{ type: 'sheet', sheet: { kind: 'time', month: '2025-02' } }])
    expect(perform('timesheet', ctx(), { text: '13' })).toEqual({ say: { text: 'not a month. try nov, 2026-11', code: 1 } })
    expect(perform('review', ctx()).ui).toEqual([{ type: 'sheet', sheet: { kind: 'review' } }])
  })
  it('T and W, from any focus, never on a row; out of the menu; no longer LATER', () => {
    expect(actionForKey(key('T', { shiftKey: true }), ctx(seedDoc(), { cursor: 8, zone: 'tree' }))?.id).toBe('timesheet')
    expect(actionForKey(key('W', { shiftKey: true }), ctx(seedDoc(), { zone: 'board' }))?.id).toBe('review')
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('timesheet')
    expect(menuFor(ctx(), 8).map((a) => a.id)).not.toContain('review')
    expect(LATER).not.toContain('timesheet')
    expect(LATER).not.toContain('review')
  })
})

describe('the report paste', () => {
  const TEXT = '## Report\n- [x] Create wireframes\n- [ ] QA pass\n:rm -r homepage\nLeft off: nav labels half done'
  it('a command in the text is only a note (Review Focus 3)', () => {
    expect(parseReport(TEXT).notes).toEqual([':rm -r homepage'])
  })
  it('without rows, opens the report sheet on the row’s card', () => {
    expect(perform('report', ctx(seedDoc(), { cursor: 5 })).ui).toEqual([{ type: 'sheet', sheet: { kind: 'report', id: 2 } }])
  })
  it('with rows, applies the plan as one doc through the registry, and opens the task card again', () => {
    const out = perform('report', ctx(), { id: 2, rows: matchReport(seedDoc(), 2, parseReport(TEXT)).rows })
    expect([byId(out.doc!, 5)!.status, byId(out.doc!, 2)!.leftOff, byId(out.doc!, 1) !== undefined]).toEqual(['done', 'nav labels half done', true])
    expect(childrenOf(out.doc!, 2).map((n) => n.title)).toContain('QA pass')
    expect(out.say).toEqual({ text: 'report: 1 ticked, 1 added, left off noted', code: 0 })
    expect(lastEvent(out.doc!)).toMatchObject({ kind: 'report', node: 2 })
    expect(out.ui).toEqual([{ type: 'open', id: 2 }])
  })
  it('is Jake’s: the task is touched and its Claude mark cleared', () => {
    const rows = matchReport(claudeDoc(), 2, parseReport(TEXT)).rows
    const out = perform('report', ctx(claudeDoc()), { id: 2, rows })
    expect([byId(out.doc!, 2)!.by, byId(out.doc!, 2)!.touched]).toEqual([undefined, NOW])
  })
  it('nothing to apply is refused', () => {
    expect(perform('report', ctx(), { id: 2, rows: [] })).toEqual({ say: { text: 'report: nothing to apply', code: 1 } })
  })
  it('a folder has no report; the key is R with field focus', () => {
    expect(perform('report', ctx(seedDoc(), { cursor: 1 }))).toEqual({})
    const def = ACTIONS.find((a) => a.id === 'report')!
    expect([def.keys, def.focus]).toEqual([['R'], 'field'])
  })
  it('two identical report lines make one plan row, so the sheet’s row keys are unique', () => {
    const rows = matchReport(seedDoc(), 2, parseReport('- [ ] QA pass\n- [ ] QA pass\n- [ ] qa pass.\n- [x] Create wireframes\n- [x] create wireframes')).rows
    const keys = rows.map((r) => (r.kind === 'leftOff' ? 'leftOff' : `${r.kind}:${r.title}`))
    expect(keys).toEqual(['tick:Create wireframes', 'add:QA pass'])
    expect(new Set(keys).size).toBe(keys.length)
  })
})

describe('reports waiting in inbox/', () => {
  const report = (taskId: number | undefined, text: string, at = NOW - 7_200_000): Report => {
    const r = { at, text, ...(taskId !== undefined && { taskId }) }
    return { key: reportKey(r), ...r }
  }
  const a = report(2, '- [x] Create wireframes\n- [ ] QA pass')
  const lost = report(999, 'the words', NOW - 1000)
  const on = (reports: readonly Report[], ui: Partial<Ui> = {}, doc = seedDoc()): Ctx => ({ ...ctx(doc, { zone: 'tree', face: 'tree', ...ui }), reports: () => reports })
  const rowsOf = (doc: Doc, r: Report) => matchReport(doc, 2, parseReport(r.text)).rows

  it('i goes to the first; on it Enter opens and x dismisses, and neither touches a row', () => {
    expect(perform('jump-inbox', on([a, lost])).ui).toEqual([{ type: 'face', face: 'tree' }, { type: 'draft', id: a.key }])
    const c = on([a, lost], { draft: a.key, marks: [8] })
    expect([actionForKey(key('Enter'), c)?.id, actionForKey(key('x'), c)?.id, actionForKey(key('m'), c)?.id]).toEqual(['open-report', 'dismiss-report', undefined])
    // One that is gone has no keys of its own.
    expect(actionForKey(key('Enter'), on([], { draft: a.key }))).toBeUndefined()
  })

  it('open-report: the sheet on its task; with no task, on the words alone', () => {
    expect(perform('open-report', on([a], { draft: a.key })).ui).toEqual([{ type: 'draft', id: a.key }, { type: 'sheet', sheet: { kind: 'report', id: 2, report: a.key } }])
    expect(perform('open-report', on([a, lost]), { text: lost.key }).ui).toEqual([{ type: 'draft', id: lost.key }, { type: 'sheet', sheet: { kind: 'report', id: null, report: lost.key } }])
  })

  it('dismiss-report: off the inbox, the board as it was, the keys on the next line', () => {
    const out = perform('dismiss-report', on([a, lost], { draft: a.key }))
    expect(out).toEqual({ answered: a, say: { text: 'report dismissed. put it back', code: 0 }, ui: [{ type: 'sheet', sheet: null }, { type: 'draft', id: lost.key }] })
    expect(perform('dismiss-report', on([a, lost], { draft: null }), { text: a.key }).ui).toEqual([{ type: 'sheet', sheet: null }])
  })

  it('applied, it is answered with one change of the board; again, it is refused and changes nothing', () => {
    const doc = seedDoc()
    const out = perform('report', on([a], {}, doc), { id: 2, rows: rowsOf(doc, a), report: a.key })
    expect(out.answered).toEqual(a)
    expect(out.say!.text).toBe('report: 1 ticked, 1 added')
    expect(childrenOf(out.doc!, 2).filter((n) => n.title === 'QA pass')).toHaveLength(1)
    // Another tab, or a second press: no longer waiting.
    const again = perform('report', on([], {}, out.doc!), { id: 2, rows: rowsOf(doc, a), report: a.key })
    expect(again).toEqual({ say: { text: 'that report is no longer waiting.', code: 1 }, ui: [{ type: 'sheet', sheet: null }] })
    // Still listed (the save was refused, the helper came back): its plan is empty by then.
    expect(rowsOf(out.doc!, a)).toEqual([])
    expect(perform('report', on([a], {}, out.doc!), { id: 2, rows: [], report: a.key }).answered).toBeUndefined()
  })

  it('a pasted report answers nothing waiting', () => {
    const doc = seedDoc()
    expect(perform('report', on([a], {}, doc), { id: 2, rows: rowsOf(doc, a) }).answered).toBeUndefined()
  })
})
