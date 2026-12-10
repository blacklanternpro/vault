import { describe, expect, it } from 'vitest'
import { byId, childrenOf, depthOf, reparentNode, sanitizeDoc } from './doc'
import { seedDoc } from './seed'
import { briefOf } from './brief'
import { coworkLink, coworkText } from './cowork'
import { NOT_A_DATE } from './dates'
import { HELP, HOME_HELP, HOME_VERBS, VERBS, isHomeVerb, completePath, isVerb, laneFrom, listing, paletteKind, paletteRows, parseFilters, pathOf, quote, resolveLoose, resolvePath, runShell, tokenize } from './shell'
import type { Doc } from './types'

/*
 * Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7), NAV RESTRUCTURE 8,
 * brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11, research 12,
 * MARKET RESEARCH 13, TECH SPIKE 14, vault-worldwide 15, archive 20.
 */
const top = (doc: Doc = seedDoc()) => ({ doc, cwd: null as number | null })

describe('tokenize', () => {
  it('splits on whitespace and groups quotes', () => {
    expect(tokenize('mv homepage/site  brand/')).toEqual(['mv', 'homepage/site', 'brand/'])
    expect(tokenize('rename homepage/site "Site, again"')).toEqual(['rename', 'homepage/site', 'Site, again'])
    expect(tokenize("touch 'a b'/c")).toEqual(['touch', 'a b/c'])
    expect(tokenize('   ')).toEqual([])
    expect(tokenize('a ""')).toEqual(['a', ''])
  })
})

describe('paths', () => {
  it('matches each segment by case-insensitive prefix, ignoring spaces and punctuation', () => {
    const doc = seedDoc()
    const hit = resolvePath(doc, null, 'home/site-re/create')
    expect(hit.ok && hit.node?.id).toBe(5)
    expect(resolvePath(doc, null, 'HOMEPAGE/').ok && (resolvePath(doc, null, 'HOMEPAGE/') as { node: { id: number } }).node.id).toBe(1)
  })

  it('refuses an ambiguous prefix and names the candidates', () => {
    const r = resolvePath(seedDoc(), null, 'vault/design')
    // DESIGN SYSTEM INIT is the only DESIGN… under vault-worldwide; make it ambiguous with research/ which has none
    expect(r.ok).toBe(true)
    const amb = resolvePath(seedDoc(), null, 'homepage/site/de')
    expect(amb.ok).toBe(false)
    expect(!amb.ok && amb.error).toMatch(/ambiguous "de": Define new information hierarchy, Design high-fidelity mockups/)
  })

  it('exact beats prefix', () => {
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'p', status: 'none', parent: null },
        { id: 2, title: 'ART', status: 'active', parent: 1 },
        { id: 3, title: 'ARTWORK', status: 'active', parent: 1 },
      ],
      notes: [],
    })
    const r = resolvePath(doc, null, 'p/art')
    expect(r.ok && r.node?.id).toBe(2)
  })

  it('knows . .. / and ~, and is relative to the working directory', () => {
    const doc = seedDoc()
    expect(resolvePath(doc, 1, 'site').ok && (resolvePath(doc, 1, 'site') as { node: { id: number } }).node.id).toBe(2)
    expect((resolvePath(doc, 1, '.') as { node: { id: number } }).node.id).toBe(1)
    expect((resolvePath(doc, 1, '..') as { node: null }).node).toBeNull()
    expect((resolvePath(doc, 1, '/') as { node: null }).node).toBeNull()
    expect((resolvePath(doc, 1, '~/brand') as { node: { id: number } }).node.id).toBe(9)
    expect((resolvePath(doc, 1, '/brand/update') as { node: { id: number } }).node.id).toBe(10)
  })

  it('falls back to the top when a relative path finds nothing', () => {
    const doc = seedDoc()
    expect((resolvePath(doc, 1, 'brand/update') as { node: { id: number } }).node.id).toBe(10)
    const miss = resolvePath(doc, 1, 'nowhere')
    expect(miss.ok).toBe(false)
    expect(!miss.ok && miss.error).toBe('no such path: nowhere')
  })

  it('prints a path', () => {
    const doc = seedDoc()
    expect(pathOf(doc, 5)).toBe('~/homepage/SITE REDESIGN/Create wireframes')
    expect(pathOf(doc, null)).toBe('~')
  })
})

