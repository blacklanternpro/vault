import { describe, expect, it } from 'vitest'
import { COWORK_MAX, GRILL, LINK_MAX, coworkHandoff, coworkLink, coworkText, thinBrief } from './cowork'
import { logEvent, sanitizeDoc, updateNode } from './doc'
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
  it('is the full brief, a blank line, then the grill-me text', () => {
    const doc = updateNode(full(), 2, { body: 'One line for every site.', start: '2026-12-20', due: '2026-12-24' })
    const t = coworkText(doc, 2)
    expect(t.startsWith('# NETWORK MAP\n')).toBe(true)
    for (const part of ['One line for every site.', 'Starts: 2026-12-20', 'Due: 2026-12-24', '- [x] a', '- [ ] e', '- repo: https://github.com/x/y', 'redraw the hero', 'nav labels half done', '## Recent trail']) expect(t).toContain(part)
    expect(t).toMatch(/[^\n]\n\n[^\n]*$/)
    expect(t.endsWith(`\n\n${GRILL}`)).toBe(true)
  })
  it('asks nothing of VAULT: no reading it, no saving to it, no report to paste into it', () => {
    expect(GRILL).toMatch(/^Grill me on this: one question at a time/)
    expect(GRILL).toContain('in one block I can paste back into the card.')
    const t = coworkText(full(), 2)
    expect(t).not.toMatch(/vault/i)
    expect(t).not.toContain('## Report back')
  })
  it('past the cap the trail goes first, and the description stays whole', () => {
    const body = 'd'.repeat(COWORK_MAX - 1100)
    let doc = updateNode(full(), 2, { body })
    for (let i = 0; i < 8; i++) doc = logEvent(doc, 'note', `${i} ${'n'.repeat(190)}`, 2, 1000 + i)
    const t = coworkText(doc, 2)
    expect(t.length).toBeLessThanOrEqual(COWORK_MAX)
    expect(t).not.toContain('## Recent trail')
    expect(t).toContain(body)
    expect(t.endsWith(GRILL)).toBe(true)
  })
  it('then the description is cut with …, and everything after it stays', () => {
    const t = coworkText(updateNode(full(), 2, { body: '🔥'.repeat(COWORK_MAX) }), 2)
    expect(t.length).toBeLessThanOrEqual(COWORK_MAX)
    expect(t.length).toBeGreaterThan(COWORK_MAX - 5)
    expect(t).toContain('🔥…\n## Next action\nredraw the hero')
    expect(t).toContain('- [ ] e')
    expect(() => coworkLink(t)).not.toThrow()
    expect(t.endsWith(GRILL)).toBe(true)
  })
  it('a card too long without its description loses its end, never the instruction', () => {
    const t = coworkText(full('x'.repeat(20000)), 2)
    expect(t.length).toBeLessThanOrEqual(COWORK_MAX)
    expect(t.endsWith(`\n\n${GRILL}`)).toBe(true)
    expect(t.startsWith('# NETWORK MAP')).toBe(true)
  })
})

describe('coworkLink', () => {
  it('prefills the new-chat link', () => {
    expect(coworkLink('a b&c')).toBe('claude://cowork/new?q=a%20b%26c')
  })
})

describe('coworkHandoff', () => {
  it('a short card goes whole in the link', () => {
    const h = coworkHandoff(bare(), 2, 0)
    expect(h).toEqual({ text: coworkText(bare(), 2, 0), link: coworkLink(h.text), say: 'copied. opening cowork. you press send.' })
  })
  it('a long card: the clipboard has it all, the link stays short enough for Windows and says to paste', () => {
    for (const body of ['word '.repeat(600), '🔥'.repeat(3000)]) {
      const doc = updateNode(full('é'.repeat(3000)), 2, { body })
      const h = coworkHandoff(doc, 2, 0)
      expect(h.text).toBe(coworkText(doc, 2, 0))
      expect(h.link.length).toBeLessThanOrEqual(LINK_MAX)
      const said = decodeURIComponent(h.link.split('?q=')[1])
      expect(said).toMatch(/^Task: harbour\/NETWORK MAP/)
      expect(said).toContain('The full brief is on my clipboard.')
      expect(said.endsWith(GRILL)).toBe(true)
      expect(h.say).toBe('copied. long card: paste it in cowork, then send.')
    }
  })
})

describe('the cut', () => {
  it('never splits a surrogate pair: an emoji at the cut is dropped whole, and the link encodes', () => {
    const tail = `\n\n${GRILL}`
    const room = COWORK_MAX - tail.length
    // `# ` is 2 characters; pad the name so an emoji straddles the cut.
    const name = 'x'.repeat(room - 2 - 1) + '🔥' + 'y'.repeat(50)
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
