import { describe, expect, it } from 'vitest'
import { addNode, byId, childrenOf, depthOf, reparentNode, sanitizeDoc, updateNode } from './doc'
import { addDraft, parseTree } from './draft'
import { seedDoc } from './seed'
import { briefOf } from './brief'
import { coworkLink, coworkText } from './cowork'
import { HELP, HOME_HELP, HOME_VERBS, VERBS, isHomeVerb, completePath, isVerb, laneFrom, listing, paletteKind, paletteRows, parseFilters, pathOf, resolveLoose, resolvePath, runShell, tokenize } from './shell'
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
  it('without home a backslash is a letter, as on main; with home it escapes a quote or a backslash inside quotes', () => {
    expect(tokenize('rename x "C:\\dir\\"')).toEqual(['rename', 'x', 'C:\\dir\\'])
    expect(tokenize('"a\\\\b"')).toEqual(['a\\\\b'])
    expect(tokenize('"say \\"hi"')).toEqual(['say \\hi'])
    expect(tokenize('a "x \\"y\\" z"', true)).toEqual(['a', 'x "y" z'])
    expect(tokenize('"a\\\\b"', true)).toEqual(['a\\b'])
    expect(tokenize('"C:\\dir"', true)).toEqual(['C:\\dir'])
  })
  it('the old board renames to a Windows path exactly as on main', () => {
    const r = runShell('rename homepage/nav "C:\\dir\\"', { doc: seedDoc(), cwd: null })
    expect(r.text).toBe('renamed NAV RESTRUCTURE → C:\\dir\\')
    expect(byId(r.doc!, 8)?.title).toBe('C:\\dir\\')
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
const NOW = new Date(2026, 11, 10) // Thu 10 Dec 2026
const go = (line: string, doc: Doc = seedDoc(), cwd: number | null = null) => runShell(line, { doc, cwd, now: NOW, home: true })
const home = (line: string, doc = seedDoc()) => runShell(line, { doc, cwd: null, home: true })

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

describe('the home parses and resolves; the registry changes the board', () => {
  // What a call does to the board, and what it says, is src/home/commands.test.ts.
  it('every board-changing verb comes back as a call, with no doc of its own', () => {
    const cases: Array<[string, object]> = [
      ['mkdir side quests', { verb: 'mkdir', text: 'side quests' }],
      ['touch homepage/NEW THING !fri', { verb: 'touch', parent: 1, text: 'NEW THING !fri' }],
      ['mv homepage/nav brand/', { verb: 'mv', row: 8, dest: 9 }],
      ['mv homepage/nav /', { verb: 'mv', row: 8, dest: null }],
      ['mv homepage/site/create .', { verb: 'mv-out', row: 5 }],
      ['mv nav a', { verb: 'lane', row: 8, lane: 'active' }],
      ['mv nav .dusted', { verb: 'lane', row: 8, lane: 'dusted' }],
      ['rm homepage/nav', { verb: 'rm', row: 8 }],
      ['rm -r homepage/site', { verb: 'rm', row: 2 }],
      ['done homepage/nav', { verb: 'done', row: 8 }],
      ['undone homepage/site/review', { verb: 'undone', row: 3 }],
      ['st homepage/nav a', { verb: 'lane', row: 8, lane: 'active' }],
      ['st homepage/nav next', { verb: 'lane', row: 8, lane: 'rnd' }],
      ['st homepage/site prev', { verb: 'lane', row: 2, lane: 'rnd' }],
      ['start homepage/nav', { verb: 'lane', row: 8, lane: 'active' }],
      ['urgent homepage/nav', { verb: 'urgent', row: 8 }],
      ['rename homepage/nav "NAV, FLATTER"', { verb: 'rename', row: 8, text: 'NAV, FLATTER' }],
      ['due nav FRI', { verb: 'due', row: 8, text: 'FRI' }],
      ['defer nav -', { verb: 'defer', row: 8, text: '-' }],
      ['next nav "call petra"', { verb: 'next', row: 8, text: 'call petra' }],
      ['leftoff nav ""', { verb: 'leftoff', row: 8, text: '' }],
      ['note nav "petra rang"', { verb: 'note', row: 8, text: 'petra rang' }],
      ['body nav "a\nb"', { verb: 'body', row: 8, text: 'a\nb' }],
      ['prompt nav "do it"', { verb: 'prompt', row: 8, text: 'do it' }],
      ['link nav https://github.com/x/y repo', { verb: 'link', row: 8, text: 'https://github.com/x/y repo' }],
      ['unlink nav repo', { verb: 'unlink', row: 8, text: 'repo' }],
      ['tonight nav', { verb: 'tonight', row: 8 }],
    ]
    for (const [line, call] of cases) {
      const r = go(line)
      expect(r, line).toMatchObject({ ok: true, code: 0, text: '', call })
      expect(r.doc, line).toBeUndefined()
    }
    expect(go('mv NAV LABELS --above NAV RESTRUCTURE', harbourDoc()).call).toEqual({ verb: 'mv-above', row: 3, above: 2 })
  })
  it('the row a call names gets the cursor; a delete does not', () => {
    expect(go('done homepage/nav').select).toBe(8)
    expect(go('rm homepage/nav').select).toBeUndefined()
    expect(go('mkdir x').select).toBeUndefined()
  })
  it('mv PATH d names the lanes d could be', () => {
    expect(go('mv nav d')).toMatchObject({ ok: false, code: 1, text: 'which lane? done, dusted' })
    expect(go('mv nav du').call).toEqual({ verb: 'lane', row: 8, lane: 'dusted' })
  })
  it('what the shell refuses, it refuses before any call', () => {
    expect(go('st homepage/nav prev')).toMatchObject({ ok: false, code: 1 })
    expect(go('st homepage/archive/old next')).toMatchObject({ ok: false, code: 1 })
    expect(go('mv homepage/nav --above brand/UPDATE')).toMatchObject({ ok: false, code: 1, text: 'NAV RESTRUCTURE and UPDATE BRANDING are not siblings. mv it there first' })
    expect(go('mv NAV RESTRUCTURE --above NAV LABELS', harbourDoc())).toMatchObject({ ok: true, text: 'NAV RESTRUCTURE is already above NAV LABELS' })
    expect(go('mv homepage .')).toMatchObject({ ok: false, text: 'homepage is already at the top' })
    expect(go('rm homepage/site')).toMatchObject({ ok: false, code: 1 })
    expect(go('done homepage')).toMatchObject({ ok: false, text: 'homepage/ is a project; done takes a task or subtask' })
    expect(go('due homepage fri')).toMatchObject({ ok: false, text: 'homepage/ is a project; due takes a task or subtask' })
    expect(go('due nav')).toMatchObject({ ok: false, text: 'due path DATE — or due path - to clear' })
    expect(go('link nav')).toMatchObject({ ok: false, text: 'link path URL [LABEL]' })
    expect(go('unlink nav')).toMatchObject({ ok: false, text: 'unlink path LINK' })
    expect(go('tonight homepage/site/create')).toMatchObject({ ok: false, text: 'Create wireframes is a line inside a task; tonight takes a task' })
    expect(go('touch homepage/')).toMatchObject({ ok: false, code: 1 })
    for (const r of [go('st homepage/nav prev'), go('mv homepage .')]) expect(r.call).toBeUndefined()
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
    const r = go('mv na a', harbourDoc())
    expect(r).toMatchObject({ ok: false, text: 'which one? NAV LABELS, NAV RESTRUCTURE', code: 1 })
    expect(r.doc).toBeUndefined()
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
    const doc = harbourDoc()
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

describe('lines that name no row: the registry action to run', () => {
  it('export, import and settings come back as a do call, with no doc and no row', () => {
    expect(home('export').call).toEqual({ verb: 'do', action: 'export-file' })
    expect(home('import').call).toEqual({ verb: 'do', action: 'import-file' })
    expect(home('settings').call).toEqual({ verb: 'do', action: 'settings' })
    for (const l of ['export', 'import', 'settings', ':export', 'IMPORT']) {
      expect(home(l), l).toMatchObject({ ok: true, code: 0, text: '' })
      expect(home(l).doc, l).toBeUndefined()
      expect(home(l).select, l).toBeUndefined()
    }
  })
  it('they take no words: a line with words after them is refused, with no call', () => {
    for (const [line, verb] of [['import contacts', 'import'], ['export report', 'export'], ['export pdf', 'export'], ['settings page', 'settings'], [':import contacts', 'import']]) {
      expect(home(line), line).toMatchObject({ ok: false, code: 1, text: `${verb} takes no words` })
      expect(home(line).call, line).toBeUndefined()
    }
    expect(home('import ').call).toEqual({ verb: 'do', action: 'import-file' })
  })
  it('snapshots lists them; restore N restores the Nth; both refuse anything else', () => {
    expect(home('snapshots').call).toEqual({ verb: 'do', action: 'snapshots' })
    expect(home('restore 2').call).toEqual({ verb: 'do', action: 'snapshots', text: '2' })
    expect(home('restore').text).toBe('restore N — or restore mine')
    expect(home('restore')).toMatchObject({ ok: false, code: 1 })
    expect(home('snapshots all')).toMatchObject({ ok: false, code: 1, text: 'snapshots takes no words' })
    for (const l of ['restore mine now', 'restore the old hero', 'restore 2 3', 'restore 1.5', 'restore -1']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1, text: 'restore N — or restore mine' })
      expect(home(l).call, l).toBeUndefined()
    }
  })
  it('wire opens the sheet or takes one of on, off, status; restore mine answers the offer; anything else is refused', () => {
    expect(home('wire').call).toEqual({ verb: 'do', action: 'wire' })
    expect(home('wire off').call).toEqual({ verb: 'do', action: 'wire', text: 'off' })
    expect(home('wire on').call).toEqual({ verb: 'do', action: 'wire', text: 'on' })
    expect(home('wire STATUS').call).toEqual({ verb: 'do', action: 'wire', text: 'status' })
    expect(home('wire sideways').text).toBe('wire on — or wire off, wire status')
    for (const l of ['wire sideways', 'wire on off', 'wire frames']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1, text: 'wire on — or wire off, wire status' })
      expect(home(l).call, l).toBeUndefined()
    }
    expect(home('restore mine').call).toEqual({ verb: 'do', action: 'restore-mine' })
    expect(home('restore Mine').call).toEqual({ verb: 'do', action: 'restore-mine' })
    expect(home('restore 2').call).toEqual({ verb: 'do', action: 'snapshots', text: '2' })
    expect(runShell('wire on', top()).code).toBe(127)
  })
  it('wire has its help line, after the home lines, so the old board’s help does not change', () => {
    const lines = HOME_HELP.split('\n')
    const line = 'wire on            sync with the PC helper · wire off · wire status'
    expect(lines).toContain(line)
    expect(lines.indexOf(line)).toBeGreaterThan(lines.indexOf('snapshots          list them · restore N puts the Nth back'))
    expect(go('man wire').text).toBe(line)
    expect(HELP).not.toMatch(/^wire /m)
  })
  it('the old board never learns them', () => {
    expect(runShell('snapshots', top()).code).toBe(127)
    expect(runShell('restore 1', top()).code).toBe(127)
    expect(runShell('export', top()).code).toBe(127)
    expect(runShell('import', top()).code).toBe(127)
    expect(runShell('settings', top()).code).toBe(127)
    expect(HELP).not.toMatch(/^(export|import|settings) /m)
  })
  it('each has its help line, after the home lines', () => {
    const lines = HOME_HELP.split('\n')
    expect(lines).toContain('export             write the board to a file · export --tree [path] copies it as a tree')
    expect(lines).toContain('import             read a board file; yours goes to snapshots first')
    expect(lines).toContain('settings           export, import, snapshots, online, claude, wire, time, review')
    expect(lines.indexOf('settings           export, import, snapshots, online, claude, wire, time, review')).toBeGreaterThan(lines.indexOf('close · pivot · undo · redo'))
    expect(go('man import').text).toBe('import             read a board file; yours goes to snapshots first')
  })
})

describe('mark', () => {
  it('mark PATH names one row: the registry marks or unmarks it', () => {
    expect(home('mark nav').call).toEqual({ verb: 'mark', row: 8 })
    expect(home('mark homepage/site').call).toEqual({ verb: 'mark', row: 2 })
    expect(home('mark homepage').call).toEqual({ verb: 'mark', row: 1 })
    expect(home('mark nav').doc).toBeUndefined()
  })
  it('a path that names no row is refused, so `mark the hero` stays a search', () => {
    for (const l of ['mark the hero', 'mark', 'mark zzz']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1 })
      expect(home(l).call, l).toBeUndefined()
    }
    expect(home('mark').text).toBe('mark path')
  })
  it('has its help line, after the home lines; the old board never learns it', () => {
    const lines = HOME_HELP.split('\n')
    const line = 'mark path          mark or unmark a row; an action on a marked row acts on them all'
    expect(lines).toContain(line)
    expect(lines.indexOf(line)).toBeGreaterThan(lines.indexOf('close · pivot · undo · redo'))
    expect(go('man mark').text).toBe(line)
    expect(runShell('mark nav', top()).code).toBe(127)
    expect(HELP).not.toMatch(/^mark /m)
  })
})

