import { describe, expect, it } from 'vitest'
import { byId, childrenOf, removeNote, sanitizeDoc } from './doc'
import { DRAFT_MAX, addDraft, draftStats, draftsOf, fileDraft, isDraft, parseTree } from './draft'
import { seedDoc } from './seed'
import { treeText } from './tree'

/*
 * Seed ids: homepage 1, SITE REDESIGN 2 (subtasks 3–7, 3 and 4 done),
 * NAV RESTRUCTURE 8, brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11.
 * `noted()` is the seed with one plain note, which is not a draft.
 */

/** What a push from Claude might look like (the prototype's sample). */
const SAMPLE_PUSH = `vault-phase-2/
  THE PIVOT
    rows morph into cards and back
    status rail as drop targets
    done chute with a counter
  THE DROP
    draft tree lands in inbox/
    edit it, then drag it onto a folder
  [ ] THE WIRE
    remote MCP on vercel
    "vault it" from the phone`

const noted = () => sanitizeDoc({ ...seedDoc(), notes: [{ id: 'n1', date: '09.09.26', text: 'call petra' }] })

describe('parseTree (the prototype’s cases)', () => {
  it('reads an indented list into levels', () => {
    const d = parseTree('ONE\n  a\n  b\n    deep\nTWO\n')!
    expect(d.lines.map((l) => [l.level, l.text])).toEqual([
      [0, 'ONE'],
      [1, 'a'],
      [1, 'b'],
      [2, 'deep'],
      [0, 'TWO'],
    ])
  })

  it('strips bullets and checkboxes, keeping done', () => {
    const d = parseTree('- TASK\n  - [x] shipped\n  - [ ] not yet\n  1. numbered')!
    expect(d.lines.map((l) => l.text)).toEqual(['TASK', 'shipped', 'not yet', 'numbered'])
    expect(d.lines[1].done).toBe(true)
    expect(d.lines[2].done).toBe(false)
  })

  it('reads tree output', () => {
    const d = parseTree('site/\n├── HERO\n│   ├── [x] copy\n│   └── [ ] art\n└── NAV')!
    expect(d.name).toBe('site')
    expect(d.lines.map((l) => [l.level, l.text])).toEqual([
      [0, 'HERO'],
      [1, 'copy'],
      [1, 'art'],
      [0, 'NAV'],
    ])
  })

  it('never jumps two levels at once, and tabs count as indent', () => {
    const d = parseTree('A\n\t\t\tway down')!
    expect(d.lines[1].level).toBe(1)
  })

  it('returns null for nothing', () => {
    expect(parseTree('   \n\n')).toBeNull()
  })

  it('takes the sample push', () => {
    const d = parseTree(SAMPLE_PUSH)!
    expect(d.name).toBe('vault-phase-2')
    expect(d.lines.filter((l) => l.level === 0).map((l) => l.text)).toEqual(['THE PIVOT', 'THE DROP', 'THE WIRE'])
  })
})