describe('completion', () => {
  it('finishes a unique segment, adds / to a project', () => {
    const doc = seedDoc()
    expect(completePath(doc, null, 'hom')).toEqual({ text: 'homepage/', candidates: ['homepage/'] })
    expect(completePath(doc, null, 'homepage/na')).toEqual({ text: 'homepage/NAV RESTRUCTURE', candidates: ['NAV RESTRUCTURE'] })
  })

  it('lists candidates and shares what it can when several fit', () => {
    const doc = seedDoc()
    const c = completePath(doc, null, 'homepage/site/d')
    expect(c.candidates).toEqual(['Define new information hierarchy', 'Design high-fidelity mockups'])
    expect(c.text).toBe('homepage/site/De')
    expect(completePath(doc, null, 'zzz')).toEqual({ text: 'zzz', candidates: [] })
  })

  it('completes relative to the working directory', () => {
    expect(completePath(seedDoc(), 1, 'si').text).toBe('SITE REDESIGN')
  })
})

describe('listing', () => {
  it('draws a project the way the directory does', () => {
    const doc = seedDoc()
    expect(listing(doc, 1).split('\n')).toEqual([
      'homepage/',
      '├── SITE REDESIGN    ACTIVE',
      '│   ├── [x] Review current homepage analytics',
      '│   ├── [x] Define new information hierarchy',
      '│   ├── [ ] Create wireframes',
      '│   ├── [ ] Design high-fidelity mockups',
      '│   └── [ ] Add motion prototypes',
      '└── NAV RESTRUCTURE  PENDING',
    ])
  })

  it('lists every project at the top', () => {
    const text = listing(seedDoc(), null)
    expect(text).toContain('homepage/\n')
    expect(text).toContain('archive/\n└── OLD LANDING PAGE')
    expect(listing({ nodes: [], notes: [], events: [] }, null)).toBe('(no projects)')
  })
})

describe('lanes', () => {
  it('takes names, labels and unique prefixes', () => {
    expect(laneFrom('a')).toEqual({ ok: true, lane: 'active' })
    expect(laneFrom('R&D')).toEqual({ ok: true, lane: 'rnd' })
    expect(laneFrom('du')).toEqual({ ok: true, lane: 'dusted' })
    expect(laneFrom('d').ok).toBe(false)
    expect(laneFrom('zzz').ok).toBe(false)
  })
})

