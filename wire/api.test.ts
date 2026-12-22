import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DOC_SCHEMA, sanitizeDoc } from '../src/model/doc'
import type { Doc } from '../src/model/types'
import { serve } from './api'
import { deriveKeys } from './auth'
import { AUTH_PATH, listSignIns, redeemCode } from './authState'
import type { Wire } from './env'
import { BOARD_PATH, MAX_BOARD_BYTES, MemoryStore, putBoard, readBoard, updateBoard } from './store'

const ORIGIN = 'https://vault.example'
const PASS = 'a long test passphrase'
const T0 = Date.parse('2026-12-22T10:05:00Z')
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const doc = (...titles: string[]): Doc => sanitizeDoc({ nodes: titles.map((title, i) => ({ id: i + 1, title, status: 'none', parent: null })), notes: [], events: [] })

let store: MemoryStore
let now: number
let wire: Wire
let cookie: string
let logged: ReturnType<typeof vi.spyOn>

type Fn = Parameters<typeof serve>[0]
type Ask = { method?: string; body?: unknown; headers?: Record<string, string>; as?: Wire | null }
/** Calls a function the way Vercel does after its rewrites, from VAULT's own page, signed in. */
const call = (fn: Fn, query = '', { method = 'GET', body, headers = {}, as = wire }: Ask = {}) =>
  serve(fn, new Request(`${ORIGIN}/api/${fn}${query}`, { method, headers: { Cookie: cookie, ...(method === 'GET' ? {} : { Origin: ORIGIN }), ...headers }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }), as)
const put = (base: unknown, d: unknown, more: Record<string, unknown> = {}) => call('board', '', { method: 'PUT', body: { base, doc: d, schema: DOC_SCHEMA, ...more } })
const signIn = async () => (await call('session', '', { method: 'POST', body: { passphrase: PASS } })).headers.get('set-cookie')!.split(';')[0]
async function answer(res: Response | Promise<Response>) {
  const r = await res
  return { status: r.status, body: (await r.json()) as Record<string, any> }
}

beforeEach(async () => {
  logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  store = new MemoryStore()
  now = T0
  wire = { origin: ORIGIN, passphrase: PASS, keys: deriveKeys('test-secret-test-secret-test-secret-0123'), store, now: () => now }
  cookie = ''
  cookie = await signIn()
})
afterEach(() => {
  store.before = null
  vi.restoreAllMocks()
})

const EVERY: [Fn, string, string, unknown?][] = [
  ['board', '', 'GET'],
  ['board', '', 'PUT', { base: 0, doc: doc('x'), schema: DOC_SCHEMA }],
  ['history', '', 'GET'],
  ['history', '?id=x', 'GET'],
  ['history', '?op=restore', 'POST', { id: 'x' }],
  ['session', '?op=signins', 'GET'],
  ['session', '?op=signins&id=x', 'DELETE'],
  ['session', '?op=unlock', 'POST'],
]

describe.each(EVERY)('/api/%s%s %s', (fn, query, method, body) => {
  it('says only `not set up` when it is not', async () => {
    const res = await call(fn, query, { method, body, as: null })
    expect([res.status, await res.text()]).toEqual([503, 'not set up'])
  })
  it('needs the cookie, and a cookie whose sign-in still stands', async () => {
    const before = new Map(store.files)
    expect((await call(fn, query, { method, body, headers: { Cookie: '' } })).status).toBe(401)
    expect(store.files).toEqual(before)
    store.files.delete(AUTH_PATH)
    expect((await call(fn, query, { method, body })).status).toBe(401)
  })
  it('refuses a write from anywhere but here', async () => {
    if (method === 'GET') return
    const before = new Map(store.files)
    for (const Origin of ['https://evil.example', 'null', '', 'http://vault.example']) expect((await call(fn, query, { method, body, headers: { Origin } })).status, Origin).toBe(403)
    expect(store.files).toEqual(before)
  })
  it('is never kept by a cache, and says nothing about a store that is down', async () => {
    store.before = () => {
      throw new Error('blob secret-token is down')
    }
    const res = await call(fn, query, { method, body })
    expect(res.status).toBe(503)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.text()).toBe('{"error":"unavailable"}')
    store.before = (_op, path) => {
      if (path !== AUTH_PATH) throw new Error('blob secret-token is down')
    }
    const later = await call(fn, query, { method, body })
    expect(await later.text() + JSON.stringify(logged.mock.calls)).not.toContain('secret-token')
    expect(later.headers.get('cache-control')).toBe('no-store')
  })
  it('takes no other method', async () => {
    const res = await call(fn, query, { method: 'PATCH', body: '{}' })
    expect(res.status).toBe(405)
    expect(res.headers.get('allow')).toContain(method)
  })
})

