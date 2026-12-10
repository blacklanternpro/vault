import { describe, expect, it } from 'vitest'
import { NOT_A_DATE } from './dates'
import { parseCapture } from './capture'

const now = new Date('2026-12-10T22:00:00')

describe('parseCapture', () => {
  it('reads name, due, urgent and next action', () => {
    expect(parseCapture('NAV RESTRUCTURE !fri ^urgent > call marty', now)).toEqual({
      ok: true, title: 'NAV RESTRUCTURE', due: '2026-12-11', urgent: true, next: 'call marty',
    })
  })

  it('reads ^urgent in any case', () => {
    expect(parseCapture('hero ^URGENT', now)).toEqual({ ok: true, title: 'hero', urgent: true })
    expect(parseCapture('hero ^Urgent', now)).toEqual({ ok: true, title: 'hero', urgent: true })
  })

  it('takes a bare ^ as urgent, with sigils in any order', () => {
    expect(parseCapture('hero ^ !tmrw', now)).toEqual({ ok: true, title: 'hero', due: '2026-12-11', urgent: true })
  })

  it('leaves a plain name alone', () => {
    expect(parseCapture('plain name', now)).toEqual({ ok: true, title: 'plain name' })
  })

  it('rejects a bad date word', () => {
    expect(parseCapture('x !5/12', now)).toEqual({ ok: false, error: NOT_A_DATE })
  })

  it('needs a name', () => {
    expect(parseCapture('!fri', now)).toEqual({ ok: false, error: 'needs a name.' })
    expect(parseCapture('   ', now)).toEqual({ ok: false, error: 'needs a name.' })
  })

  it('counts a sigil only at the start of a word', () => {
    expect(parseCapture('C++ notes', now)).toEqual({ ok: true, title: 'C++ notes' })
    expect(parseCapture('a>b wow!', now)).toEqual({ ok: true, title: 'a>b wow!' })
    expect(parseCapture('x ^later', now)).toEqual({ ok: true, title: 'x ^later' })
  })

  it('takes everything after the first standalone > as the next action, sigils included', () => {
    expect(parseCapture('x > do !fri > then ^', now)).toEqual({ ok: true, title: 'x', next: 'do !fri > then ^' })
  })

  it('drops an empty next action', () => {
    expect(parseCapture('x >', now)).toEqual({ ok: true, title: 'x' })
  })
})
