import { describe, expect, it } from 'vitest'
import { doneToday } from '../model/board'
import { clipOf } from '../model/clip'
import { NOT_A_DATE } from '../model/dates'
import { byId, childrenOf, sanitizeDoc, updateNode } from '../model/doc'
import { addDraft, parseTree } from '../model/draft'
import { readLine } from '../model/prompt'
import { runShell } from '../model/shell'
import { seedDoc } from '../model/seed'
import { treeText } from '../model/tree'
import type { Doc } from '../model/types'
import { perform, type Ctx, type Outcome } from './actions'
import { NO_CHANGE, performCall, previewCall } from './commands'
import { INITIAL_UI } from './state'

/*
 * The prompt line's one write path: a command lands exactly as the same
 * action by key or mouse. Seed ids: homepage 1, SITE REDESIGN 2 (active;
 * subtasks 3–7, 3 and 4 done), NAV RESTRUCTURE 8 (pending), brand 9,
 * UPDATE BRANDING 10, DESIGN EXPLORATION 11 (rnd), research 12,
 * MARKET RESEARCH 13 (rnd), TECH SPIKE 14 (rnd), vault-worldwide 15,
 * AESTHETIC PASS 19 (active), archive 20, OLD LANDING PAGE 21 (dusted).
 */

const NOW = new Date(2026, 11, 10, 21, 0) // Thu 10 Dec 2026, 21:00 local
const TODAY = '2026-12-10'
const ctx = (doc: Doc = seedDoc(), cwd: number | null = null): Ctx => ({ doc, ui: { ...INITIAL_UI, cwd }, today: TODAY, now: NOW.getTime() })

/** A prompt line as the session runs it: the shell parses, the registry acts. */
function cmd(line: string, doc: Doc = seedDoc(), cwd: number | null = null): Outcome & { code: number } {
  const r = runShell(line, { doc, cwd, now: NOW, home: true })
  if (!r.call) return { doc: r.doc, say: { text: r.text, code: r.code }, code: r.code }
  const out = performCall(r.call, ctx(doc, cwd))
  return { ...out, code: out.say!.code }
}

/** Ids, times and event stamps aside: is the board the same? */
const board = (doc: Doc | undefined) => doc && { nodes: doc.nodes, events: doc.events.map((e) => ({ kind: e.kind, text: e.text, node: e.node })) }

const harbourDoc = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      { id: 2, title: 'NAV RESTRUCTURE', status: 'pending', parent: 1 },
      { id: 3, title: 'NAV LABELS', status: 'pending', parent: 1 },
      { id: 4, title: 'HERO', status: 'active', parent: 1, by: 'claude' },
    ],
    notes: [],
  })

describe('a command and a key write the same board and say the same words', () => {
  const same = (line: string, action: string, id: number, doc: Doc = seedDoc(), text?: string) => {
    const byCommand = cmd(line, doc)
    const byKey = perform(action, ctx(doc), { id, ...(text !== undefined && { text }) })
    expect(byCommand.say, line).toEqual(byKey.say)
    expect(board(byCommand.doc), line).toEqual(board(byKey.doc))
  }

  it('done X: touched, the trail line, and done today', () => {
    same('done homepage/nav', 'set-done', 8)
    const out = cmd('done homepage/nav')
    expect(byId(out.doc!, 8)?.touched).toBe(NOW.getTime())
    expect(out.doc!.events.at(-1)).toMatchObject({ kind: 'moved', text: '→ DONE', node: 8 })
    expect(doneToday(out.doc!, new Date(2026, 11, 10).getTime())).toBe(doneToday(seedDoc(), new Date(2026, 11, 10).getTime()) + 1)
  })

  it('start X as a fourth active: the nudge', () => {
    let doc = seedDoc()
    doc = cmd('start research/market', doc).doc! // the third
    same('start homepage/nav', 'set-active', 8, doc)
    expect(cmd('start homepage/nav', doc).say).toEqual({ text: 'no. finish something.', code: 0 })
  })

  it('tonight X as a fourth: refused, nothing written', () => {
    let doc = seedDoc()
    for (const p of ['nav', 'site', 'tech']) doc = cmd(`tonight ${p}`, doc).doc!
    same('tonight market', 'tonight', 13, doc)
    expect(cmd('tonight market', doc)).toMatchObject({ say: { text: 'tonight holds three. drop one first.', code: 1 }, code: 1 })
    expect(cmd('tonight market', doc).doc).toBeUndefined()
  })

  it('due X fri', () => {
    same('due nav fri', 'set-due', 8, seedDoc(), 'fri')
    expect(byId(cmd('due nav FRI').doc!, 8)?.due).toBe('2026-12-11')
    expect(cmd('due nav FRI').say!.text).toBe('NAV RESTRUCTURE !fri')
  })

  it('the rest of the verbs, one each', () => {
    same('urgent nav', 'set-urgent', 8)
    same('rename nav "NAV"', 'rename', 8, seedDoc(), 'NAV')
    same('defer nav fri', 'set-start', 8, seedDoc(), 'fri')
    same('next nav "call petra"', 'set-next', 8, seedDoc(), 'call petra')
    same('leftoff nav "the footer"', 'left-off', 8, seedDoc(), 'the footer')
    same('note nav "petra rang"', 'note', 8, seedDoc(), 'petra rang')
    same('body nav "a body"', 'set-body', 8, seedDoc(), 'a body')
    same('prompt nav "a prompt"', 'set-prompt', 8, seedDoc(), 'a prompt')
    same('link nav https://github.com/x/y repo', 'link', 8, seedDoc(), 'https://github.com/x/y repo')
    same('st nav rnd', 'set-rnd', 8)
    same('mv nav dusted', 'set-dusted', 8)
    same('st nav next', 'set-rnd', 8)
    same('done homepage/site/create', 'tick', 5)
  })

  it('the claude mark clears however it is changed', () => {
    for (const line of ['st hero rnd', 'urgent hero', 'next hero "x"', 'due hero fri']) expect(byId(cmd(line, harbourDoc(), 1).doc!, 4)?.by, line).toBeUndefined()
  })
})

