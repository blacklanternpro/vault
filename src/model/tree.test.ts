import { describe, expect, it } from 'vitest'
import { updateNode } from './doc'
import { seedDoc } from './seed'
import { treeText } from './tree'

/*
 * Seed ids: homepage 1, SITE REDESIGN 2 (active; subtasks 3–7, 3 and 4 done),
 * NAV RESTRUCTURE 8, brand 9, UPDATE BRANDING 10, DESIGN EXPLORATION 11,
 * research 12, MARKET RESEARCH 13, vault-worldwide 15 (CREATE REPO 16, 16–18
 * done), archive 20.
 */

describe('treeText', () => {
  it('a folder is name/, each level two spaces in; an open task is its bare name', () => {
    expect(treeText(seedDoc(), 9)).toBe('brand/\n  UPDATE BRANDING\n  DESIGN EXPLORATION')
  })
  it('a done row is [x] name, an open subtask [ ] name', () => {
    expect(treeText(seedDoc(), 2).split('\n').slice(0, 4)).toEqual(['SITE REDESIGN', '  [x] Review current homepage analytics', '  [x] Define new information hierarchy', '  [ ] Create wireframes'])
    expect(treeText(seedDoc(), 15).split('\n')[1]).toBe('  [x] CREATE REPO')
  })
  it('starts at the row given, whatever its depth; null prints every folder', () => {
    expect(treeText(seedDoc(), 5)).toBe('[ ] Create wireframes')
    expect(treeText(seedDoc(), null).split('\n').filter((l) => l.endsWith('/'))).toEqual(['homepage/', 'brand/', 'research/', 'vault-worldwide/', 'archive/'])
    expect(treeText(seedDoc(), null).split('\n').slice(0, 3)).toEqual(['homepage/', '  SITE REDESIGN', '    [x] Review current homepage analytics'])
    expect(treeText(seedDoc(), 999)).toBe('')
  })
  it('a name is one line: breaks and runs of spaces are one space; an empty name is _', () => {
    const doc = updateNode(updateNode(seedDoc(), 10, { title: 'two\nlines  here ' }), 11, { title: '  ' })
    expect(treeText(doc, 9)).toBe('brand/\n  two lines here\n  _')
  })
})
