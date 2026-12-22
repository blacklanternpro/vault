import { beforeEach, describe, expect, it, vi } from 'vitest'
import { passphraseMatches } from './auth'
import { AUTH_PATH, AuthStateError, endEverySignIn, endSignIn, isSignedIn, liftLock, listSignIns, lockedUntil, redeemCode, rotateRefresh, startSession, touchSignIn, tryPassphrase } from './authState'
import { ConflictError, MemoryStore } from './store'

const PASS = 'a long test passphrase'
const T0 = Date.parse('2026-12-22T10:00:00Z')
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR

let s: MemoryStore
beforeEach(() => {
  s = new MemoryStore()
})

const guess = (now = T0, given = 'wrong') => tryPassphrase(s, given, PASS, now)
async function guesses(n: number, now = T0) {
  let last
  for (let i = 0; i < n; i++) last = await guess(now)
  return last
}
const code = (jti = 'c1', v = 1) => ({ jti, v, label: 'Claude' })
const stored = () => JSON.parse(s.files.get(AUTH_PATH)!.text)

/** Lets every caller read before any of them writes, then shuffles who goes next. */
function interleave(store: MemoryStore, callers: number) {
  let waiting: (() => void)[] | null = []
  let seed = 7
  store.before = (op) => {
    if (op === 'write' && waiting) {
      const gate = waiting
      return new Promise<void>((go) => {
        gate.push(go)
        if (gate.length === callers) {
          waiting = null
          for (const g of gate) g()
        }
      })
    }
    seed = (seed * 48271) % 2147483647
    return new Promise((go) => setTimeout(go, seed % 4))
  }
}

describe('the passphrase', () => {
  it('lets the right one in and wipes the count', async () => {
    await guesses(4)
    expect(await guess(T0, PASS)).toEqual({ ok: true, version: 1 })
    expect(stored().failed).toEqual({ at: [], locks: 0, until: 0 })
    await guesses(4)
    expect(await guess(T0, PASS)).toMatchObject({ ok: true })
  })
  it('writes the attempt down before it compares', async () => {
    const seen: number[] = []
    const matches = (a: string, b: string) => {
      seen.push(stored().failed.at.length)
      return passphraseMatches(a, b)
    }
    await tryPassphrase(s, 'wrong', PASS, T0, matches)
    await tryPassphrase(s, PASS, PASS, T0, matches)
    expect(seen).toEqual([1, 2])
  })
  it('locks at the fifth wrong one, and then the right one does not get in either', async () => {
    expect(await guesses(4)).toEqual({ ok: false, lockedFor: 0 })
    expect(await guess()).toEqual({ ok: false, lockedFor: 15 * MIN })
    const matches = vi.fn(passphraseMatches)
    expect(await tryPassphrase(s, PASS, PASS, T0 + 5 * MIN, matches)).toEqual({ ok: false, lockedFor: 10 * MIN })
    expect(matches).not.toHaveBeenCalled()
    expect(await guess(T0 + 15 * MIN, PASS)).toMatchObject({ ok: true })
  })
  it('lets the right one in on the fifth try', async () => {
    await guesses(4)
    expect(await guess(T0, PASS)).toMatchObject({ ok: true })
    expect(await guess(T0, PASS)).toMatchObject({ ok: true })
  })
  it('counts over a sliding fifteen minutes', async () => {
    await guesses(4)
    expect(await guess(T0 + 15 * MIN)).toEqual({ ok: false, lockedFor: 0 })
    expect(stored().failed.at).toEqual([T0 + 15 * MIN])
  })
  it('doubles the lock each time, up to a day, until the right one', async () => {
    let now = T0
    const locks: number[] = []
    for (let i = 0; i < 9; i++) {
      const last = await guesses(5, now)
      if (!last || last.ok) throw new Error('should be locked')
      locks.push(last.lockedFor / MIN)
      now += last.lockedFor
    }
    expect(locks).toEqual([15, 30, 60, 120, 240, 480, 960, 1440, 1440])
    expect(await guess(now, PASS)).toMatchObject({ ok: true })
    expect(await guesses(5, now)).toEqual({ ok: false, lockedFor: 15 * MIN })
  })
  it('compares at most five of fifty guesses that arrive together', async () => {
    interleave(s, 50)
    const matches = vi.fn(passphraseMatches)
    const done = await Promise.allSettled(Array.from({ length: 50 }, (_, i) => tryPassphrase(s, `wrong ${i}`, PASS, T0, matches)))
    expect(matches.mock.calls.length).toBeLessThanOrEqual(5)
    expect(matches.mock.calls.length).toBeGreaterThan(0)
    for (const d of done) {
      if (d.status === 'fulfilled') expect(d.value.ok).toBe(false)
      else expect(d.reason).toBeInstanceOf(AuthStateError)
    }
    s.before = null
    // Every comparison is on record: the lock stands, or the count is what was compared.
    const { failed } = stored()
    expect(failed.locks ? 5 : failed.at.length).toBe(matches.mock.calls.length)
  })
  it('the right one among forty-nine wrong ones is refused or let in, never miscounted', async () => {
    interleave(s, 50)
    const matches = vi.fn(passphraseMatches)
    await Promise.allSettled(Array.from({ length: 50 }, (_, i) => tryPassphrase(s, i === 49 ? PASS : 'wrong', PASS, T0, matches)))
    // A success wipes the count, so at most one more round of five can follow it.
    expect(matches.mock.calls.length).toBeLessThanOrEqual(10)
  })
  it('signed-in devices keep working through a lock', async () => {
    const mine = (await redeemCode(s, code(), T0))!
    await guesses(5)
    expect(await isSignedIn(s, mine)).toBe(true)
    expect(await rotateRefresh(s, mine, T0 + 1)).toEqual(expect.any(String))
  })
})

