import { describe, expect, it } from 'vitest'
import { findBest, isTypo, nameKey, pairUp, rank, sameName } from './match'

describe('findBest, forgiving', () => {
  it('ranks exact, near, prefix, contained and misses', () => {
    expect(rank('Create wireframes', 'create  WIREFRAMES').tier).toBe(0)
    expect(rank('create wireframe', 'Create wireframes').tier).toBe(1)
    expect(rank('craete wireframes', 'Create wireframes').tier).toBe(1)
    expect(rank('craete wireframs', 'Create wireframes').tier).toBe(9)
    expect(rank('create', 'Create wireframes').tier).toBe(2)
    expect(rank('Create wireframes for mobile', 'Create wireframes').tier).toBe(2)
    expect(rank('wireframes', 'Create wireframes').tier).toBe(3)
    expect(rank('navv', 'NAV RESTRUCTURE').tier).toBe(9)
    expect(rank('ab', 'abcdef').tier).toBe(9)
  })

  const titles = ['SITE REDESIGN', 'NAV RESTRUCTURE', 'UPDATE BRANDING', 'DESIGN EXPLORATION', 'MARKET RESEARCH']

  it('finds the one thing a query means', () => {
    expect(findBest('site redesign', titles, (t) => t).hit).toBe('SITE REDESIGN')
    expect(findBest('nav restructur', titles, (t) => t).hit).toBe('NAV RESTRUCTURE')
    expect(findBest('market', titles, (t) => t).hit).toBe('MARKET RESEARCH')
    expect(findBest('branding', titles, (t) => t).hit).toBe('UPDATE BRANDING')
  })

  it('names the closest miss and refuses to guess between equals', () => {
    const miss = findBest('navv', titles, (t) => t)
    expect(miss.hit).toBeUndefined()
    expect(miss.closest).toBe('NAV RESTRUCTURE')
    // A prefix beats a contained phrase, and the shorter title wins among prefixes.
    expect(findBest('design', titles, (t) => t).hit).toBe('DESIGN EXPLORATION')
    const amb = findBest('design', [...titles, 'DESIGN A', 'DESIGN B'], (t) => t)
    expect(amb.hit).toBeUndefined()
    expect(amb.ambiguous).toEqual(['DESIGN A', 'DESIGN B'])
    expect(findBest('x', [], (t) => t)).toEqual({})
  })
})

describe('pairUp, strict', () => {
  const rows = (...titles: string[]) => titles.map((title, id) => ({ id, title }))
  const pair = (wants: string[], titles: string[]) => {
    const list = wants.map((title) => ({ title }))
    const got = pairUp(list, rows(...titles))
    return list.map((w) => got.get(w)?.title ?? null)
  }

  it('the same name is the same without case, spacing or a trailing slash', () => {
    expect(sameName('Harbour Sites/', 'harboursites')).toBe(true)
    expect(sameName('Site', 'Site redesign')).toBe(false)
    expect(nameKey('/')).toBe('/')
  })

  it('a typo is one only when nothing else explains it', () => {
    expect(isTypo('Network mpa', 'NETWORK MAP')).toBe(true)
    expect(isTypo('Create wirefarmes', 'Create wireframes')).toBe(true)
    for (const [a, b] of [
      ['Phase 1 launch', 'Phase 2 launch'],
      ['Variant A', 'Variant B'],
      ['Import customers', 'Export customers'],
      ['Include tax', 'Exclude tax'],
      ['Nav map', 'Nav mpa'],
      ['Site redesign', 'Site redesign v2'],
    ])
      expect(isTypo(a, b), `${a} / ${b}`).toBe(false)
  })

  it('exact names are taken first, each row once, and a typo needs exactly one row left', () => {
    expect(pair(['Invoice match', 'Invoice march'], ['Invoice march'])).toEqual([null, 'Invoice march'])
    expect(pair(['Network mpa'], ['NETWORK MAP', 'NETWORK MAPS'])).toEqual([null])
    expect(pair(['Network mpa'], ['NETWORK MAP', 'SITE'])).toEqual(['NETWORK MAP'])
    expect(pair(['Site'], ['Site redesign'])).toEqual([null])
  })
})
