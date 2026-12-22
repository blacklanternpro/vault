import { describe, expect, it } from 'vitest'
import type { OnlineStatus } from '../session/useOnline'
import { ago, CLAUDE_LINES, lockedWord, onlineValue, TEST_LINE } from './onlineWords'

const NOW = new Date(2026, 11, 22, 21, 30).getTime()
const said = (status: OnlineStatus, waiting = 3, savedAt: number | null = NOW - 16 * 60_000) => onlineValue({ status, savedAt, waiting: () => waiting }, NOW)

describe('the online state in words', () => {
  it('says when it last saved, with the day when it was another', () => {
    expect(said('on')).toBe('on · saved 21:14')
    expect(said('on', 0, new Date(2026, 10, 14, 21, 4).getTime())).toBe('on · saved 21:04 14 Nov')
    expect(said('on', 0, null)).toBe('on')
  })
  it('counts what waits, and each trouble has words of its own', () => {
    expect([said('offline'), said('offline', 1), said('offline', 0)]).toEqual(['offline · 3 changes waiting', 'offline · 1 change waiting', 'offline · nothing waiting'])
    const all: OnlineStatus[] = ['off', 'connecting', 'choose', 'auth', 'lost', 'damaged', 'big', 'old-page', 'new-page', 'offline', 'away', 'not-set-up']
    expect(new Set(all.map((s) => said(s))).size).toBe(all.length)
  })
  it('a lock is in minutes, how long ago in the unit that fits', () => {
    expect([lockedWord(900), lockedWord(60), lockedWord(7200)]).toEqual(['too many wrong. locked for 15 min.', 'too many wrong. locked for 1 min.', 'too many wrong. locked for 2 hours.'])
    expect([ago(NOW - 5000, NOW), ago(NOW - 4 * 60_000, NOW), ago(NOW - 60_000, NOW)]).toEqual(['just now', '4 minutes ago', '1 minute ago'])
  })
  it('what a sweep brings waits for a yes; what Jake asks for in a chat does not', () => {
    for (const l of CLAUDE_LINES) expect(l.text.includes('agreed: false'), l.id).toBe(l.id !== 'project')
    expect(TEST_LINE).toMatch(/^Vault it/)
  })
})
