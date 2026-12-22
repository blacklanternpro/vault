import { describe, expect, it } from 'vitest'
import { boardTitle } from './title'

describe('boardTitle', () => {
  it('sets a name typed in capitals in title case', () => {
    expect(boardTitle('NETWORK MAP')).toBe('Network Map')
    expect(boardTitle('  THE NEW HOME ')).toBe('The New Home')
    expect(boardTitle('R&D/BRAND-KIT (V2)')).toBe('R&d/Brand-Kit (V2)')
    expect(boardTitle('ÉTUDE')).toBe('Étude')
  })
  it('leaves anything else as typed', () => {
    expect(boardTitle('redraw the hero')).toBe('redraw the hero')
    expect(boardTitle('Call Petra re: Harbour')).toBe('Call Petra re: Harbour')
    expect(boardTitle('2026')).toBe('2026')
  })
  it('an empty name is the underscore', () => {
    expect(boardTitle('  ')).toBe('_')
  })
})
