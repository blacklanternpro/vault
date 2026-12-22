import { describe, expect, it } from 'vitest'
import { byId, updateNode } from '../model/doc'
import { addDraft, isDraft, parseTree } from '../model/draft'
import { readLine } from '../model/prompt'
import { seedDoc } from '../model/seed'
import { runShell } from '../model/shell'
import type { Doc } from '../model/types'
import { push } from '../model/verbs'
import { actionForKey, perform, type Ctx } from './actions'
import { inboxLines, lineName } from './inbox'
import { performCall, previewCall } from './commands'
import { INITIAL_UI, type Ui } from './state'

/* Seed ids: homepage 1, SITE REDESIGN 2, NAV RESTRUCTURE 8, brand 9. */

const NOW = new Date(2026, 11, 22, 21).getTime()
const ctx = (doc: Doc, ui: Partial<Ui> = {}): Ctx => ({ doc, ui: { ...INITIAL_UI, face: 'tree', zone: 'tree', ...ui }, today: '2026-12-22', now: NOW })
const key = (k: string) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })

/** Jake's date and next step on SITE REDESIGN, both asked about; a tree for brand/ nobody asked for; a pasted draft. */
function doc(): Doc {
  let d = updateNode(seedDoc(), 2, { due: '2026-12-24', next: 'call petra' })
  d = push(d, { folder: 'homepage', agreed: true, tasks: [{ title: 'Site redesign', due: '2027-01-30', next: 'email petra' }] }, NOW).doc
  d = push(d, { folder: 'brand', agreed: false, tasks: [{ title: 'Favicon', subtasks: ['draw it'] }] }, NOW).doc
  return addDraft(d, parseTree('site/\n  HERO\n  NAV')!).doc
}
const waitingOf = (d: Doc) => inboxLines(d, []).filter((l) => l.kind !== 'draft')
const [DUE, NEXT, BRAND] = ['ask-2-due', 'ask-2-next', 'push-brand']

describe('what waits in inbox/', () => {
  it('lists asks, then proposals, by name; i goes to the first', () => {
    expect(waitingOf(doc()).map((x) => [x.id, lineName(x)])).toEqual([[DUE, 'SITE REDESIGN due'], [NEXT, 'SITE REDESIGN next'], [BRAND, 'brand/']])
    expect(perform('jump-inbox', ctx(doc())).ui).toEqual([{ type: 'face', face: 'tree' }, { type: 'draft', id: DUE }])
  })

  it('y takes and n drops while the keys are on one; on a draft or a row they are the old keys', () => {
    const d = doc()
    const at = (draft: string | null, cursor: number | null = null) => ctx(d, { draft, cursor })
    expect(['y', 'n', 'x', 'm'].map((k) => actionForKey(key(k), at(DUE))?.id)).toEqual(['take', 'drop', undefined, undefined])
    const pasted = d.notes.at(-1)!.id
    expect(['y', 'n', 'x', 'm'].map((k) => actionForKey(key(k), at(pasted))?.id)).toEqual([undefined, undefined, 'discard-draft', 'file-draft'])
    expect(['y', 'n'].map((k) => actionForKey(key(k), at(null, 2))?.id)).toEqual(['yank', 'note'])
  })

  it('an answer is one new board, says what it did, and the keys go to the next', () => {
    const yes = perform('take', ctx(doc(), { draft: DUE }))
    expect(byId(yes.doc!, 2)!.due).toBe('2027-01-30')
    expect(yes.say).toEqual({ text: 'took it: SITE REDESIGN · due 30 jan 2027 · undo', code: 0 })
    expect(yes.ui).toEqual([{ type: 'draft', id: NEXT }])
    const no = perform('drop', ctx(doc(), { draft: BRAND }))
    expect(no.doc!.nodes).toEqual(doc().nodes)
    expect(no.say!.text).toBe('dropped. undo')
    expect(no.ui).toEqual([{ type: 'draft', id: no.doc!.notes.find(isDraft)!.id }])
    expect(perform('take', ctx(doc()), { text: BRAND }).say!.text).toBe('took it: brand/ · 2 rows · undo')
  })

  it('by command: a name, all, or the only one', () => {
    const run = (line: string, d = doc()) => performCall(runShell(line, { doc: d, cwd: null, home: true }).call!, ctx(d))
    expect(byId(run('take site redesign next').doc!, 2)!.next).toBe('email petra')
    expect(run('take site').say).toEqual({ text: 'which one? SITE REDESIGN due, SITE REDESIGN next', code: 1 })
    expect(waitingOf(run('drop brand').doc!).map((x) => x.id)).toEqual([DUE, NEXT])
    const all = run('take all')
    expect([waitingOf(all.doc!), all.say!.text]).toEqual([[], 'took 3. undo'])
    expect(run('take', run('drop site redesign next', run('drop brand').doc).doc).say!.text).toContain('took it: SITE REDESIGN · due')
    expect(run('take', seedDoc()).say).toEqual({ text: 'nothing waiting.', code: 1 })
  })

  it('a search that starts with take or drop stays a search', () => {
    const d = updateNode(seedDoc(), 8, { title: 'Drop shadows' })
    const c = ctx(d)
    const reading = readLine('drop shadows', { doc: d, cwd: null, now: new Date(NOW), home: true, preview: (call: Parameters<typeof previewCall>[0]) => previewCall(call, c) } as never)
    expect(reading.kind).toBe('filter')
  })
})