describe('commands', () => {
  it('pwd, help, clear and an unknown verb', () => {
    expect(runShell('pwd', top())).toEqual({ ok: true, text: '~', code: 0 })
    expect(runShell('pwd', { doc: seedDoc(), cwd: 1 }).text).toBe('~/homepage')
    expect(runShell('help', top()).text).toContain('touch path/NAME')
    expect(runShell('clear', top())).toEqual({ ok: true, text: '', clear: true, code: 0 })
    expect(runShell('', top())).toEqual({ ok: true, text: '', code: 0 })
    expect(runShell('frob x', top())).toEqual({ ok: false, text: 'unknown command "frob"; try help', code: 127 })
  })

  it('ls prints a subtree, with or without a path', () => {
    expect(runShell('ls homepage', top()).text).toContain('├── SITE REDESIGN')
    expect(runShell('ls', { doc: seedDoc(), cwd: 9 }).text.split('\n')[0]).toBe('brand/')
    expect(runShell('ls nope', top())).toEqual({ ok: false, text: 'no such path: nope', code: 1 })
  })

  it('cd sets the working directory to a project, and .. / clear it', () => {
    expect(runShell('cd home', top())).toEqual({ ok: true, text: '~/homepage', cwd: 1, code: 0 })
    expect(runShell('cd homepage/site', top()).cwd).toBe(1)
    expect(runShell('cd ..', { doc: seedDoc(), cwd: 1 })).toEqual({ ok: true, text: '~', cwd: null, code: 0 })
    expect(runShell('cd', { doc: seedDoc(), cwd: 1 }).cwd).toBeNull()
    expect(runShell('cd /', { doc: seedDoc(), cwd: 1 }).cwd).toBeNull()
  })

  it('touch makes a task in a project or a subtask in a task', () => {
    const r = runShell('touch homepage/NEW THING', top())
    expect(r.ok).toBe(true)
    expect(r.text).toBe('created NEW THING in homepage/')
    const made = byId(r.doc!, r.select!)!
    expect(made.title).toBe('NEW THING')
    expect(made.parent).toBe(1)
    expect(made.status).toBe('pending')

    const sub = runShell('touch homepage/site/check copy', top())
    expect(byId(sub.doc!, sub.select!)?.parent).toBe(2)

    const here = runShell('touch quick one', { doc: seedDoc(), cwd: 9 })
    expect(byId(here.doc!, here.select!)?.parent).toBe(9)
    expect(runShell('touch quick one', top()).ok).toBe(false)
    expect(runShell('touch homepage/', top()).ok).toBe(false)
  })

  it('mkdir makes a project', () => {
    const r = runShell('mkdir side quests', top())
    expect(r.text).toBe('made side quests/')
    expect(byId(r.doc!, r.select!)).toMatchObject({ title: 'side quests', parent: null, status: 'none' })
    expect(runShell('mkdir', top()).ok).toBe(false)
  })

  it('mv reparents, outdents with ., and refuses a cycle', () => {
    const r = runShell('mv homepage/nav brand/', top())
    expect(r.text).toBe('moved NAV RESTRUCTURE → brand/')
    expect(byId(r.doc!, 8)?.parent).toBe(9)
    expect(childrenOf(r.doc!, 9).map((n) => n.id)).toEqual([10, 11, 8])

    const out = runShell('mv homepage/site/create .', top())
    expect(out.text).toBe('moved Create wireframes → homepage/')
    expect(byId(out.doc!, 5)?.parent).toBe(1)

    const up = runShell('mv homepage/site .', top())
    expect(up.text).toBe('moved SITE REDESIGN → ~')
    expect(byId(up.doc!, 2)?.parent).toBeNull()

    const root = runShell('mv homepage/nav /', top())
    expect(byId(root.doc!, 8)?.parent).toBeNull()

    expect(runShell('mv homepage brand/site', top()).ok).toBe(false)
    expect(runShell('mv homepage/site homepage/site/create', top()).text).toBe('cannot move SITE REDESIGN into itself')
    expect(runShell('mv homepage .', top()).text).toBe('homepage is already at the top')
    expect(runShell('mv homepage/site homepage', top()).text).toBe('SITE REDESIGN is already in homepage/')
    expect(runShell('mv homepage/site', top()).ok).toBe(false)
  })

  it('rm hands the delete back, and refuses children without -r', () => {
    expect(runShell('rm homepage/site', top())).toEqual({ ok: false, text: 'SITE REDESIGN has 5 children; use rm -r', code: 1 })
    expect(runShell('rm -r homepage/site', top())).toEqual({ ok: true, text: 'deleted SITE REDESIGN and 5 inside', remove: 2, code: 0 })
    expect(runShell('rm homepage/nav', top())).toEqual({ ok: true, text: 'deleted NAV RESTRUCTURE', remove: 8, code: 0 })
    expect(runShell('rm', top()).ok).toBe(false)
    expect(runShell('rm /', top()).ok).toBe(false)
  })

  it('done, undone and st set the lane; urgent flags', () => {
    const d = runShell('done homepage/nav', top())
    expect(d.text).toBe('done NAV RESTRUCTURE')
    expect(byId(d.doc!, 8)?.status).toBe('done')
    const u = runShell('undone homepage/site/review', top())
    expect(byId(u.doc!, 3)?.status).toBe('pending')
    const s = runShell('st homepage/nav a', top())
    expect(s.text).toBe('NAV RESTRUCTURE → ACTIVE')
    expect(byId(s.doc!, 8)?.status).toBe('active')
    expect(runShell('st homepage/nav d', top()).ok).toBe(false)
    expect(runShell('done homepage', top()).ok).toBe(false)
    const f = runShell('urgent homepage/nav', top())
    expect(f.text).toBe('NAV RESTRUCTURE is urgent')
    expect(byId(f.doc!, 8)?.urgent).toBe(true)
    expect(runShell('urgent homepage/nav', { doc: f.doc!, cwd: null }).text).toBe('NAV RESTRUCTURE is no longer urgent')
  })

  it('rename takes the last word, quoted for spaces', () => {
    const r = runShell('rename homepage/nav "NAV, FLATTER"', top())
    expect(r.text).toBe('renamed NAV RESTRUCTURE → NAV, FLATTER')
    expect(byId(r.doc!, 8)?.title).toBe('NAV, FLATTER')
    expect(runShell('rename homepage/nav', top()).ok).toBe(false)
  })

  it('open names the card, even from a subtask', () => {
    expect(runShell('open homepage/site/create', top())).toEqual({ ok: true, text: 'opened SITE REDESIGN', open: 2, select: 5, code: 0 })
    expect(runShell('open homepage', top()).ok).toBe(false)
  })

  it('accepts a leading >', () => {
    expect(runShell('> pwd', top()).text).toBe('~')
  })

  it('never writes to the doc it was given', () => {
    const doc = seedDoc()
    const before = JSON.stringify(doc)
    runShell('mv homepage/nav brand', { doc, cwd: null })
    runShell('rename homepage/nav X', { doc, cwd: null })
    runShell('touch homepage/Y', { doc, cwd: null })
    expect(JSON.stringify(doc)).toBe(before)
  })
})