describe('what each command does and says', () => {
  it('make, rename, move, delete', () => {
    const made = cmd('mkdir side quests')
    expect(made.say!.text).toBe('mkdir side quests/')
    expect(made.doc!.nodes.find((n) => n.title === 'side quests')).toMatchObject({ parent: null, status: 'none' })
    const t = cmd('touch homepage/NETWORK MAP !fri ^urgent > call petra')
    expect(t.say!.text).toBe('touch homepage/NETWORK MAP')
    expect(t.doc!.nodes.find((n) => n.title === 'NETWORK MAP')).toMatchObject({ parent: 1, due: '2026-12-11', urgent: true, next: 'call petra' })
    expect(cmd('touch homepage/site/check copy').say!.text).toBe('touch homepage/SITE REDESIGN/check copy')
    expect(cmd('touch homepage/X !zzz')).toMatchObject({ say: { text: NOT_A_DATE, code: 1 } })
    expect(cmd('rename homepage/nav "NAV"').say!.text).toBe('rename NAV RESTRUCTURE → NAV')
    const mv = cmd('mv homepage/nav brand/')
    expect(mv.say!.text).toBe('mv NAV RESTRUCTURE → brand/')
    expect(childrenOf(mv.doc!, 9).map((n) => n.id)).toEqual([10, 11, 8])
    const out = cmd('mv homepage/site/create .')
    expect(out.say!.text).toBe('mv Create wireframes → homepage/')
    expect(byId(out.doc!, 5)?.parent).toBe(1)
    expect(byId(cmd('mv homepage/nav /').doc!, 8)?.parent).toBeNull()
    expect(cmd('mv homepage/site homepage/site/create').say).toEqual({ text: "can't move SITE REDESIGN into itself", code: 1 })
    expect(cmd('mv homepage/site homepage').say).toEqual({ text: 'SITE REDESIGN is already in homepage/', code: 1 })
    const above = cmd('mv NAV LABELS --above NAV RESTRUCTURE', harbourDoc())
    expect(above.say!.text).toBe('mv NAV LABELS ↑ above NAV RESTRUCTURE')
    expect(childrenOf(above.doc!, 1).map((n) => n.id)).toEqual([3, 2, 4])
    expect(cmd('rm homepage/nav').say!.text).toBe('rm NAV RESTRUCTURE · gone. undo')
    expect(cmd('rm -r homepage/site').say!.text).toBe('rm -r SITE REDESIGN (+5) · gone. undo')
    expect(byId(cmd('rm -r homepage/site').doc!, 2)).toBeUndefined()
  })

  it('lanes, ticks and urgent', () => {
    expect(cmd('done homepage/nav').say!.text).toBe('done. NAV RESTRUCTURE ↓')
    const done = cmd('done homepage/nav').doc!
    expect(cmd('undone homepage/nav', done).say!.text).toBe('undone NAV RESTRUCTURE → PENDING')
    expect(cmd('done homepage/site/create').say!.text).toBe('[x] Create wireframes')
    expect(cmd('undone homepage/site/review').say!.text).toBe('[ ] Review current homepage analytics')
    expect(cmd('st homepage/nav dusted').say!.text).toBe('NAV RESTRUCTURE → .dusted/')
    expect(cmd('mv nav a').say!.text).toBe('NAV RESTRUCTURE → ACTIVE')
    const u = cmd('urgent homepage/nav')
    expect(u.say!.text).toBe('^ NAV RESTRUCTURE')
    expect(cmd('urgent homepage/nav', u.doc!).say!.text).toBe('no ^ NAV RESTRUCTURE')
  })

  it('done and undone never toggle: what is already so changes nothing and says so', () => {
    const done = cmd('done homepage/nav').doc!
    for (const [line, doc] of [
      ['done homepage/nav', done],
      ['st homepage/nav done', done],
      ['undone homepage/nav', seedDoc()],
      ['done homepage/site/review', seedDoc()],
      ['undone homepage/site/create', seedDoc()],
      ['start homepage/site', seedDoc()],
      ['rename homepage/nav "NAV RESTRUCTURE"', seedDoc()],
    ] as const) {
      const out = cmd(line, doc)
      expect(out.say, line).toEqual({ text: NO_CHANGE, code: 0 })
      expect(out.doc, line).toBeUndefined()
    }
  })

  it('dates and fields', () => {
    const d = cmd('defer nav fri')
    expect(d.say!.text).toBe('NAV RESTRUCTURE waits till fri')
    expect(byId(d.doc!, 8)?.start).toBe('2026-12-11')
    expect(cmd('defer nav -', d.doc!).say!.text).toBe('no wait')
    expect(byId(cmd('defer nav -', d.doc!).doc!, 8)?.start).toBeUndefined()
    expect(cmd('defer nav soonish').say).toEqual({ text: NOT_A_DATE, code: 1 })
    expect(cmd('due nav 5/12').say).toEqual({ text: NOT_A_DATE, code: 1 })
    expect(cmd('due nav -', cmd('due nav fri').doc!).say!.text).toBe('no due')
    const n = cmd('next nav "call petra"')
    expect(byId(n.doc!, 8)?.next).toBe('call petra')
    expect(byId(cmd('next nav ""', n.doc!).doc!, 8)?.next).toBeUndefined()
    const text = 'line one\nsays "hi" there'
    expect(byId(cmd('body nav "x"', seedDoc()).doc!, 8)?.body).toBe('x')
    expect(byId(perform('set-body', ctx(), { id: 8, text }).doc!, 8)?.body).toBe(text)
    expect(byId(cmd('prompt nav "do the thing"').doc!, 8)?.prompt).toBe('do the thing')
    expect(byId(cmd(`prompt nav "${'x'.repeat(21_000)}"`).doc!, 8)?.prompt).toHaveLength(20_000)
    expect(byId(cmd('prompt nav ""', updateNode(seedDoc(), 8, { prompt: 'x' })).doc!, 8)?.prompt).toBeUndefined()
  })

  it('links', () => {
    let doc = cmd('link nav https://github.com/x/y repo').doc!
    expect(byId(doc, 8)?.links).toEqual([{ label: 'repo', url: 'https://github.com/x/y' }])
    expect(cmd('link nav javascript:alert(1)').say).toEqual({ text: 'not a link. http or https only.', code: 1 })
    doc = cmd('link nav https://example.com/report report', doc).doc!
    expect(cmd('unlink nav repo', doc).say!.text).toBe('NAV RESTRUCTURE unlinked repo')
    expect(cmd('unlink nav rep', doc).say).toEqual({ text: 'rep: which one? repo, report', code: 1 })
    expect(cmd('unlink nav figma', doc).say).toEqual({ text: 'figma: no such link', code: 1 })
  })

  it('tonight toggles and holds three', () => {
    let doc = seedDoc()
    for (const p of ['nav', 'site', 'tech']) doc = cmd(`tonight ${p}`, doc).doc!
    const off = cmd('tonight nav', doc)
    expect(byId(off.doc!, 8)?.tonight).toBeUndefined()
    expect(off.say!.text).toBe('off tonight 2/3')
  })
})