describe('the board', () => {
  it('starts empty, takes a copy, and gives it back', async () => {
    expect(await answer(call('board'))).toEqual({ status: 200, body: { rev: 0, savedAt: 0, doc: doc(), restored: 0, schema: DOC_SCHEMA } })
    expect(await answer(put(0, doc('a')))).toEqual({ status: 200, body: { rev: 1 } })
    expect((await answer(call('board', '?base=1'))).body).toEqual({ rev: 1, savedAt: T0, doc: doc('a'), restored: 0, schema: DOC_SCHEMA })
  })
  it('hands back the current copy when it has moved on, and changes nothing', async () => {
    await put(0, doc('real'))
    await updateBoard(store, () => ({ doc: doc('real', 'claude'), result: null }), now)
    for (const base of [0, 1]) {
      expect(await answer(put(base, doc('demo')))).toMatchObject({ status: 409, body: { rev: 2, savedAt: T0, doc: doc('real', 'claude'), schema: DOC_SCHEMA } })
    }
    expect((await readBoard(store)).rev).toBe(2)
  })
  it('says a lost board is lost, with the newest copy, to whoever asks', async () => {
    await put(0, doc('one'))
    now += HOUR
    await put(1, doc('two'))
    await store.remove(BOARD_PATH)
    const [{ id }] = (await answer(call('history'))).body.copies
    const lost = { status: 410, body: { error: 'the online board is missing', newest: { id, savedAt: T0, rev: 1 } } }
    for (const res of [call('board'), call('board', '?base=2'), put(0, doc('demo')), put(2, doc('two'))]) expect(await answer(res)).toEqual(lost)
    expect(store.files.has(BOARD_PATH)).toBe(false)
  })
  it('says a board lost before it had a copy is lost, to a browser that knew it', async () => {
    const lost = { status: 410, body: { error: 'the online board is missing', newest: null } }
    expect(await answer(call('board', '?base=3'))).toEqual(lost)
    expect(await answer(put(3, doc('a')))).toEqual(lost)
    expect((await call('board')).status).toBe(200)
  })
  it('says a damaged board is damaged', async () => {
    store.force(BOARD_PATH, '{"rev":3, "secret')
    const res = await answer(call('board'))
    expect(res).toEqual({ status: 410, body: { error: 'the online board is damaged', newest: null } })
    expect((await put(0, doc('a'))).status).toBe(410)
  })
  it('refuses a page on another schema, in plain words', async () => {
    for (const schema of [DOC_SCHEMA - 1, undefined, String(DOC_SCHEMA)]) expect(await answer(put(0, doc('a'), { schema }))).toEqual({ status: 422, body: { error: 'this page is older than the online board. reload it' } })
    expect((await put(0, doc('a'), { schema: DOC_SCHEMA + 1 })).status).toBe(422)
    expect(store.files.has(BOARD_PATH)).toBe(false)
  })
  it('refuses what is not a board, or names no rev', async () => {
    await put(0, doc('real'))
    const bodies: [unknown, unknown][] = [[1, null], [1, {}], [1, []], [1, 'x'], [1, { nodes: [], notes: [] }], [1, { nodes: {}, notes: [], events: [] }], [undefined, doc()], ['1', doc()], [-1, doc()], [1.5, doc()], [2 ** 52, doc()]]
    for (const [base, d] of bodies) expect((await put(base, d)).status, JSON.stringify([base, d])).toBe(400)
    for (const body of ['', 'null', '5', '{"doc":"hunter2']) {
      const res = await answer(call('board', '', { method: 'PUT', body }))
      expect(res).toEqual({ status: 400, body: { error: 'not JSON' } })
    }
    for (const base of ['x', '-1', '1e9', '']) expect((await call('board', `?base=${base}`)).status, base).toBe(400)
    expect((await readBoard(store)).rev).toBe(1)
  })
  it('stops reading a body at 4 MB, whatever length it claims, and never parses it', async () => {
    const parse = vi.spyOn(JSON, 'parse')
    const big = await call('board', '', { method: 'PUT', body: 'x'.repeat(MAX_BOARD_BYTES + 1), headers: { 'Content-Length': '10' } })
    expect(await answer(big)).toEqual({ status: 413, body: { error: 'the board is over 4 MB' } })
    expect(parse.mock.calls.every(([t]) => t.length < 10_000)).toBe(true)
    let pulled = 0
    const endless = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1024 * 1024).fill(++pulled)) })
    const res = await serve('board', new Request(`${ORIGIN}/api/board`, { method: 'PUT', headers: { Cookie: cookie, Origin: ORIGIN }, body: endless, duplex: 'half' } as RequestInit), wire)
    expect(res.status).toBe(413)
    expect(pulled).toBeLessThan(8)
  })
  it('takes a board just under 4 MB, and refuses one that would not fit once stored', async () => {
    const sized = (left: number) => {
      const body = { base: 0, schema: DOC_SCHEMA, doc: { ...doc('a'), notes: [{ id: 'n', date: '09.09.26', text: '' }] } }
      body.doc.notes[0].text = 'x'.repeat(MAX_BOARD_BYTES - left - JSON.stringify(body).length)
      return call('board', '', { method: 'PUT', body })
    }
    expect((await sized(0)).status).toBe(413)
    expect((await sized(1000)).status).toBe(200)
  })
  it('keeps the browser signed in as it is used, on every answer', async () => {
    now += 2 * DAY
    expect((await call('board')).headers.get('set-cookie')).toMatch(/^__Host-vault=\w/)
    expect((await call('board', '?base=9')).headers.get('set-cookie')).toMatch(/^__Host-vault=\w/)
  })
})