describe('reparentNode', () => {
  it('moves a subtree as a block and drops loose', () => {
    let doc = seedDoc()
    doc = reparentNode(doc, 2, 9)
    expect(byId(doc, 2)?.parent).toBe(9)
    expect(childrenOf(doc, 2).map((n) => n.id)).toEqual([3, 4, 5, 6, 7])
    expect(depthOf(doc, 3)).toBe(2)
    expect(reparentNode(doc, 2, 3)).toBe(doc)
    expect(reparentNode(doc, 2, 2)).toBe(doc)
    expect(reparentNode(doc, 2, 9)).toBe(doc)
    expect(reparentNode(doc, 999, 9)).toBe(doc)
    const toTop = reparentNode(doc, 3, null)
    expect(byId(toTop, 3)?.parent).toBeNull()
    expect(byId(toTop, 3)?.status).toBe('done')
  })
})

describe('palette', () => {
  it('tells search, command and filter apart', () => {
    expect(paletteKind('')).toBe('empty')
    expect(paletteKind('wire')).toBe('search')
    expect(paletteKind('done')).toBe('search')
    expect(paletteKind('done homepage/nav')).toBe('command')
    expect(paletteKind('> anything')).toBe('command')
    expect(paletteKind('ls')).toBe('command')
    expect(paletteKind('p:home')).toBe('filter')
    expect(paletteKind('p:home s:active !')).toBe('filter')
    expect(paletteKind('p:home nope')).toBe('search')
  })

  it('parses filter words', () => {
    expect(parseFilters('p:home s:act !')).toEqual({ project: 'home', lane: 'act', urgent: true })
    expect(parseFilters('p:')).toEqual({ project: '' })
    expect(parseFilters('hello')).toBeNull()
  })

  it('lists task hits grouped by project, naming where the hit was', () => {
    const rows = paletteRows(seedDoc(), 'wire')
    expect(rows).toEqual([{ kind: 'task', id: 2, title: 'SITE REDESIGN', project: 'homepage', where: 'subtask', snippet: 'Create wireframes' }])
    const desc = paletteRows(seedDoc(), 'footer')
    expect(desc[0]).toMatchObject({ kind: 'task', id: 8, where: 'description' })
    expect(paletteRows(seedDoc(), 'e').length).toBeLessThanOrEqual(8)
    const grouped = paletteRows(seedDoc(), 'design')
    expect(grouped.map((r) => r.kind === 'task' && r.project)).toEqual(['homepage', 'brand', 'vault-worldwide'])
  })

  it('offers the command, and the filters the words name', () => {
    expect(paletteRows(seedDoc(), '> mv a b')).toEqual([{ kind: 'command', line: 'mv a b' }])
    expect(paletteRows(seedDoc(), 'mv a b')).toEqual([{ kind: 'command', line: 'mv a b' }])
    expect(paletteRows(seedDoc(), 'p:').map((r) => r.kind === 'filter' && r.project)).toEqual([1, 9, 12, 15, 20])
    expect(paletteRows(seedDoc(), 'p:home')).toEqual([{ kind: 'filter', label: 'homepage/', project: 1 }])
    expect(paletteRows(seedDoc(), 'p:home s:act !')).toEqual([{ kind: 'filter', label: 'homepage/ · Status: ACTIVE · Urgent only', project: 1, lane: 'active', urgent: true }])
    expect(paletteRows(seedDoc(), 's:d').map((r) => r.kind === 'filter' && r.lane)).toEqual(['done', 'dusted'])
    expect(paletteRows(seedDoc(), '!')).toEqual([{ kind: 'filter', label: 'Urgent only', urgent: true }])
    expect(paletteRows(seedDoc(), 'p:zzz')).toEqual([{ kind: 'none', label: 'no project matches “zzz”' }])
  })
})

/* ------------------------------------------------------- the home's verbs */

const r1iDoc = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'r1i', status: 'none', parent: null },
      { id: 2, title: 'NAV RESTRUCTURE', status: 'pending', parent: 1 },
      { id: 3, title: 'NAV LABELS', status: 'pending', parent: 1 },
      { id: 4, title: 'HERO', status: 'active', parent: 1, by: 'claude' },
    ],
    notes: [],
  })