describe('the hint says what Enter will', () => {
  const hint = (line: string, doc: Doc = seedDoc()) => {
    const c = ctx(doc)
    return readLine(line, { doc, cwd: null, now: NOW, home: true, preview: (call) => previewCall(call, c) })
  }
  it('in the registry’s words, refusals included', () => {
    expect(hint('mv nav a')).toEqual({ kind: 'command', ok: true, hint: '⏎ NAV RESTRUCTURE → ACTIVE' })
    expect(hint('done nav')).toEqual({ kind: 'command', ok: true, hint: '⏎ done. NAV RESTRUCTURE ↓' })
    expect(hint('due nav zzz')).toEqual({ kind: 'command', ok: false, hint: NOT_A_DATE })
    let doc = seedDoc()
    for (const p of ['nav', 'site', 'tech']) doc = cmd(`tonight ${p}`, doc).doc!
    expect(hint('tonight market', doc)).toEqual({ kind: 'command', ok: false, hint: 'tonight holds three. drop one first.' })
  })
})

describe('a line that names no row runs its registry action', () => {
  const hint = (line: string, doc: Doc = seedDoc()) => {
    const c = ctx(doc)
    return readLine(line, { doc, cwd: null, now: NOW, home: true, preview: (call) => previewCall(call, c) })
  }
  it('a call that only asks for something is not "nothing changed."', () => {
    expect(performCall({ verb: 'do', action: 'import-file' }, ctx())).toEqual({ pick: 'import' })
    expect(performCall({ verb: 'do', action: 'settings' }, ctx())).toEqual({ ui: [{ type: 'sheet', sheet: { kind: 'settings' } }] })
    const out = performCall({ verb: 'do', action: 'export-file' }, ctx())
    expect(out.file!.name).toBe('vault-2026-12-10-2100.json')
    expect(out.say).toMatchObject({ code: 0 })
  })
  it('the shell line and the call agree', () => {
    for (const [line, action] of [['export', 'export-file'], ['import', 'import-file'], ['settings', 'settings']]) {
      expect(runShell(line, { doc: seedDoc(), cwd: null, now: NOW, home: true }).call, line).toEqual({ verb: 'do', action })
    }
  })
  it('the hint: the registry’s words, or the line when it has none', () => {
    expect(previewCall({ verb: 'do', action: 'import-file' }, ctx())).toEqual({ ok: true, text: '' })
    expect(hint('import')).toEqual({ kind: 'command', ok: true, hint: '⏎ import' })
    expect(hint('settings')).toEqual({ kind: 'command', ok: true, hint: '⏎ settings' })
    expect(hint('export')).toMatchObject({ kind: 'command', ok: true })
    const said = hint('export')
    expect(said.kind === 'command' && said.hint).toMatch(/^⏎ wrote vault-2026-12-10-2100\.json · \d+ KB$/)
  })
  it('a search that starts with one of them stays a search: words after the verb are refused, so the line filters', () => {
    const doc = updateNode(seedDoc(), 8, { title: 'import contacts' })
    expect(hint('import contacts', doc)).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    expect(hint(':import contacts', doc)).toEqual({ kind: 'command', ok: false, hint: 'import takes no words' })
    expect(hint(':import', doc)).toEqual({ kind: 'command', ok: true, hint: '⏎ import' })
  })
  it('wire on and restore mine ask for something (the switch, the offer): not "nothing changed."', () => {
    const wired: Ctx = { ...ctx(), wire: { on: false, status: 'off', url: 'http://localhost:7331', token: false } }
    expect(performCall({ verb: 'do', action: 'wire', text: 'on' }, wired)).toEqual({ wire: 'on', say: { text: 'bridge connecting · localhost:7331', code: 0 } })
    const offer = { text: "took vault-agent's copy (rev 41)", code: 0 as const, act: { label: 'restore mine', run: () => {} } }
    expect(performCall({ verb: 'do', action: 'restore-mine' }, { ...ctx(), ui: { ...INITIAL_UI, offer } })).toEqual({ offer: 'take' })
    expect(performCall({ verb: 'do', action: 'restore-mine' }, ctx())).toEqual({ say: { text: 'nothing to restore.', code: 1 } })
  })
  it('a search for wireframes stays a search; wire sideways is refused into the filter', () => {
    const doc = updateNode(seedDoc(), 8, { title: 'wire sideways' })
    expect(hint('wire sideways', doc)).toEqual({ kind: 'filter', hits: 1, hint: '1 match · esc clears' })
    expect(hint(':wire sideways', doc)).toEqual({ kind: 'command', ok: false, hint: 'wire on — or wire off, wire status' })
    expect(hint('restore mine')).toEqual({ kind: 'command', ok: false, hint: 'nothing to restore.' })
  })
})

