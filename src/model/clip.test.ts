import { describe, expect, it } from 'vitest'
import { addTrees, childrenOf, sanitizeDoc, updateNode } from './doc'
import { clipOf, isClipText } from './clip'
import { seedDoc } from './seed'
import { treeText } from './tree'

/*
 * Seed ids: homepage 1, SITE REDESIGN 2 (active; subtasks 3–7), NAV
 * RESTRUCTURE 8, brand 9, UPDATE BRANDING 10, research 12, MARKET RESEARCH 13.
 */

describe('clipOf', () => {
  it('holds the top rows as seeds, their tree text, and how many', () => {
    const clip = clipOf(updateNode(seedDoc(), 2, { spent: 60, tonight: true }), [5, 2, 13]) // 5 rides inside 2
    expect([clip.count, clip.seeds.map((s) => s.title), clip.seeds[0].kids!.length]).toEqual([2, ['SITE REDESIGN', 'MARKET RESEARCH'], 5])
    for (const k of ['id', 'parent', 'by', 'tonight', 'loose', 'spent', 'touched']) expect(clip.seeds[0]).not.toHaveProperty(k)
    expect(clip.text).toBe(`${treeText(seedDoc(), 2)}\n${treeText(seedDoc(), 13)}`)
  })
  it('keeps what a row says (lane, body, dates, links, prompt), never whose it is, where it sits, or its time', () => {
    const d = seedDoc()
    const doc = sanitizeDoc({
      ...d,
      nodes: d.nodes.map((n) =>
        n.id === 8
          ? { ...n, by: 'claude', urgent: true, due: '2026-12-11', start: '2026-12-01', next: 'call', leftOff: 'footer', prompt: 'p', links: [{ label: 'repo', url: 'https://x.dev' }], touched: 5, loose: true }
          : n.id === 5
            ? { ...n, status: 'rnd', loose: true }
            : n,
      ),
    })
    const [nav] = clipOf(doc, [8]).seeds
    expect(nav).toEqual({ title: 'NAV RESTRUCTURE', status: 'pending', body: 'Flatten the top nav to five entries and move the rest into the footer.', urgent: true, due: '2026-12-11', start: '2026-12-01', next: 'call', leftOff: 'footer', prompt: 'p', links: [{ label: 'repo', url: 'https://x.dev' }] })
    expect(nav.links![0]).not.toBe(doc.nodes.find((n) => n.id === 8)!.links![0])
    // A loose line is a line in the copy; a leaf has no kids list.
    const [site] = clipOf(doc, [2]).seeds
    expect(site.kids![2]).toEqual({ title: 'Create wireframes', status: 'rnd' })
  })
  it('a folder is a seed with status none, whatever lane it kept; nothing gone is held', () => {
    const doc = updateNode(seedDoc(), 9, {})
    const kept = sanitizeDoc({ ...doc, nodes: doc.nodes.map((n) => (n.id === 9 ? { ...n, status: 'active' } : n)) })
    expect(clipOf(kept, [9]).seeds[0].status).toBe('none')
    expect(clipOf(seedDoc(), [999])).toEqual({ seeds: [], text: '', count: 0 })
  })
  it('round trip: the seeds make the same tree again', () => {
    const clip = clipOf(seedDoc(), [2])
    const made = addTrees(seedDoc(), clip.seeds, 9)
    expect(treeText(made.doc, made.ids[0])).toBe(treeText(seedDoc(), 2))
    expect(childrenOf(made.doc, made.ids[0])).toHaveLength(5)
  })
})

describe('isClipText', () => {
  it('a paste of the yank: line endings (Windows writes \\r\\n) and one trailing newline aside, the same text', () => {
    const clip = clipOf(seedDoc(), [2, 13])
    expect(clip.text.split('\n').length).toBeGreaterThan(2)
    expect(isClipText(clip, clip.text)).toBe(true)
    expect(isClipText(clip, clip.text.replace(/\n/g, '\r\n'))).toBe(true)
    expect(isClipText(clip, clip.text.replace(/\n/g, '\r\n') + '\r\n')).toBe(true)
    expect(isClipText(clip, clip.text + '\n')).toBe(true)
    expect(isClipText(clip, clip.text.replace(/\n/g, '\r'))).toBe(true)
  })
  it('anything else is not: another text, a line more or less, two trailing newlines, no clip', () => {
    const clip = clipOf(seedDoc(), [2])
    expect(isClipText(clip, clip.text + '\n\n')).toBe(false)
    expect(isClipText(clip, clip.text.split('\n').slice(1).join('\n'))).toBe(false)
    expect(isClipText(clip, clip.text.replace('SITE', 'SIDE'))).toBe(false)
    expect(isClipText(clip, ` ${clip.text}`)).toBe(false)
    expect(isClipText(null, clip.text)).toBe(false)
  })
})