const NOW = new Date(2026, 11, 10) // Thu 10 Dec 2026
const go = (line: string, doc: Doc = seedDoc(), cwd: number | null = null) => runShell(line, { doc, cwd, now: NOW, home: true })

describe('exit codes', () => {
  it('carry 0 when ok and 1 when refused', () => {
    expect(go('pwd').code).toBe(0)
    expect(go('done homepage').code).toBe(1)
    expect(go('rm homepage/nav').code).toBe(0)
  })
  it('127 for a verb that is not one', () => {
    expect(go('frobnicate x')).toMatchObject({ ok: false, text: 'not a thing.', code: 127 })
  })
})

describe('start, st next/prev, mv lanes and order', () => {
  it('start is st PATH active', () => {
    const r = go('start homepage/nav')
    expect(r.text).toBe('NAV RESTRUCTURE → ACTIVE')
    expect(byId(r.doc!, 8)?.status).toBe('active')
  })
  it('st next and prev go one lane along and refuse past the ends', () => {
    expect(byId(go('st homepage/nav next').doc!, 8)?.status).toBe('rnd')
    expect(byId(go('st homepage/site prev').doc!, 2)?.status).toBe('rnd')
    expect(go('st homepage/nav prev')).toMatchObject({ ok: false, code: 1 })
    const done = go('done homepage/nav').doc!
    expect(go('st homepage/nav next', done)).toMatchObject({ ok: false, code: 1 })
  })
  it('mv nav a finds the row loosely and the lane by prefix', () => {
    const r = go('mv nav a')
    expect(r.text).toBe('NAV RESTRUCTURE → ACTIVE')
    expect(byId(r.doc!, 8)?.status).toBe('active')
  })
  it('mv PATH --above ROW reorders siblings', () => {
    const ok = go('mv NAV LABELS --above NAV RESTRUCTURE', r1iDoc())
    expect(ok.ok).toBe(true)
    expect(childrenOf(ok.doc!, 1).map((n) => n.id)).toEqual([3, 2, 4])
  })
  it('mv --above refuses rows with different parents', () => {
    const r = go('mv homepage/nav --above brand/UPDATE')
    expect(r).toMatchObject({ ok: false, code: 1 })
    expect(r.doc).toBeUndefined()
  })
})

describe('loose names', () => {
  it('resolveLoose: unique prefix under cwd, then anywhere, then substring', () => {
    const doc = seedDoc()
    const id = (r: ReturnType<typeof resolveLoose>) => (r.ok ? r.node?.id : r.error)
    expect(id(resolveLoose(doc, null, 'nav'))).toBe(8)
    expect(id(resolveLoose(doc, 1, 'market'))).toBe(13) // not under cwd, found anywhere
    expect(id(resolveLoose(doc, null, 'restruct'))).toBe(8) // substring
    expect(id(resolveLoose(doc, 9, 'd'))).toBe(11) // prefers cards under cwd
  })
  it('an ambiguous loose name is refused with the candidates', () => {
    const r = go('mv na a', r1iDoc())
    expect(r).toMatchObject({ ok: false, text: 'which one? NAV LABELS, NAV RESTRUCTURE', code: 1 })
    expect(r.doc).toBeUndefined()
  })
})

describe('dates', () => {
  it('defer sets and clears start', () => {
    const r = go('defer nav fri')
    expect(r.text).toBe('NAV RESTRUCTURE waits till fri')
    expect(byId(r.doc!, 8)?.start).toBe('2026-12-11')
    const c = go('defer nav -', r.doc!)
    expect(c.text).toBe('no wait')
    expect(byId(c.doc!, 8)?.start).toBeUndefined()
    expect(go('defer nav soonish')).toMatchObject({ ok: false, text: NOT_A_DATE, code: 1 })
  })
  it('due sets and clears due', () => {
    const r = go('due nav FRI')
    expect(r.text).toBe('NAV RESTRUCTURE !fri')
    expect(byId(r.doc!, 8)?.due).toBe('2026-12-11')
    expect(go('due nav -', r.doc!).text).toBe('no due')
    expect(go('due nav 5/12')).toMatchObject({ ok: false, text: NOT_A_DATE, code: 1 })
  })
})