describe('yank and put', () => {
  it('yank PATH names one row; put DEST/ names the row the copies go into', () => {
    expect(home('yank nav').call).toEqual({ verb: 'yank', row: 8 })
    expect(home('yank homepage').call).toEqual({ verb: 'yank', row: 1 })
    expect(home('yank homepage/site').call).toEqual({ verb: 'yank', row: 2 })
    expect(home('put brand/').call).toEqual({ verb: 'put', dest: 9 })
    expect(home('put brand').call).toEqual({ verb: 'put', dest: 9 })
    expect(home('put homepage/site/').call).toEqual({ verb: 'put', dest: 2 })
    expect(home('yank nav').doc).toBeUndefined()
    expect(home('put brand/').doc).toBeUndefined()
  })
  it('anything else is refused, so a search that starts with one stays a search', () => {
    for (const l of ['yank', 'yank the hero', 'yank zzz', 'yank /']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1 })
      expect(home(l).call, l).toBeUndefined()
    }
    for (const l of ['put', 'put it off', 'put zzz/', 'put /', 'put ~', 'put brand/ homepage/']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1 })
      expect(home(l).call, l).toBeUndefined()
    }
    expect(home('yank').text).toBe('yank path')
    expect(home('yank /').text).toBe('that is the top; give a row to yank')
    expect(home('put').text).toBe('put dest/')
    expect(home('put /').text).toBe('that is the top; give a folder or row to put into')
  })
  it('have their help line, after the home lines; the old board never learns them', () => {
    const lines = HOME_HELP.split('\n')
    const line = 'yank path          copy a row and what is in it · put dest/ pastes the copies'
    expect(lines).toContain(line)
    expect(lines.indexOf(line)).toBeGreaterThan(lines.indexOf('close · pivot · undo · redo'))
    expect(go('man yank').text).toBe(line)
    expect(go('man put').text).toBe(line)
    expect(runShell('yank nav', top()).code).toBe(127)
    expect(runShell('put brand/', top()).code).toBe(127)
    expect(HELP).not.toMatch(/yank|put dest/)
  })
})

