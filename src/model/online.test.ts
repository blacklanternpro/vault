import { afterEach, describe, expect, it, vi } from 'vitest'
import { DOC_SCHEMA } from './doc'
import { OnlineError, onlineSession, onlineSignIn, pullOnline, pushOnline } from './online'

const doc = { nodes: [{ id: 1, title: 'harbour', status: 'none', parent: null }], notes: [], events: [] }
const answers = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
const kind = (job: Promise<unknown>) => job.then(() => 'fine', (e: OnlineError) => e.kind)
afterEach(() => vi.restoreAllMocks())

describe('what the online board answers', () => {
  it.each([
    [401, { error: 'not signed in' }, 'auth'],
    [410, { error: 'the online board is missing', newest: null }, 'lost'],
    [410, { error: 'the online board is damaged', newest: null }, 'damaged'],
    [413, { error: 'the board is over 4 MB' }, 'big'],
    [422, { error: 'this page is older than the online board. reload it' }, 'old-page'],
    [422, { error: 'this page is newer than the online board. try again in a minute' }, 'new-page'],
    [503, { error: 'unavailable' }, 'away'],
    [503, 'not set up', 'not-set-up'],
    [500, 'oops', 'away'],
    [200, '<!doctype html>', 'not-set-up'],
    [200, { rev: 3, savedAt: 1, doc, schema: DOC_SCHEMA + 1 }, 'old-page'],
    [200, { rev: 3, savedAt: 1, doc, schema: DOC_SCHEMA - 1 }, 'new-page'],
    [200, { rev: 3, savedAt: 1, doc: { nodes: 5 }, schema: DOC_SCHEMA }, 'away'],
    [200, { rev: 3, savedAt: 1, doc, schema: DOC_SCHEMA }, 'fine'],
  ])('%i %j is %s', async (status, body, want) => {
    answers(status, body)
    expect(await kind(pullOnline(2))).toBe(want)
  })
  it('no answer at all is offline; a lost board names the newest copy', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    expect(await kind(pullOnline())).toBe('offline')
    answers(410, { error: 'the online board is missing', newest: { id: 'x', savedAt: 5, rev: 2 } })
    expect(await pullOnline(3).catch((e: OnlineError) => e.newest)).toEqual({ id: 'x', savedAt: 5, rev: 2 })
  })
  it('a refused save hands back the board that is there; the rest of the errors are errors', async () => {
    answers(409, { error: 'the online board is newer', rev: 7, savedAt: 1, doc, restored: 6, schema: DOC_SCHEMA })
    expect(await pushOnline(doc as never, 3)).toMatchObject({ ok: false, conflict: true, rev: 7, board: { restored: 6 } })
    answers(413, { error: 'the board is over 4 MB' })
    expect(await kind(pushOnline(doc as never, 3))).toBe('big')
  })
  it('a site that serves pages where the functions should be has no online board; a wrong passphrase is no error', async () => {
    answers(200, '<!doctype html>')
    expect(await onlineSession()).toEqual({ setUp: false, signedIn: false })
    answers(401, { error: 'wrong passphrase' })
    expect(await onlineSignIn('x')).toEqual({ ok: false, lockedFor: 0 })
    answers(429, { error: 'locked', retryAfter: 900 })
    expect(await onlineSignIn('x')).toEqual({ ok: false, lockedFor: 900 })
  })
  it('the passphrase goes in the body, never in the address', async () => {
    const fetch = answers(200, { ok: true })
    await onlineSignIn('open sesame')
    expect(String(fetch.mock.calls[0][0])).toBe('/api/session')
    expect(fetch.mock.calls[0][1]!.body).toBe('{"passphrase":"open sesame"}')
  })
})