describe('fields', () => {
  it('next and leftoff set the field; empty text clears', () => {
    const n = go('next nav "call marty"')
    expect(byId(n.doc!, 8)?.next).toBe('call marty')
    expect(byId(go('next nav ""', n.doc!).doc!, 8)?.next).toBeUndefined()
    const l = go('leftoff nav "got to the footer"')
    expect(byId(l.doc!, 8)?.leftOff).toBe('got to the footer')
    expect(byId(go('leftoff nav ""', l.doc!).doc!, 8)?.leftOff).toBeUndefined()
  })
  it('link appends a link and refuses an unsafe URL', () => {
    const r = go('link nav https://github.com/x/y repo')
    expect(byId(r.doc!, 8)?.links).toEqual([{ label: 'repo', url: 'https://github.com/x/y' }])
    const two = go('link nav https://example.com', r.doc!)
    expect(byId(two.doc!, 8)?.links).toHaveLength(2)
    expect(go('link nav javascript:alert(1)')).toMatchObject({ ok: false, code: 1 })
    expect(go('link nav')).toMatchObject({ ok: false, code: 1 })
  })
  it('unlink takes one link off by url, label or a unique prefix, and names what it cannot find', () => {
    let doc = go('link nav https://github.com/x/y repo').doc!
    doc = go('link nav https://example.com/report report', doc).doc!
    const off = go('unlink nav repo', doc)
    expect(off).toMatchObject({ ok: true, text: 'NAV RESTRUCTURE unlinked repo', code: 0 })
    expect(byId(off.doc!, 8)?.links).toEqual([{ label: 'report', url: 'https://example.com/report' }])
    expect(byId(go('unlink nav https://example.com/report', off.doc!).doc!, 8)?.links).toBeUndefined()
    expect(go('unlink nav rep', doc)).toMatchObject({ ok: false, text: 'rep: which one? repo, report', code: 1 })
    expect(go('unlink nav figma', doc)).toMatchObject({ ok: false, text: 'figma: no such link', code: 1 })
    expect(go('unlink nav')).toMatchObject({ ok: false, text: 'unlink path LINK', code: 1 })
  })
  it('unlink refuses a label two links share, naming their urls', () => {
    let doc = go('link nav https://github.com/x/a').doc!
    doc = go('link nav https://github.com/x/b', doc).doc!
    expect(go('unlink nav github.com', doc)).toMatchObject({ ok: false, text: 'github.com: which one? https://github.com/x/a, https://github.com/x/b', code: 1 })
    expect(byId(go('unlink nav https://github.com/x/b', doc).doc!, 8)?.links).toEqual([{ label: 'github.com', url: 'https://github.com/x/a' }])
  })
  it('tonight toggles and holds three', () => {
    let doc = seedDoc()
    for (const p of ['nav', 'site', 'tech']) doc = go(`tonight ${p}`, doc).doc!
    const full = go('tonight market', doc)
    expect(full).toMatchObject({ ok: false, text: 'tonight holds three. drop one first.', code: 1 })
    const off = go('tonight nav', doc)
    expect(byId(off.doc!, 8)?.tonight).toBeUndefined()
    expect(off.ok).toBe(true)
  })
  it('body sets the description; newlines and \\" round-trip; empty clears', () => {
    const text = 'line one\nsays "hi" \\ there'
    const r = go(`body nav ${quote(text)}`)
    expect(byId(r.doc!, 8)?.body).toBe(text)
    expect(byId(go('body nav ""', r.doc!).doc!, 8)?.body).toBeUndefined()
    expect(tokenize('a "x \\"y\\" z"')).toEqual(['a', 'x "y" z'])
  })
  it('prompt saves (cut to 20,000), clears on empty, and with no text copies', () => {
    const s = go('prompt nav "do the thing"')
    expect(byId(s.doc!, 8)?.prompt).toBe('do the thing')
    expect(go('prompt nav', s.doc!)).toMatchObject({ ok: true, code: 0, effect: { kind: 'copy', text: 'do the thing' } })
    expect(byId(go('prompt nav ""', s.doc!).doc!, 8)?.prompt).toBeUndefined()
    expect(go('prompt nav')).toMatchObject({ ok: false, text: 'no prompt yet.', code: 1 })
    expect(byId(go(`prompt nav "${'x'.repeat(21_000)}"`).doc!, 8)?.prompt).toHaveLength(20_000)
  })
})

describe('touch with capture', () => {
  it('reads due, urgent and next from the line', () => {
    const r = go('touch r1i/NETWORK MAP !fri ^urgent > call marty', r1iDoc())
    expect(byId(r.doc!, r.select!)).toMatchObject({ title: 'NETWORK MAP', parent: 1, due: '2026-12-11', urgent: true, next: 'call marty' })
  })
  it('refuses a bad date', () => {
    expect(go('touch r1i/X !zzz', r1iDoc())).toMatchObject({ ok: false, text: NOT_A_DATE, code: 1 })
  })
})