describe('when the state cannot be trusted, nobody gets in', () => {
  const everything: [string, () => Promise<unknown>][] = [
    ['a passphrase', () => guess(T0, PASS)],
    ['a code', () => redeemCode(s, code(), T0)],
    ['a refresh', () => rotateRefresh(s, { sid: 'x', rid: 'y', v: 1 }, T0)],
    ['a session', () => startSession(s, 1, 'x', T0)],
    ['a request', () => isSignedIn(s, { sid: 'x', v: 1 }, T0)],
    ['the list', () => listSignIns(s, T0)],
  ]
  it.each(everything)('%s, when the file cannot be read', async (_n, run) => {
    s.before = (op) => {
      if (op === 'read') throw new Error('blob is down')
    }
    await expect(run()).rejects.toThrow(AuthStateError)
  })
  it('the passphrase is not even compared when the attempt cannot be written', async () => {
    s.before = (op) => {
      if (op === 'write') throw new Error('blob is down')
    }
    const matches = vi.fn(passphraseMatches)
    await expect(tryPassphrase(s, PASS, PASS, T0, matches)).rejects.toThrow(AuthStateError)
    expect(matches).not.toHaveBeenCalled()
  })
  it('the right one is refused when the wipe after it cannot be written', async () => {
    let writes = 0
    s.before = (op) => {
      if (op === 'write' && ++writes > 1) throw new Error('blob is down')
    }
    await expect(guess(T0, PASS)).rejects.toThrow(AuthStateError)
  })
  it('gives up after a few lost races', async () => {
    await guess()
    let n = 0
    s.before = (op, path) => {
      if (op === 'write') s.force(path, s.files.get(path)!.text.replace(/"mark":"[^"]*"/, `"mark":"other${++n}"`))
    }
    await expect(guess()).rejects.toThrow('kept changing')
    expect(n).toBe(6)
  })
})

describe('a damaged file', () => {
  const PARKED = 'vault/auth-unreadable-'
  const parked = () => [...s.files.keys()].filter((p) => p.startsWith(PARKED))
  const good = { version: 1, mark: 'm', failed: { at: [], locks: 0, until: 0 }, codes: [], signIns: [] }
  const damaged: [string, string][] = [
    ['empty', ''],
    ['cut short', '{"version":1,"mark":"m","fai'],
    ['null', 'null'],
    ['a list', '[]'],
    ['without a count', JSON.stringify({ ...good, failed: undefined })],
    ['without a lock time', JSON.stringify({ ...good, failed: { at: [], locks: 0 } })],
    ['with half a sign-in', JSON.stringify({ ...good, signIns: [{ id: 'x' }] })],
    ['with a swapped token that has no time', JSON.stringify({ ...good, signIns: [{ id: 'x', label: 'x', createdAt: 1, lastUsed: 1, refresh: 'r', was: { id: 'q' } }] })],
    ['with codes that are no list', JSON.stringify({ ...good, codes: {} })],
  ]
  it.each(damaged)('%s: is put aside, and a new one starts locked for 15 minutes', async (_n, text) => {
    s.force(AUTH_PATH, text)
    const matches = vi.fn(passphraseMatches)
    expect(await tryPassphrase(s, PASS, PASS, T0, matches)).toEqual({ ok: false, lockedFor: 15 * MIN })
    expect(matches).not.toHaveBeenCalled()
    expect(parked()).toEqual([`${PARKED}2026-12-22T10-00-00.000Z.json`])
    expect(s.files.get(parked()[0])!.text).toBe(text || 'the file was empty')
    expect(await guess(T0 + 15 * MIN - 1, PASS)).toEqual({ ok: false, lockedFor: 1 })
    expect(await guess(T0 + 15 * MIN, PASS)).toMatchObject({ ok: true })
    expect(parked()).toHaveLength(1)
  })
  it('counts as a first lock, so the next one is longer', async () => {
    s.force(AUTH_PATH, '')
    await guess()
    expect(await guesses(5, T0 + 15 * MIN)).toEqual({ ok: false, lockedFor: 30 * MIN })
  })
  it('ends every sign-in, and a code already used stays used', async () => {
    const a = (await redeemCode(s, code(), T0))!
    const b = (await startSession(s, 1, 'x', T0))!
    s.force(AUTH_PATH, 'junk')
    expect(await isSignedIn(s, a, T0 + 1)).toBe(false)
    expect(await isSignedIn(s, b, T0 + 1)).toBe(false)
    expect(await rotateRefresh(s, a, T0 + 1)).toBeNull()
    expect(await touchSignIn(s, b, T0 + 1)).toBe(false)
    expect(await redeemCode(s, code(), T0 + 1)).toBeNull()
    expect(await listSignIns(s, T0 + 1)).toEqual([])
    expect(await guess(T0 + 1, PASS)).toEqual({ ok: false, lockedFor: 15 * MIN })
  })
  it('found by many at once, starts one new state', async () => {
    s.force(AUTH_PATH, 'junk')
    interleave(s, 8)
    const matches = vi.fn(passphraseMatches)
    const all = await Promise.all(Array.from({ length: 8 }, (_, i) => tryPassphrase(s, PASS, PASS, T0 + i, matches)))
    s.before = null
    expect(matches).not.toHaveBeenCalled()
    expect(all.every((a) => !a.ok && a.lockedFor > 14 * MIN)).toBe(true)
    expect(stored().failed).toMatchObject({ at: [], locks: 1 })
    expect(parked().length).toBeGreaterThan(0)
    for (const p of parked()) expect(s.files.get(p)!.text).toBe('junk')
  })
  it('does not undo what another instance has done since it started over', async () => {
    s.force(AUTH_PATH, 'junk')
    let raced = false
    s.before = async (op, path) => {
      if (raced || op !== 'write' || path !== AUTH_PATH) return
      raced = true
      await guess(T0)
      await guess(T0 + 15 * MIN, PASS)
      expect(await startSession(s, stored().version, 'theirs', T0 + 15 * MIN)).not.toBeNull()
    }
    await isSignedIn(s, { sid: 'x', v: 1 }, T0)
    expect((await listSignIns(s)).map((x) => x.label)).toEqual(['theirs'])
  })
  it('is left alone, and nobody gets in, when it cannot be put aside', async () => {
    s.force(AUTH_PATH, 'private words')
    s.before = (op, path) => {
      if (op === 'write' && path.startsWith(PARKED)) throw new Error('blob is down')
    }
    await expect(guess(T0, PASS)).rejects.toThrow(/^the sign-in state could not be read$/)
    expect(s.files.get(AUTH_PATH)!.text).toBe('private words')
  })
  it('is put aside once, however often the new one cannot be written', async () => {
    s.force(AUTH_PATH, 'junk')
    s.before = (op, path) => {
      if (op === 'write' && path === AUTH_PATH) throw new Error('blob is down')
    }
    for (let i = 0; i < 5; i++) await expect(guess(T0 + i, PASS)).rejects.toThrow(AuthStateError)
    expect(parked()).toHaveLength(1)
  })
  it('is one that reads damaged twice: a single bad answer ends nothing', async () => {
    const a = (await startSession(s, 1, 'x', T0))!
    const read = s.read.bind(s)
    s.read = async (path) => {
      s.read = read
      const got = (await read(path))!
      return { ...got, text: got.text.slice(0, 20) }
    }
    expect(await isSignedIn(s, a, T0)).toBe(true)
    expect(parked()).toEqual([])
  })
})

describe('codes', () => {
  it('start a sign-in once', async () => {
    const held = await redeemCode(s, code(), T0)
    expect(held).toMatchObject({ v: 1 })
    expect(await listSignIns(s)).toEqual([{ id: held!.sid, label: 'Claude', claude: true, createdAt: T0, lastUsed: T0 }])
    expect(await redeemCode(s, code(), T0 + 1)).toBeNull()
    expect(await listSignIns(s)).toHaveLength(1)
  })
  it('start one sign-in when twenty use the same one together', async () => {
    interleave(s, 20)
    const done = await Promise.allSettled(Array.from({ length: 20 }, () => redeemCode(s, code(), T0)))
    expect(done.filter((d) => d.status === 'fulfilled' && d.value)).toHaveLength(1)
    s.before = null
    expect(await listSignIns(s)).toHaveLength(1)
  })
  it('are remembered longer than they live, then forgotten', async () => {
    await redeemCode(s, code('old'), T0)
    await redeemCode(s, code('new'), T0 + 14 * MIN)
    expect(stored().codes.map((c: { id: string }) => c.id)).toEqual(['old', 'new'])
    await redeemCode(s, code('newer'), T0 + 16 * MIN)
    expect(stored().codes.map((c: { id: string }) => c.id)).toEqual(['new', 'newer'])
  })
  it('do nothing once every sign-in has been ended', async () => {
    await endEverySignIn(s, T0)
    expect(await redeemCode(s, code('c1', 1), T0)).toBeNull()
    expect(await redeemCode(s, code('c1', 2), T0)).toMatchObject({ v: 2 })
  })
})

describe('refresh tokens', () => {
  it('rotate, noting the use', async () => {
    const a = (await redeemCode(s, code(), T0))!
    const next = (await rotateRefresh(s, a, T0 + HOUR))!
    expect(next).not.toBe(a.rid)
    expect((await listSignIns(s))[0].lastUsed).toBe(T0 + HOUR)
    expect(await rotateRefresh(s, { ...a, rid: next }, T0 + 2 * HOUR)).toEqual(expect.any(String))
  })
  it('end the whole sign-in when one is used twice, and only that one', async () => {
    const a = (await redeemCode(s, code('c1'), T0))!
    const b = (await redeemCode(s, code('c2'), T0))!
    const next = (await rotateRefresh(s, a, T0))!
    expect(await rotateRefresh(s, a, T0 + MIN + 1)).toBeNull()
    expect(await isSignedIn(s, a)).toBe(false)
    expect(await rotateRefresh(s, { ...a, rid: next }, T0 + MIN + 2)).toBeNull()
    expect(await isSignedIn(s, b)).toBe(true)
  })
  it('may be sent again within a minute by a phone that lost the answer, and get the same one', async () => {
    const a = (await redeemCode(s, code(), T0))!
    const next = (await rotateRefresh(s, a, T0))!
    const file = s.files.get(AUTH_PATH)!.text
    expect(await rotateRefresh(s, a, T0 + 1)).toBe(next)
    expect(await rotateRefresh(s, a, T0 + MIN)).toBe(next)
    // Asking again wrote nothing, so it cannot stretch its own minute.
    expect(s.files.get(AUTH_PATH)!.text).toBe(file)
    expect(await rotateRefresh(s, { ...a, rid: next }, T0 + 2 * MIN)).toEqual(expect.any(String))
  })
  it('older than the last one end the sign-in, however soon', async () => {
    const a = (await redeemCode(s, code(), T0))!
    const second = (await rotateRefresh(s, a, T0))!
    await rotateRefresh(s, { ...a, rid: second }, T0 + 1)
    expect(await rotateRefresh(s, a, T0 + 2)).toBeNull()
    expect(await isSignedIn(s, a)).toBe(false)
  })
  it('sent again after the sign-in was ended get nothing', async () => {
    const a = (await redeemCode(s, code('c1'), T0))!
    const b = (await redeemCode(s, code('c2'), T0))!
    await rotateRefresh(s, a, T0)
    await rotateRefresh(s, b, T0)
    await endSignIn(s, a.sid, T0)
    expect(await rotateRefresh(s, a, T0 + 1)).toBeNull()
    await endEverySignIn(s, T0)
    expect(await rotateRefresh(s, b, T0 + 1)).toBeNull()
  })
  it('sent to several instances at the same moment rotate once, and all get that one', async () => {
    const a = (await redeemCode(s, code(), T0))!
    interleave(s, 5)
    const all = await Promise.all(Array.from({ length: 5 }, () => rotateRefresh(s, a, T0 + 1)))
    s.before = null
    expect(new Set(all)).toEqual(new Set([stored().signIns[0].refresh]))
    expect(await rotateRefresh(s, { ...a, rid: all[0]! }, T0 + HOUR)).toEqual(expect.any(String))
  })
  it('do not mistake a write whose answer was lost for a second use', async () => {
    const a = (await redeemCode(s, code(), T0))!
    const write = s.write.bind(s)
    s.write = async (...args) => {
      await write(...args)
      s.write = write
      throw new ConflictError('refused on the retry')
    }
    const next = (await rotateRefresh(s, a, T0 + 1))!
    expect(next).toEqual(expect.any(String))
    expect(await rotateRefresh(s, { ...a, rid: next }, T0 + 2)).toEqual(expect.any(String))
  })
})

/** The next write lands, its answer is lost, and a stranger's guess is written over it before anyone looks. */
function loseAnswer() {
  const write = s.write.bind(s)
  s.write = async (...args) => {
    await write(...args)
    s.write = write
    await guess()
    throw new ConflictError('refused on the retry')
  }
}

describe('a write that landed, was answered "refused", and was written over', () => {
  it('still redeems its code, once', async () => {
    loseAnswer()
    const held = (await redeemCode(s, code(), T0))!
    expect(await redeemCode(s, code(), T0)).toBeNull()
    expect(await listSignIns(s)).toHaveLength(1)
    expect(await rotateRefresh(s, held, T0 + HOUR)).toEqual(expect.any(String))
  })
  it('still rotates', async () => {
    const a = (await redeemCode(s, code(), T0))!
    loseAnswer()
    const next = (await rotateRefresh(s, a, T0))!
    expect(await rotateRefresh(s, { ...a, rid: next }, T0 + HOUR)).toEqual(expect.any(String))
  })
  it('starts one session, not two', async () => {
    loseAnswer()
    await startSession(s, 1, 'x', T0)
    expect(await listSignIns(s)).toHaveLength(1)
  })
})

describe('sign-ins', () => {
  it('list newest first, without what keeps them alive', async () => {
    const a = (await startSession(s, 1, 'Chrome on Windows', T0))!
    const b = (await redeemCode(s, code(), T0 + 1))!
    const all = await listSignIns(s)
    expect(all.map((x) => x.id)).toEqual([b.sid, a.sid])
    expect(Object.keys(all[0]).sort()).toEqual(['claude', 'createdAt', 'id', 'label', 'lastUsed'])
  })
  it('end one at a time', async () => {
    const a = (await startSession(s, 1, 'a', T0))!
    const b = (await startSession(s, 1, 'b', T0))!
    expect(await endSignIn(s, a.sid, T0)).toBe(true)
    expect(await endSignIn(s, a.sid, T0)).toBe(false)
    expect(await isSignedIn(s, a)).toBe(false)
    expect(await isSignedIn(s, b)).toBe(true)
  })
  it('end all at once, a passphrase just given included', async () => {
    const a = (await startSession(s, 1, 'a', T0))!
    const tried = await guess(T0, PASS)
    await endEverySignIn(s, T0)
    expect(await isSignedIn(s, a)).toBe(false)
    expect(await touchSignIn(s, a, T0)).toBe(false)
    expect(tried.ok && (await startSession(s, tried.version, 'late', T0))).toBeNull()
  })
  it('drop off after a month unused', async () => {
    const a = (await startSession(s, 1, 'idle', T0))!
    const b = (await startSession(s, 1, 'used', T0))!
    await touchSignIn(s, b, T0 + 20 * DAY)
    expect((await listSignIns(s)).map((x) => x.id)).toContain(a.sid)
    await touchSignIn(s, b, T0 + 31 * DAY)
    expect((await listSignIns(s)).map((x) => x.id)).toEqual([b.sid])
  })
})

describe('using a sign-in', () => {
  it('is noted once a day, however many requests come at once', async () => {
    const a = (await startSession(s, 1, 'pc', T0))!
    const writes = vi.fn()
    s.before = (op) => {
      if (op === 'write') writes()
      return new Promise((go) => setTimeout(go, op === 'write' ? 3 : 0))
    }
    expect(await touchSignIn(s, a, T0 + DAY - 1)).toBe(true)
    expect(writes).not.toHaveBeenCalled()
    const all = await Promise.all(Array.from({ length: 20 }, () => touchSignIn(s, a, T0 + DAY)))
    expect(all.every(Boolean)).toBe(true)
    s.before = null
    expect((await listSignIns(s, T0 + DAY))[0].lastUsed).toBe(T0 + DAY)
  })
})

describe('lifting the lock', () => {
  it('lets the right passphrase in at once, and starts the count and the doubling over', async () => {
    await guesses(5)
    await guesses(5, T0 + 15 * MIN)
    const later = T0 + 16 * MIN
    expect(await lockedUntil(s, later)).toBe(T0 + 45 * MIN)
    await liftLock(s, later)
    expect(await lockedUntil(s, later)).toBe(0)
    expect(await guesses(5, later)).toEqual({ ok: false, lockedFor: 15 * MIN })
    await liftLock(s, later)
    expect((await guess(later, PASS)).ok).toBe(true)
  })
  it('leaves the sign-ins alone, and writes nothing when there is nothing to lift', async () => {
    const a = (await startSession(s, 1, 'pc', T0))!
    const before = s.files.get(AUTH_PATH)
    await liftLock(s, T0)
    expect(s.files.get(AUTH_PATH)).toBe(before)
    await guesses(5)
    await liftLock(s, T0)
    expect(await isSignedIn(s, a, T0)).toBe(true)
  })
  it('an empty passphrase is refused and never counted', async () => {
    const matches = vi.fn(passphraseMatches)
    for (let i = 0; i < 9; i++) expect(await tryPassphrase(s, '', PASS, T0, matches)).toEqual({ ok: false, lockedFor: 0 })
    expect(s.files.size).toBe(0)
    expect(matches).not.toHaveBeenCalled()
  })
})
