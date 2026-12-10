import { describe, expect, it } from 'vitest'
import { matches, typed } from './keys'

const k = (key: string, mods: { shiftKey?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean } = {}) => ({
  key,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
})

describe('matches', () => {
  it('a capital letter is its own key, shift and all', () => {
    expect(matches('N', k('N', { shiftKey: true }))).toBe(true)
    expect(matches('N', k('n'))).toBe(false)
    expect(matches('n', k('N', { shiftKey: true }))).toBe(false)
  })
  it('Shift+ written out', () => {
    expect(matches('Shift+H', k('H', { shiftKey: true }))).toBe(true)
    expect(matches('Shift+H', k('h'))).toBe(false)
    expect(matches('Shift+Tab', k('Tab', { shiftKey: true }))).toBe(true)
    expect(matches('Tab', k('Tab', { shiftKey: true }))).toBe(false)
    expect(matches('Shift+F10', k('F10', { shiftKey: true }))).toBe(true)
  })
  it('arrows by their glyph, with Alt', () => {
    expect(matches('Alt+↑', k('ArrowUp', { altKey: true }))).toBe(true)
    expect(matches('Alt+↑', k('ArrowUp'))).toBe(false)
    expect(matches('↑', k('ArrowUp', { altKey: true }))).toBe(false)
    expect(matches('↓', k('ArrowDown'))).toBe(true)
    expect(matches('←', k('ArrowLeft'))).toBe(true)
    expect(matches('→', k('ArrowRight'))).toBe(true)
  })
  it('Ctrl is Ctrl or Cmd', () => {
    expect(matches('Ctrl+Z', k('z', { ctrlKey: true }))).toBe(true)
    expect(matches('Ctrl+Z', k('z', { metaKey: true }))).toBe(true)
    expect(matches('Ctrl+Z', k('Z', { ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(matches('Ctrl+Shift+Z', k('Z', { ctrlKey: true, shiftKey: true }))).toBe(true)
    expect(matches('Ctrl+Z', k('z'))).toBe(false)
    expect(matches('Ctrl+K', k('k', { metaKey: true }))).toBe(true)
  })
  it('a single key does not fire with Ctrl, Alt or Cmd', () => {
    expect(matches('d', k('d', { ctrlKey: true }))).toBe(false)
    expect(matches('d', k('d', { altKey: true }))).toBe(false)
    expect(matches('d', k('d', { metaKey: true }))).toBe(false)
    expect(matches('d', k('d'))).toBe(true)
  })
  it('shifted symbols need no Shift+', () => {
    expect(matches('+', k('+', { shiftKey: true }))).toBe(true)
    expect(matches('!', k('!', { shiftKey: true }))).toBe(true)
    expect(matches('?', k('?', { shiftKey: true }))).toBe(true)
    expect(matches(':', k(':', { shiftKey: true }))).toBe(true)
  })
  it('named keys', () => {
    expect(matches('Space', k(' '))).toBe(true)
    expect(matches('Esc', k('Escape'))).toBe(true)
    expect(matches('Enter', k('Enter'))).toBe(true)
    expect(matches('F2', k('F2'))).toBe(true)
    expect(matches('Delete', k('Delete'))).toBe(true)
    expect(matches('Backspace', k('Backspace'))).toBe(true)
    expect(matches('ContextMenu', k('ContextMenu'))).toBe(true)
    expect(matches('Home', k('Home'))).toBe(true)
    expect(matches('Enter', k('Enter', { shiftKey: true }))).toBe(false)
  })
})

describe('CapsLock never flips a key', () => {
  it('a letter is cased by Shift alone', () => {
    // CapsLock on, no Shift: the browser says `D`, the key is still `d`.
    expect(matches('d', k('D'))).toBe(true)
    expect(matches('D', k('D'))).toBe(false)
    expect(matches('c', k('C'))).toBe(true)
    expect(matches('C', k('C'))).toBe(false)
    // CapsLock on, with Shift: the browser says `d`, the key is `D`.
    expect(matches('D', k('d', { shiftKey: true }))).toBe(true)
    expect(matches('d', k('d', { shiftKey: true }))).toBe(false)
    expect(typed(k('G'))).toBe('g')
    expect(typed(k('g', { shiftKey: true }))).toBe('G')
  })
  it('keys that are not letters are as typed', () => {
    expect(typed(k('+', { shiftKey: true }))).toBe('+')
    expect(matches('+', k('+', { shiftKey: true }))).toBe(true)
    expect(matches('!', k('!', { shiftKey: true }))).toBe(true)
    expect(matches('?', k('?', { shiftKey: true }))).toBe(true)
  })
})