describe('parseTree, the home’s', () => {
  it('2,000 lines: the draft keeps the first 500 and says how many it cut; filed, all 500 land (Review Focus 3)', () => {
    const big = parseTree(Array.from({ length: 2000 }, (_, i) => `line ${i}`).join('\n'))!
    expect([big.lines.length, big.cut]).toEqual([DRAFT_MAX, 1500])
    const kept = addDraft(seedDoc(), big)
    expect(fileDraft(kept.doc, kept.id, 9).ids).toHaveLength(DRAFT_MAX)
  })

  it('text that looks like commands is only ever names: nothing runs (Review Focus 3)', () => {
    const cmds = addDraft(seedDoc(), parseTree('rm -r homepage\n:mv brand archive/\n> done *')!)
    expect(cmds.doc.nodes).toEqual(seedDoc().nodes)
    const filed = fileDraft(cmds.doc, cmds.id, 9)
    expect(filed.ids.map((id) => byId(filed.doc, id)!.title)).toEqual(['rm -r homepage', ':mv brand archive/', '> done *'])
    expect([byId(filed.doc, 1) !== undefined, draftsOf(filed.doc).length]).toEqual([true, 0])
  })

  it('one line is not a tree', () => {
    expect(parseTree('just a sentence')).toBeNull()
    expect(parseTree('just a sentence\n\n   ')).toBeNull()
  })

  it('reads what export --tree prints', () => {
    const back = parseTree(treeText(seedDoc(), 1))!
    expect([back.name, back.lines.length, back.lines[0], back.lines[1].done]).toEqual(['homepage', 7, { level: 0, text: 'SITE REDESIGN' }, true])
    expect(back.cut).toBe(0)
  })

  it('a leading - or * is a bullet only with a space after it; flags and dashes stay as typed', () => {
    expect(parseTree('deploy\n-r flag\n--force push')!.lines).toEqual([
      { level: 0, text: 'deploy' },
      { level: 0, text: '-r flag' },
      { level: 0, text: '--force push' },
    ])
    expect(parseTree('deploy\n  -r flag\n  *nix only\n  - real bullet')!.lines).toEqual([
      { level: 0, text: 'deploy' },
      { level: 1, text: '-r flag' },
      { level: 1, text: '*nix only' },
      { level: 1, text: 'real bullet' },
    ])
  })

  it('| ` and \\ are stems only in tree output shapes; elsewhere they are names', () => {
    const ascii = parseTree('site/\n|-- HERO\n|   |-- [x] copy\n|   `-- art\n`-- NAV')!
    expect([ascii.name, ascii.lines.map((l) => [l.level, l.text])]).toEqual([
      'site',
      [
        [0, 'HERO'],
        [1, 'copy'],
        [1, 'art'],
        [0, 'NAV'],
      ],
    ])
    expect(parseTree('pipes\n|grep hero\n`code` block\n\\escaped')!.lines.map((l) => [l.level, l.text])).toEqual([
      [0, 'pipes'],
      [0, '|grep hero'],
      [0, '`code` block'],
      [0, '\\escaped'],
    ])
  })

  it('names stay as typed; with no one root folder the draft is untitled', () => {
    const d = parseTree('Launch the Site\n  write Copy')!
    expect([d.name, d.lines[0].text]).toEqual(['untitled', 'Launch the Site'])
  })
})

describe('a huge paste or note is cut before it is read', () => {
  it('50,000 lines: the first 500 kept, the true number cut', () => {
    const lines = Array.from({ length: 50_000 }, (_, i) => `line ${i}`)
    expect(parseTree(lines.join('\n'))).toMatchObject({ name: 'untitled', cut: 49_500 })
    expect(parseTree(['big/', ...lines.map((l) => `  ${l}`)].join('\n'))).toMatchObject({ name: 'big', cut: 49_500 })
    expect(parseTree(['big/', ...lines.map((l) => `  ${l}`)].join('\n'))!.lines).toHaveLength(DRAFT_MAX)
  })
  it('a draft note grown past 500 lines elsewhere reads its first 500, and says how many more', () => {
    const made = addDraft(seedDoc(), parseTree('big/\n  a\n  b')!)
    const text = ['big/', ...Array.from({ length: 50_000 }, (_, i) => `  line ${i}`)].join('\n')
    const grown = { ...made.doc, notes: made.doc.notes.map((n) => (n.id === made.id ? { ...n, text } : n)) }
    const [read] = draftsOf(grown)
    expect([read.draft.name, read.draft.lines.length, read.draft.lines[499].text, read.draft.cut]).toEqual(['big', DRAFT_MAX, 'line 499', 49_500])
  })
})

