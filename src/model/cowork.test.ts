import { describe, expect, it } from 'vitest'
import { COWORK_MAX, GRILL, coworkLink, coworkText, thinBrief } from './cowork'
import { sanitizeDoc } from './doc'
import type { Doc } from './types'

const full = (leftOff = 'nav labels half done'): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      {
        id: 2,
        title: 'NETWORK MAP',
        status: 'active',
        parent: 1,
        next: 'redraw the hero',
        leftOff,
        links: [
          { label: 'repo', url: 'https://github.com/x/y' },
          { label: 'preview', url: 'https://y.vercel.app' },
        ],
      },
      { id: 3, title: 'a', status: 'done', parent: 2 },
      { id: 4, title: 'b', status: 'done', parent: 2 },
      { id: 5, title: 'c', status: 'pending', parent: 2 },
      { id: 6, title: 'd', status: 'pending', parent: 2 },
      { id: 7, title: 'e', status: 'pending', parent: 2 },
    ],
    notes: [],
  })

const bare = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'harbour', status: 'none', parent: null },
      { id: 2, title: 'NETWORK MAP', status: 'pending', parent: 1 },
    ],
    notes: [],
  })

describe('thinBrief', () => {
  it('writes the task, next, left off, subtasks and links', () => {
    expect(thinBrief(full(), 2)).toBe('Task: harbour/NETWORK MAP\nNext: redraw the hero\nLeft off: nav labels half done\nSubtasks: 2 of 5 done\nLinks: repo, preview')
  })
  it('leaves out empty lines, never a dash', () => {
    expect(thinBrief(bare(), 2)).toBe('Task: harbour/NETWORK MAP')
  })
})

describe('coworkText', () => {
  it('ends with the grill-me text', () => {
    const t = coworkText(full(), 2)
    expect(t.startsWith(thinBrief(full(), 2) + '\n\n')).toBe(true)
    expect(t.endsWith(GRILL)).toBe(true)
  })
  it('cuts the brief, not the instruction', () => {
    const t = coworkText(full('x'.repeat(20000)), 2)
    expect(t.length).toBeLessThanOrEqual(COWORK_MAX)
    expect(t.endsWith(GRILL)).toBe(true)
    expect(t.startsWith('Task: harbour/NETWORK MAP')).toBe(true)
  })
})

describe('coworkLink', () => {
  it('prefills the new-chat link', () => {
    expect(coworkLink('a b&c')).toBe('claude://cowork/new?q=a%20b%26c')
  })
})

describe('the cut', () => {
  it('never splits a surrogate pair: an emoji at the cut is dropped whole, and the link encodes', () => {
    const tail = `\n\n${GRILL}`
    const room = COWORK_MAX - tail.length
    // `Task: harbour/` is 14 characters; pad the name so an emoji straddles the cut.
    const name = 'x'.repeat(room - 14 - 1) + '🔥' + 'y'.repeat(50)
    const doc = sanitizeDoc({
      nodes: [
        { id: 1, title: 'harbour', status: 'none', parent: null },
        { id: 2, title: name, status: 'pending', parent: 1 },
      ],
      notes: [],
    })
    const text = coworkText(doc, 2)
    expect(() => coworkLink(text)).not.toThrow()
    expect(text.endsWith(tail)).toBe(true)
    expect(text.length).toBeLessThanOrEqual(COWORK_MAX)
    expect(text).not.toContain('🔥')
  })
})