describe('history and restore', () => {
  const restore = (body: unknown) => answer(call('history', '?op=restore', { method: 'POST', body }))
  beforeEach(async () => {
    await putBoard(store, doc('one'), 0, T0)
    await putBoard(store, doc('two'), 1, T0 + HOUR)
    now = T0 + 2 * HOUR
    await put(2, doc('three'))
  })
  const copies = async () => (await answer(call('history'))).body.copies as { id: string; rev: number; savedAt: number }[]

  it('lists the copies newest first, by id and not by path, and opens one', async () => {
    const all = await copies()
    expect(all).toEqual([{ id: '2026-12-22T11-05-00.000Z-2', savedAt: T0 + HOUR, rev: 2 }, { id: '2026-12-22T10-05-00.000Z-1', savedAt: T0, rev: 1 }])
    expect(await answer(call('history', `?id=${all[1].id}`))).toEqual({ status: 200, body: { rev: 1, savedAt: T0, doc: doc('one'), restored: 0, schema: DOC_SCHEMA } })
  })
  it('opens nothing that is not in the list', async () => {
    for (const id of ['../board', '../auth', 'vault/auth.json', '%2e%2e%2fauth', 'x']) {
      expect((await call('history', `?id=${encodeURIComponent(id)}`)).status, id).toBe(404)
      expect((await restore({ id })).status, id).toBe(404)
    }
    for (const body of [{}, { id: 5 }, { id: ['x'] }]) expect((await restore(body)).status).toBe(404)
    expect((await restore('nope')).status).toBe(400)
    expect((await restore({ id: 'x', base: 2 ** 52 })).status).toBe(400)
  })
  it('puts a copy back as the newest board', async () => {
    const id = (await copies())[1].id
    expect(await restore({ id, base: 3 })).toEqual({ status: 200, body: { rev: 4, savedAt: now, doc: doc('one'), restored: 4, schema: DOC_SCHEMA } })
    expect((await copies())[0].rev).toBe(3)
    expect((await put(4, doc('one', 'more'))).status).toBe(200)
    // Still told after later saves: a device that slept through both must know.
    expect((await answer(call('board', '?base=3'))).body).toMatchObject({ rev: 5, restored: 4 })
  })
  it('is the way back from a lost board: past what the browser held', async () => {
    const id = (await copies())[0].id
    await store.remove(BOARD_PATH)
    const { body } = await restore({ id, base: 3 })
    expect(body.rev).toBeGreaterThan(3)
    expect(await answer(call('board', '?base=3'))).toMatchObject({ status: 200, body: { rev: body.rev, doc: doc('two') } })
  })
  it('says when the copy itself is damaged', async () => {
    const id = (await copies())[0].id
    store.force(`vault/history/${id}.json`, '{')
    const damaged = { status: 422, body: { error: 'that copy is damaged' } }
    expect(await restore({ id, base: 3 })).toEqual(damaged)
    expect(await answer(call('history', `?id=${id}`))).toEqual(damaged)
  })
})