describe('a command that names a marked row acts on every marked row', () => {
  const marked = (marks: number[], doc: Doc = seedDoc()): Ctx => ({ ...ctx(doc), ui: { ...INITIAL_UI, marks } })
  const call = (line: string, c: Ctx) => {
    const r = runShell(line, { doc: c.doc, cwd: null, now: NOW, home: true })
    return performCall(r.call!, c)
  }
  it('done PATH on a marked row: every marked row, one doc, `done · N rows`', () => {
    const out = call('done nav', marked([8, 10]))
    expect([8, 10].map((id) => byId(out.doc!, id)?.status)).toEqual(['done', 'done'])
    expect(out.say).toEqual({ text: 'done · 2 rows', code: 0 })
    expect(out.ui).toContainEqual({ type: 'marks', ids: [] })
    expect(previewCall(runShell('done nav', { doc: seedDoc(), cwd: null, home: true }).call!, marked([8, 10]))).toEqual({ ok: true, text: 'done · 2 rows' })
  })
  it('the named row already done still takes the rest; a row that is not marked acts alone', () => {
    const done = updateNode(seedDoc(), 8, {})
    const d = perform('set-done', ctx(done), { id: 8 }).doc!
    expect(byId(call('done nav', marked([8, 10], d)).doc!, 10)?.status).toBe('done')
    const alone = call('done homepage/site', marked([8, 10]))
    expect([2, 8, 10].map((id) => byId(alone.doc!, id)?.status)).toEqual(['done', 'pending', 'pending'])
  })
  it('undone never batches; rm on a marked row asks as a delete does', () => {
    const d = perform('set-done', ctx(), { id: 8 }).doc!
    const out = call('undone nav', marked([8, 16], d))
    expect([8, 16].map((id) => byId(out.doc!, id)?.status)).toEqual(['pending', 'done'])
    // The rows that go with the marked top rows: homepage's 7 (NAV RESTRUCTURE is one of them), as `x` on homepage asks.
    expect(call('rm nav', marked([8, 1]))).toEqual({ ui: [{ type: 'confirm', confirm: { id: 1, count: 7 } }] })
    const both = call('rm nav', marked([8, 10]))
    expect(both.say).toEqual({ text: 'rm 2 rows · gone. undo', code: 0 })
  })
  it('mark PATH marks or unmarks and brings the cursor to the row; it changes nothing else, and never says `nothing changed.`', () => {
    const on = call('mark nav', marked([]))
    expect(on.ui![0]).toEqual({ type: 'marks', ids: [8] })
    expect(on.doc).toBeUndefined()
    expect(on.say).toBeUndefined()
    expect(call('mark nav', marked([10, 8])).ui![0]).toEqual({ type: 'marks', ids: [10] })
  })
  it('yank PATH on a marked row yanks every marked row', () => {
    expect(call('yank nav', marked([8, 13])).say).toEqual({ text: 'yanked 2 rows', code: 0 })
    expect(call('yank nav', marked([10, 13])).say).toEqual({ text: 'yanked 1 row', code: 0 })
  })
})