describe('clock', () => {
  it('clock PATH names the one row the registry clocks; clock stop stops whichever runs', () => {
    expect(home('clock nav').call).toEqual({ verb: 'clock', row: 8 })
    expect(home('clock homepage/site/create').call).toEqual({ verb: 'clock', row: 5 })
    expect(home('clock stop').call).toEqual({ verb: 'do', action: 'clock', text: 'stop' })
    expect(home('clock STOP').call).toEqual({ verb: 'do', action: 'clock', text: 'stop' })
    expect(home('clock nav').doc).toBeUndefined()
  })
  it('anything else is refused, so `clock the hero` stays a search; a folder is not a task', () => {
    for (const l of ['clock', 'clock the hero', 'clock zzz', 'clock /', 'clock homepage', 'clock stop now']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1 })
      expect(home(l).call, l).toBeUndefined()
    }
    expect(home('clock').text).toBe('clock path — or clock stop')
    expect(home('clock homepage').text).toBe('homepage/ is a project; clock takes a task or subtask')
  })
  it('has its help line, after the home lines; the old board never learns it', () => {
    const lines = HOME_HELP.split('\n')
    const line = 'clock path         start or stop the session clock on a task · clock stop'
    expect(lines).toContain(line)
    expect(lines.indexOf(line)).toBeGreaterThan(lines.indexOf('close · pivot · undo · redo'))
    expect(go('man clock').text).toBe(line)
    expect(runShell('clock nav', top()).code).toBe(127)
    expect(HELP).not.toMatch(/clock/)
  })
})