describe('sign-ins', () => {
  const list = async () => (await answer(call('session', '?op=signins'))).body
  it('lists them, and which one is asking', async () => {
    now += 1000
    await signIn()
    const { signIns, lockedUntil } = await list()
    expect(signIns.map((x: { here: boolean }) => x.here)).toEqual([false, true])
    expect(Object.keys(signIns[0]).sort()).toEqual(['claude', 'createdAt', 'here', 'id', 'label', 'lastUsed'])
    expect(lockedUntil).toBe(0)
  })
  it('tells a connector from a browser, and when Claude last changed the board', async () => {
    await redeemCode(store, { jti: 'j', v: 1, label: 'Claude (claude.ai)' }, now + 1)
    expect((await list()).signIns.map((x: { claude: boolean }) => x.claude)).toEqual([true, false])
    expect((await list()).claudeAt).toBeNull()
    await updateBoard(store, () => ({ doc: doc('his'), result: null }), T0 + 5)
    await put(1, doc('his', 'mine'))
    expect((await list()).claudeAt).toBe(T0 + 5)
    // A change that changes nothing is not one.
    await updateBoard(store, (d) => ({ doc: d, result: null }), T0 + 9)
    expect((await list()).claudeAt).toBe(T0 + 5)
    store.force(BOARD_PATH, '{')
    expect(await list()).toMatchObject({ claudeAt: null, signIns: [{ claude: true }, { claude: false }] })
  })
  it('ends one; its own takes the cookie away too', async () => {
    now += 1000
    const other = await signIn()
    const [theirs, mine] = (await list()).signIns
    const end = (id: string) => call('session', `?op=signins&id=${id}`, { method: 'DELETE' })
    const res = await end(theirs.id)
    expect([res.status, res.headers.get('set-cookie')]).toEqual([200, null])
    expect((await call('board', '', { headers: { Cookie: other } })).status).toBe(401)
    expect((await end(theirs.id)).status).toBe(404)
    now += 2 * DAY
    expect((await end(mine.id)).headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await call('board')).status).toBe(401)
  })
  it('lifts a lock a stranger made, and only for someone signed in', async () => {
    const guess = (passphrase: string) => call('session', '', { method: 'POST', body: { passphrase }, headers: { Cookie: '' } })
    for (let i = 0; i < 5; i++) await guess('wrong')
    expect((await guess(PASS)).status).toBe(429)
    expect((await list()).lockedUntil).toBe(now + 15 * 60_000)
    expect((await call('session', '?op=unlock', { method: 'POST', headers: { Cookie: '' } })).status).toBe(401)
    expect((await call('session', '?op=unlock', { method: 'POST' })).status).toBe(200)
    expect((await guess(PASS)).status).toBe(200)
    expect(await listSignIns(store, now)).toHaveLength(2)
  })
})