describe('yank and put on the prompt line', () => {
  const held = (ids: number[], doc: Doc = seedDoc()): Ctx => ({ ...ctx(doc), ui: { ...INITIAL_UI, clip: clipOf(doc, ids) } })
  const call = (line: string, c: Ctx) => performCall(runShell(line, { doc: c.doc, cwd: null, now: NOW, home: true }).call!, c)
  it('yank PATH yanks as y does; put DEST/ lands the copies inside DEST, last, as P does', () => {
    expect(call('yank homepage/site', ctx())).toEqual(perform('yank', ctx(), { id: 2 }))
    const out = call('put brand/', held([8]))
    expect(childrenOf(out.doc!, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'NAV RESTRUCTURE'])
    expect(out.say).toEqual({ text: 'put 1 row → brand/', code: 0 })
  })
  it('with nothing yanked, put is refused, and the hint says so before Enter', () => {
    expect(call('put brand/', ctx())).toEqual({ say: { text: 'nothing yanked.', code: 1 } })
    const read = (c: Ctx) => readLine('put brand/', { doc: c.doc, cwd: null, home: true, preview: (k) => previewCall(k, c) })
    expect(read(ctx())).toEqual({ kind: 'command', ok: false, hint: 'nothing yanked.' })
    expect(read(held([8]))).toEqual({ kind: 'command', ok: true, hint: '⏎ put 1 row → brand/' })
  })
})