describe('time and review', () => {
  it('time [MONTH] and review are verbs of the home that name no row', () => {
    expect(home('time nov').call).toEqual({ verb: 'do', action: 'timesheet', text: 'nov' })
    expect(home('time 2026-11').call).toEqual({ verb: 'do', action: 'timesheet', text: '2026-11' })
    expect(home('time').call).toEqual({ verb: 'do', action: 'timesheet' })
    expect(home('review').call).toEqual({ verb: 'do', action: 'review' })
    expect(home('time nov').doc).toBeUndefined()
  })
  it('review takes no words; time takes one month word, else it is refused', () => {
    expect(home('review the week')).toMatchObject({ ok: false, code: 1, text: 'review takes no words' })
    for (const l of ['time 13', 'time soon', 'time nov dec', 'time sheet design']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1 })
      expect(home(l).call, l).toBeUndefined()
    }
    expect(home('time 13').text).toBe('not a month. try nov, 2026-11')
  })
  it('have their help lines, after the home lines; the old board never learns them', () => {
    const lines = HOME_HELP.split('\n')
    for (const line of ['time [MONTH]       hours by folder for a month (nov, 2026-11)', 'review             the week: done, stuck, due, rotting']) {
      expect(lines).toContain(line)
      expect(lines.indexOf(line)).toBeGreaterThan(lines.indexOf('close · pivot · undo · redo'))
    }
    expect(HELP).not.toMatch(/review|time \[/)
    expect(runShell('review', top()).code).toBe(127)
  })
})