describe('claim', () => {
  it('a by:claude row loses by when a verb changes it', () => {
    expect(byId(go('st hero a', r1iDoc(), 1).doc!, 4)?.by).toBeUndefined()
    expect(byId(go('urgent hero', r1iDoc(), 1).doc!, 4)?.by).toBeUndefined()
    expect(byId(go('next hero "x"', r1iDoc(), 1).doc!, 4)?.by).toBeUndefined()
  })
})

describe('effects', () => {
  it('brief copies briefOf', () => {
    const doc = seedDoc()
    expect(go('brief nav', doc).effect).toEqual({ kind: 'copy', text: briefOf(doc, 8) })
  })
  it('brief on a folder is refused, as cowork is', () => {
    expect(go('brief homepage')).toMatchObject({ ok: false, code: 1, text: 'homepage/ is a project; brief takes a task or subtask' })
    expect(go('brief homepage').effect).toBeUndefined()
  })
  it('cowork copies the cowork text and opens the link', () => {
    const doc = r1iDoc()
    const text = coworkText(doc, 3)
    expect(go('cowork NAV LABELS', doc)).toMatchObject({
      ok: true,
      code: 0,
      text: 'copied. opening cowork. you press send.',
      effect: { kind: 'copy', text, open: coworkLink(text) },
    })
  })
  it('fold and unfold', () => {
    expect(go('fold homepage').effect).toEqual({ kind: 'fold', id: 1, folded: true })
    expect(go('unfold homepage').effect).toEqual({ kind: 'fold', id: 1, folded: false })
    expect(go('fold homepage').doc).toBeUndefined()
  })
  it('close pivot undo redo', () => {
    for (const k of ['close', 'pivot', 'undo', 'redo'] as const) {
      expect(go(k)).toMatchObject({ ok: true, code: 0, effect: { kind: k } })
      expect(go(k).doc).toBeUndefined()
    }
  })
  it('ls -a asks for the dusted view; grep filters', () => {
    expect(go('ls -a').effect).toEqual({ kind: 'dusted' })
    expect(go('grep hero').effect).toEqual({ kind: 'filter', text: 'hero' })
    expect(go('grep')).toMatchObject({ ok: false, code: 1 })
  })
})

describe('man', () => {
  it('man VERB prints that verb line; man vault and bare man print the sheet', () => {
    expect(go('man mv').text).toBe(HOME_HELP.split('\n').find((l) => l.startsWith('mv '))!)
    expect(go('man vault').text).toBe(HOME_HELP)
    expect(go('man').text).toBe(HOME_HELP)
    expect(go('man frobnicate')).toMatchObject({ ok: false, code: 1 })
  })
  it('every verb has a HELP line, and man is a verb', () => {
    expect(isHomeVerb('man')).toBe(true)
    for (const v of HOME_VERBS) expect(go(`man ${v}`).ok, v).toBe(true)
  })
})

describe('the old board is unchanged without home', () => {
  const old = (line: string, doc: Doc = seedDoc()) => runShell(line, { doc, cwd: null, now: NOW })
  it('home-only words are not commands for the palette', () => {
    for (const l of ['next steps', 'start page', 'body copy', 'link to x', 'grep hero']) expect(paletteKind(l)).toBe('search')
    expect(isVerb('next')).toBe(false)
    expect(isHomeVerb('next')).toBe(true)
    expect(VERBS).toHaveLength(15)
    expect(VERBS).not.toContain('next')
  })
  it('a home verb is unknown', () => {
    expect(old('next x "y"')).toMatchObject({ ok: false, text: 'unknown command "next"; try help', code: 127 })
    expect(old('undo')).toMatchObject({ ok: false, code: 127 })
    expect(old('man mv').code).toBe(127)
  })
  it('no loose names, no ls -a, no st next, no --above, no lane word in mv', () => {
    expect(old('mv nav a').ok).toBe(false)
    expect(old('ls -a').effect).toBeUndefined()
    expect(old('st homepage/nav next').ok).toBe(false)
    expect(old('mv homepage/nav --above homepage/site').ok).toBe(false)
    expect(byId(old('mv homepage/nav a').doc!, 8)).toMatchObject({ parent: 20, status: 'pending' }) // `a` is the archive folder, as before
  })
  it('touch reads no sigils', () => {
    const r = old('touch homepage/X !fri ^urgent')
    expect(byId(r.doc!, r.select!)).toMatchObject({ title: 'X !fri ^urgent' })
  })
  it('does not claim a by:claude row', () => {
    expect(byId(old('st r1i/hero a', r1iDoc()).doc ?? r1iDoc(), 4)?.by).toBe('claude')
    expect(byId(runShell('st r1i/hero a', { doc: r1iDoc(), cwd: null }).doc!, 4)?.by).toBe('claude')
  })
  it('help is the old sheet', () => {
    expect(old('help').text).toBe(HELP)
    expect(HELP).not.toContain('tonight')
    expect(HELP).toContain('open path')
  })
})

