import { describe, expect, it } from 'vitest'
import { joinMemory, markOf, prune, recalls, remember, TREE } from './memory'
import type { Note } from './types'

describe('memory', () => {
  const about = { row: 7 }

  it('no: the newest five for a field, one note a row; wrote: the last one only, and nothing is no note', () => {
    let notes: Note[] = [{ id: 'n1', date: '', text: 'due:x' }]
    for (const v of ['a', 'b', 'c', 'd', 'e', 'f']) notes = remember(notes, 'no', about, 'due', [markOf(v)])
    expect(notes.map((n) => [n.id, n.node])).toEqual([['n1', undefined], ['no-7', 7]])
    expect(['a', 'b', 'f'].map((v) => recalls(notes, 'no', about, 'due', markOf(v)))).toEqual([false, true, true])
    expect(recalls(notes, 'no', about, 'next', markOf('f'))).toBe(false)
    expect(remember(notes, 'no', about, 'due', [markOf('f')])).toBe(notes)
    notes = remember(remember(notes, 'wrote', about, 'due', ['a']), 'wrote', about, 'due', ['b'])
    expect(notes.at(-1)).toEqual({ id: 'wrote-7', date: '', text: 'due:b', node: 7 })
    expect(remember(notes, 'wrote', about, 'due', []).map((n) => n.id)).toEqual(['n1', 'no-7'])
  })

  it('a folder nobody has made is remembered by its name', () => {
    const notes = remember([], 'no', { folder: 'Harbour Sites' }, TREE, ['a'])
    expect(recalls(notes, 'no', { row: 3, folder: 'harbour sites/' }, TREE, 'a')).toBe(true)
    expect(recalls(notes, 'no', { row: 3, folder: 'kiln' }, TREE, 'a')).toBe(false)
  })

  it('prune: rows that have gone, and past the most it holds; a note of Jake’s never', () => {
    const his: Note = { id: 'n1', date: '', text: '' }
    let notes: Note[] = [his]
    for (let row = 1; row <= 450; row++) notes = remember(remember(notes, 'no', { row }, 'due', ['a']), 'wrote', { row }, 'due', ['a'])
    for (let f = 0; f < 40; f++) notes = remember(notes, 'no', { folder: `f${f}` }, TREE, ['a'])
    const kept = prune(notes, (row) => row > 10)
    expect(kept[0]).toBe(his)
    expect(kept).toHaveLength(1 + 400 + 400 + 30)
    expect(kept.some((n) => n.id === 'no-450')).toBe(true)
    expect(prune([his, { id: 'wrote-9', date: '', text: 'due:a' }], () => true)).toEqual([his])
  })

  it('joined, both sides’ marks are there; text nobody here wrote is nothing', () => {
    expect(joinMemory('due:a,b next:c', 'due:b,d')).toBe('due:a,b,d next:c')
    expect(joinMemory('rm -r harbour', '')).toBe('')
    expect(markOf('a')).not.toBe(markOf('b'))
    expect(markOf('due: 2027')).toMatch(/^\w{1,12}$/)
  })
})