describe('paste, drafts in inbox/, export --tree', () => {
  const d = addDraft(seedDoc(), parseTree('site/\n  HERO\n  NAV')!)
  it('the brief’s calls', () => {
    expect(home('mv inbox/site brand/', d.doc).call).toEqual({ verb: 'file-draft', draft: d.id, dest: 9 })
    expect(home('rm inbox/si', d.doc).call).toEqual({ verb: 'discard-draft', draft: d.id })
    expect(home('export --tree brand').call).toEqual({ verb: 'export-tree', row: 9 })
    expect(home('export --tree').call).toEqual({ verb: 'export-tree', row: null })
    expect(home('paste').call).toEqual({ verb: 'do', action: 'paste-tree' })
    expect(home('cd inbox/').call).toEqual({ verb: 'do', action: 'jump-inbox' })
  })
  it('export --tree with no path is the working folder; a path that names nothing is refused, so it stays a search', () => {
    expect(go('export --tree', seedDoc(), 1).call).toEqual({ verb: 'export-tree', row: 1 })
    expect(go('export --tree nav').call).toEqual({ verb: 'export-tree', row: 8 })
    expect(go('export --tree homepage/site').call).toEqual({ verb: 'export-tree', row: 2 })
    expect(go('export --tree /', seedDoc(), 1).call).toEqual({ verb: 'export-tree', row: null })
    for (const l of ['export --tree zzz', 'export --tree brand homepage', 'export brand --tree', 'export --trees', 'export report']) {
      expect(home(l), l).toMatchObject({ ok: false, code: 1 })
      expect(home(l).call, l).toBeUndefined()
    }
    expect(home('export brand --tree').text).toBe('export takes no words')
    expect(home('export --tree brand').select).toBeUndefined()
  })
  it('paste takes no words', () => {
    expect(home('paste the list')).toMatchObject({ ok: false, code: 1, text: 'paste takes no words' })
    expect(home('paste the list').call).toBeUndefined()
  })
  it('cd inbox goes to the drafts, unless a real folder has that name', () => {
    expect(home('cd inbox').call).toEqual({ verb: 'do', action: 'jump-inbox' })
    expect(home('cd ~/inbox').call).toEqual({ verb: 'do', action: 'jump-inbox' })
    const real = addNode(seedDoc(), { parent: null, title: 'inbox' })
    expect(home('cd inbox', real.doc)).toMatchObject({ ok: true, cwd: real.id })
    expect(home('cd inbox', real.doc).call).toBeUndefined()
  })
  it('mv inbox/NAME and rm inbox/NAME name a draft only when the path names no real row; several are refused', () => {
    expect(home('mv inbox/si /', d.doc).call).toEqual({ verb: 'file-draft', draft: d.id, dest: null })
    expect(home('rm -r inbox/site/', d.doc).call).toEqual({ verb: 'discard-draft', draft: d.id })
    const two = addDraft(d.doc, parseTree('sales/\n  DECK\n  PRICING')!)
    expect(home('rm inbox/s', two.doc)).toMatchObject({ ok: false, code: 1, text: 'which one? site, sales' })
    expect(home('rm inbox/s', two.doc).call).toBeUndefined()
    expect(home('mv inbox/sa brand/', two.doc).call).toEqual({ verb: 'file-draft', draft: two.id, dest: 9 })
    expect(home('rm inbox/zzz', two.doc)).toMatchObject({ ok: false, code: 1 })
    expect(home('mv inbox/site zzz/', d.doc)).toMatchObject({ ok: false, code: 1 })
    // A real folder called inbox with a row by that name: the row, as always.
    const folder = addNode(d.doc, { parent: null, title: 'inbox' })
    const real = addNode(folder.doc, { parent: folder.id, title: 'site' })
    expect(home('rm inbox/site', real.doc).call).toEqual({ verb: 'rm', row: real.id })
  })
  it('have their help lines, after the home lines; the old board never learns them', () => {
    const lines = HOME_HELP.split('\n')
    const paste = "paste              the clipboard's list becomes a draft in inbox/"
    const exp = 'export             write the board to a file · export --tree [path] copies it as a tree'
    expect(lines).toContain(paste)
    expect(lines).toContain(exp)
    expect(lines.indexOf(paste)).toBeGreaterThan(lines.indexOf('close · pivot · undo · redo'))
    expect(go('man paste').text).toBe(paste)
    expect(runShell('paste', top()).code).toBe(127)
    expect(HELP).not.toMatch(/paste|--tree/)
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
    expect(byId(old('st harbour/hero a', harbourDoc()).doc ?? harbourDoc(), 4)?.by).toBe('claude')
    expect(byId(runShell('st harbour/hero a', { doc: harbourDoc(), cwd: null }).doc!, 4)?.by).toBe('claude')
  })
  it('help is the old sheet', () => {
    expect(old('help').text).toBe(HELP)
    expect(HELP).not.toContain('tonight')
    expect(HELP).toContain('open path')
  })
})