describe('an unquoted multi-word name never writes', () => {
  it('prompt NAV RESTRUCTURE copies the saved prompt', () => {
    const s = go('prompt nav "keep me"')
    const r = go('prompt NAV RESTRUCTURE', s.doc!)
    expect(r.effect).toEqual({ kind: 'copy', text: 'keep me' })
    expect(r.doc).toBeUndefined()
  })
  it('body NAV RESTRUCTURE refuses', () => {
    const r = go('body NAV RESTRUCTURE')
    expect(r).toMatchObject({ ok: false, code: 1 })
    expect(r.doc).toBeUndefined()
  })
})

describe('the home echoes what VOICE says; the old board keeps its words', () => {
  const old = (line: string, doc: Doc = seedDoc()) => runShell(line, { doc, cwd: null, now: NOW })
  it('make, rename, move, delete', () => {
    expect(go('mkdir r1i').text).toBe('mkdir r1i/')
    expect(old('mkdir r1i').text).toBe('made r1i/')
    expect(go('touch homepage/NETWORK MAP !fri').text).toBe('touch homepage/NETWORK MAP')
    expect(go('touch homepage/site/check copy').text).toBe('touch homepage/SITE REDESIGN/check copy')
    expect(old('touch homepage/NETWORK MAP').text).toBe('created NETWORK MAP in homepage/')
    expect(go('rename homepage/nav "NAV"').text).toBe('rename NAV RESTRUCTURE → NAV')
    expect(old('rename homepage/nav "NAV"').text).toBe('renamed NAV RESTRUCTURE → NAV')
    expect(go('mv homepage/nav brand/').text).toBe('mv NAV RESTRUCTURE → brand/')
    expect(go('mv homepage/site/create .').text).toBe('mv Create wireframes → homepage/')
    expect(old('mv homepage/nav brand/').text).toBe('moved NAV RESTRUCTURE → brand/')
    expect(go('mv NAV LABELS --above NAV RESTRUCTURE', r1iDoc()).text).toBe('mv NAV LABELS ↑ above NAV RESTRUCTURE')
    expect(go('rm homepage/nav').text).toBe('rm NAV RESTRUCTURE · gone. undo')
    expect(go('rm -r homepage/site').text).toBe('rm -r SITE REDESIGN (+5) · gone. undo')
    expect(old('rm homepage/nav').text).toBe('deleted NAV RESTRUCTURE')
  })
  it('lanes, ticks and urgent', () => {
    expect(go('done homepage/nav').text).toBe('done. NAV RESTRUCTURE ↓')
    expect(go('undone vault/create').text).toBe('undone CREATE REPO → PENDING')
    expect(go('done homepage/site/create').text).toBe('[x] Create wireframes')
    expect(go('undone homepage/site/review').text).toBe('[ ] Review current homepage analytics')
    expect(old('done homepage/nav').text).toBe('done NAV RESTRUCTURE')
    expect(go('st homepage/nav dusted').text).toBe('NAV RESTRUCTURE → .dusted/')
    expect(old('st homepage/nav dusted').text).toBe('NAV RESTRUCTURE → DUSTED')
    const u = go('urgent homepage/nav')
    expect(u.text).toBe('^ NAV RESTRUCTURE')
    expect(go('urgent homepage/nav', u.doc!).text).toBe('no ^ NAV RESTRUCTURE')
    expect(old('urgent homepage/nav').text).toBe('NAV RESTRUCTURE is urgent')
  })
  it('brief and prompt copies', () => {
    const doc = seedDoc()
    expect(go('brief nav', doc).text).toBe(`brief copied · ${briefOf(doc, 8).split('\n').length} lines`)
    expect(go('prompt nav', go('prompt nav "x"').doc!).text).toBe('prompt copied.')
  })
})