describe('drafts as notes', () => {
  it('a draft is a note whose id starts draft-, its text the draft as tree text; the board’s rows are untouched', () => {
    const made = addDraft(noted(), parseTree('site/\n  HERO\n    [x] copy\n    [ ] art\n  NAV')!)
    expect(made.id).toMatch(/^draft-/)
    const note = made.doc.notes.find((n) => n.id === made.id)!
    expect(isDraft(note)).toBe(true)
    expect(note.text).toBe('site/\n  HERO\n    [x] copy\n    [ ] art\n  NAV')
    expect(isDraft(noted().notes[0])).toBe(false)
    expect(made.doc.nodes).toEqual(noted().nodes)
    expect(made.doc.notes.map((n) => n.id)).toEqual(['n1', made.id])
  })

  it('draftsOf reads each draft back exactly, in note order; plain notes are not drafts', () => {
    const one = addDraft(seedDoc(), parseTree('site/\n  HERO\n    [x] copy\n    [ ] art\n  NAV')!)
    // Lines whose names start like a bullet, a stem or a tick still read back as they were.
    const odd = parseTree('* - dash first\n  [x] [ ] ticked twice\n  1) 2. numbered twice\nplain')!
    const two = addDraft(one.doc, odd)
    const drafts = draftsOf(two.doc)
    expect(drafts.map((d) => d.id)).toEqual([one.id, two.id])
    expect(drafts[0].draft).toEqual({ name: 'site', lines: [{ level: 0, text: 'HERO' }, { level: 1, text: 'copy', done: true }, { level: 1, text: 'art', done: false }, { level: 0, text: 'NAV' }], cut: 0 })
    expect(drafts[1].draft).toEqual({ ...odd, cut: 0 })
  })

  it('a draft note edited elsewhere (the old board) still reads: as a tree, or one line a task', () => {
    const made = addDraft(seedDoc(), parseTree('a/\n  b\n  c')!)
    const edited = { ...made.doc, notes: made.doc.notes.map((n) => (n.id === made.id ? { ...n, text: 'just one line now' } : n)) }
    expect(draftsOf(edited)[0].draft).toEqual({ name: 'untitled', lines: [{ level: 0, text: 'just one line now' }], cut: 0 })
    const emptied = { ...made.doc, notes: made.doc.notes.map((n) => (n.id === made.id ? { ...n, text: '' } : n)) }
    expect(draftsOf(emptied)[0].draft).toEqual({ name: 'untitled', lines: [], cut: 0 })
  })

  it('draftStats: top lines are tasks', () => {
    expect(draftStats(parseTree('LAUNCH\n  write copy\n  [x] book venue\nFOLLOW UP')!)).toEqual({ tasks: 2, lines: 4 })
  })
})

describe('fileDraft', () => {
  it('onto a folder: top lines become tasks, deeper lines their subtasks, ticks kept, names as typed; the note goes', () => {
    const d = addDraft(noted(), parseTree('new thing\n  first\n  [x] second\n    nested')!)
    const { doc, ids } = fileDraft(d.doc, d.id, 9)
    expect(ids).toHaveLength(4)
    const task = byId(doc, ids[0])!
    expect([task.title, task.parent, task.status]).toEqual(['new thing', 9, 'pending'])
    expect(childrenOf(doc, task.id).map((n) => n.title)).toEqual(['first', 'second'])
    expect(byId(doc, ids[2])!.status).toBe('done')
    expect(byId(doc, ids[3])!.parent).toBe(ids[2])
    expect(childrenOf(doc, 9).map((n) => n.title)).toEqual(['UPDATE BRANDING', 'DESIGN EXPLORATION', 'new thing'])
    expect(draftsOf(doc)).toEqual([])
    expect(doc.notes.map((n) => n.id)).toEqual(['n1'])
  })

  it('onto + new folder (dest null): a folder named after the draft holds it', () => {
    const site = addDraft(noted(), parseTree('site/\n  HERO\n    [x] copy\n  NAV')!)
    const folder = fileDraft(site.doc, site.id, null)
    expect([folder.ids.length, byId(folder.doc, folder.ids[0])!.title, byId(folder.doc, folder.ids[0])!.parent]).toEqual([4, 'site', null])
    expect(childrenOf(folder.doc, folder.ids[0]).map((n) => n.title)).toEqual(['HERO', 'NAV'])
  })

  it('the same doc and [] when the draft or the folder is gone, or the note is not a draft', () => {
    const d = addDraft(noted(), parseTree('a\nb')!)
    expect(fileDraft(d.doc, 'draft-nope', 9)).toEqual({ doc: d.doc, ids: [] })
    expect(fileDraft(d.doc, d.id, 999)).toEqual({ doc: d.doc, ids: [] })
    expect(fileDraft(removeNote(d.doc, d.id), d.id, 9).ids).toEqual([])
    expect(fileDraft(d.doc, 'n1', 9)).toEqual({ doc: d.doc, ids: [] })
  })
})