describe('an unquoted multi-word name never writes', () => {
  it('prompt NAV RESTRUCTURE copies the saved prompt', () => {
    const r = go('prompt NAV RESTRUCTURE', updateNode(seedDoc(), 8, { prompt: 'keep me' }))
    expect(r.effect).toEqual({ kind: 'copy', text: 'keep me' })
    expect(r.doc).toBeUndefined()
  })
  it('body NAV RESTRUCTURE refuses', () => {
    const r = go('body NAV RESTRUCTURE')
    expect(r).toMatchObject({ ok: false, code: 1 })
    expect(r.doc).toBeUndefined()
    expect(r.call).toBeUndefined()
  })
})

describe('the old board keeps its words', () => {
  const old = (line: string, doc: Doc = seedDoc()) => runShell(line, { doc, cwd: null, now: NOW })
  it('make, rename, move, delete, lanes and urgent', () => {
    expect(old('mkdir harbour').text).toBe('made harbour/')
    expect(old('touch homepage/NETWORK MAP').text).toBe('created NETWORK MAP in homepage/')
    expect(old('rename homepage/nav "NAV"').text).toBe('renamed NAV RESTRUCTURE → NAV')
    expect(old('mv homepage/nav brand/').text).toBe('moved NAV RESTRUCTURE → brand/')
    expect(old('rm homepage/nav').text).toBe('deleted NAV RESTRUCTURE')
    expect(old('done homepage/nav').text).toBe('done NAV RESTRUCTURE')
    expect(old('st homepage/nav dusted').text).toBe('NAV RESTRUCTURE → DUSTED')
    expect(old('urgent homepage/nav').text).toBe('NAV RESTRUCTURE is urgent')
    for (const l of ['mkdir harbour', 'touch homepage/X', 'mv homepage/nav brand/', 'done homepage/nav', 'urgent homepage/nav', 'rename homepage/nav "N"']) expect(old(l).call, l).toBeUndefined()
  })
  it('brief and prompt copies at the home', () => {
    const doc = seedDoc()
    expect(go('brief nav', doc).text).toBe(`brief copied · ${briefOf(doc, 8).split('\n').length} lines`)
    expect(go('prompt nav', updateNode(doc, 8, { prompt: 'x' })).text).toBe('prompt copied.')
  })
})