describe('paste, drafts and export --tree on the prompt line', () => {
  const d = addDraft(seedDoc(), parseTree('site/\n  HERO\n  NAV')!)
  const call = (line: string, c: Ctx) => performCall(runShell(line, { doc: c.doc, cwd: c.ui.cwd, now: NOW, home: true }).call!, c)
  it('paste asks for the clipboard: not "nothing changed.", and the hint is the line', () => {
    expect(call('paste', ctx())).toEqual({ paste: true })
    expect(readLine('paste', { doc: seedDoc(), cwd: null, now: NOW, home: true, preview: (k) => previewCall(k, ctx()) })).toEqual({ kind: 'command', ok: true, hint: '⏎ paste' })
  })
  it('mv inbox/NAME DEST/ files the draft as m does; rm inbox/NAME drops it as x does', () => {
    const filed = call('mv inbox/site brand/', ctx(d.doc))
    expect(filed).toEqual(perform('file-draft', ctx(d.doc), { text: d.id, parent: 9 }))
    expect(filed.say!.text).toBe('filed 2 rows → brand/ · undo')
    expect(call('rm inbox/site', ctx(d.doc))).toEqual(perform('discard-draft', ctx(d.doc), { text: d.id }))
  })
  it('a note by its first words: open, mv and rm do as its keys do; open inbox/ shows them all', () => {
    const c = ctx({ ...d.doc, notes: [...d.doc.notes, { id: 'n1', date: '', text: 'call petra\nabout the kiln' }] })
    expect(call('open inbox/call', c)).toEqual(perform('open-note', c, { text: 'n1' }))
    expect(call('mv inbox/call brand/', c)).toEqual(perform('file-line', c, { text: 'n1', parent: 9 }))
    expect(call('mv "inbox/call petra" homepage/nav', c)).toEqual(perform('file-line', c, { text: 'n1', parent: 8 }))
    expect(call('rm inbox/call', c)).toEqual(perform('remove-note', c, { text: 'n1' }))
    expect(call('open inbox/', c)).toEqual(perform('more-notes', c))
    expect(runShell('mv inbox/call /', { doc: c.doc, cwd: null, now: NOW, home: true })).toMatchObject({ ok: false, text: 'a note goes into a folder or a task' })
  })
  it('export --tree copies the row as a tree; with no path, the working folder, or the whole board at ~', () => {
    expect(call('export --tree brand', ctx()).copy).toBe(treeText(seedDoc(), 9))
    expect(call('export --tree', ctx(seedDoc(), 12)).copy).toBe(treeText(seedDoc(), 12))
    expect(call('export --tree', { ...ctx(), ui: { ...INITIAL_UI, cursor: 8 } }).copy).toBe(treeText(seedDoc(), null))
  })
  it('cd inbox goes to the drafts', () => {
    expect(call('cd inbox', ctx(d.doc)).ui).toEqual([
      { type: 'face', face: 'tree' },
      { type: 'draft', id: d.id },
    ])
  })
})

describe('clock', () => {
  const call = (line: string, c: Ctx) => performCall(runShell(line, { doc: c.doc, cwd: null, now: NOW, home: true }).call!, c)
  const running = (ago: number): Ctx => ({ ...ctx(), clock: { id: 2, startedAt: NOW.getTime() - ago } })
  it('clock PATH and clock stop land as s does, through the registry', () => {
    const c = running(60_000)
    expect(call('clock nav', c)).toEqual(perform('clock', c, { id: 8 }))
    expect(call('clock stop', c)).toMatchObject({ clock: null, say: { text: '+1m 00s → SITE REDESIGN · undo', code: 0 } })
    expect(call('clock stop', running(400))).toEqual({ clock: null, say: { text: 'clock off', code: 0 } })
  })
  it('the hint says what Enter will: whose clock, or that none runs', () => {
    const read = (line: string, c: Ctx) => readLine(line, { doc: c.doc, cwd: null, now: NOW, home: true, preview: (k) => previewCall(k, c) })
    expect(read('clock nav', ctx())).toEqual({ kind: 'command', ok: true, hint: '⏎ clock on NAV RESTRUCTURE' })
    expect(read('clock stop', ctx())).toEqual({ kind: 'command', ok: false, hint: 'no clock running.' })
    expect(read('clock stop', running(60_000))).toEqual({ kind: 'command', ok: true, hint: '⏎ +1m 00s → SITE REDESIGN · undo' })
  })
})