describe('report', () => {
  it('report PATH names the one task the registry opens the report for', () => {
    expect(home('report site').call).toEqual({ verb: 'report', row: 2 })
    expect(home('report homepage/site/create').call).toEqual({ verb: 'report', row: 5 })
    expect(home('report site').doc).toBeUndefined()
  })
  it('anything else is refused, so `report the hero` stays a search; a folder is not a task', () => {
    for (const l of ['report', 'report the hero', 'report zzz', 'report /', 'report homepage', 'report site nav']) {
      const r = home(l)
      expect([l, r.ok, r.call]).toEqual([l, false, undefined])
    }
    expect(home('report').text).toBe('report path')
  })
  it('has a help line, after the existing home lines', () => {
    expect(HOME_VERBS).toContain('report')
    expect(HOME_HELP).toContain("report path        paste an agent's report; see the plan, then apply it")
  })
})

describe('reports waiting in inbox/', () => {
  const waiting = [
    { id: 'r1', name: 'SITE REDESIGN' },
    { id: 'r2', name: 'SITE REDESIGN' },
    { id: 'r3', name: 'no task' },
  ]
  const run = (line: string, doc = seedDoc()) => runShell(line, { doc, cwd: null, home: true, waiting })
  it('open and rm inbox/NAME name a report by its task; several for one task, the oldest', () => {
    expect(run('open inbox/site').call).toEqual({ verb: 'open-report', report: 'r1' })
    expect(run('rm inbox/site').call).toEqual({ verb: 'dismiss-report', report: 'r1' })
    expect(run('open inbox/no task').call).toEqual({ verb: 'open-report', report: 'r3' })
    expect(run('open inbox/zzz')).toMatchObject({ ok: false, code: 1 })
  })
  it('a draft and a report that both fit are refused; a report is never filed, a draft never opened', () => {
    const d = addDraft(seedDoc(), parseTree('site/\n  HERO\n  NAV')!)
    expect(run('rm inbox/s', d.doc)).toMatchObject({ ok: false, text: 'which one? SITE REDESIGN, site' })
    expect(run('rm inbox/site', d.doc).call).toEqual({ verb: 'discard-draft', draft: d.id })
    expect(run('mv inbox/no brand/').call).toBeUndefined()
    expect(run('open inbox/site', d.doc).call).toEqual({ verb: 'open-report', report: 'r1' })
  })
})
