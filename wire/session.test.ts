import { beforeEach, describe, expect, it } from 'vitest'
import { deriveKeys } from './auth'
import { AuthStateError, endEverySignIn, endSignIn, listSignIns } from './authState'
import type { Wire } from './env'
import { deviceLabel, fromHere, handleSession, readSession } from './session'
import { MemoryStore } from './store'

const ORIGIN = 'https://vault.example'
const PASS = 'a long test passphrase'
const T0 = Date.parse('2026-12-22T10:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

let store: MemoryStore
let now: number
let wire: Wire
beforeEach(() => {
  store = new MemoryStore()
  now = T0
  wire = { origin: ORIGIN, passphrase: PASS, keys: deriveKeys('test-secret-test-secret-test-secret-0123'), store, now: () => now }
})

const post = (body: string, headers: Record<string, string> = {}) => handleSession(new Request(`${ORIGIN}/api/session`, { method: 'POST', headers: { Origin: ORIGIN, 'User-Agent': UA, ...headers }, body }), wire)
const signIn = (passphrase = PASS) => post(JSON.stringify({ passphrase }))
const cookieOf = (setCookie: string | null) => setCookie!.split(';')[0]
const withCookie = (cookie: string) => new Request(`${ORIGIN}/api/board`, { headers: { Cookie: `other=1; ${cookie}` } })

describe('POST /api/session', () => {
  it('trades the passphrase for a cookie no script or other site can use', async () => {
    const res = await signIn()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    const [pair, ...attrs] = res.headers.get('set-cookie')!.split('; ')
    expect(pair).toMatch(/^__Host-vault=/)
    expect(attrs.sort()).toEqual(['HttpOnly', 'Max-Age=2592000', 'Path=/', 'SameSite=Strict', 'Secure'])
    expect(await listSignIns(store)).toMatchObject([{ label: 'Chrome on Windows', createdAt: T0 }])
  })
  it('says wrong four times, then locked, the right one included', async () => {
    for (let i = 0; i < 4; i++) {
      const res = await signIn('wrong')
      expect(res.status).toBe(401)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
    expect((await signIn('wrong')).status).toBe(429)
    const res = await signIn()
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('900')
    expect(res.headers.get('set-cookie')).toBeNull()
  })
  it('refuses another site, or no site, before it counts anything', async () => {
    for (const origin of ['https://evil.example', 'null', `${ORIGIN}.evil.example`, 'http://vault.example']) expect((await post(JSON.stringify({ passphrase: PASS }), { Origin: origin })).status, origin).toBe(403)
    const none = new Request(`${ORIGIN}/api/session`, { method: 'POST', body: JSON.stringify({ passphrase: PASS }) })
    expect((await handleSession(none, wire)).status).toBe(403)
    expect(store.files.size).toBe(0)
  })
  it('refuses a body that holds no passphrase without counting it', async () => {
    for (const body of ['', 'null', '{}', '{"passphrase":5}', '{"passphrase":""}', JSON.stringify({ passphrase: 'x'.repeat(5000) })]) expect((await post(body)).status, body.slice(0, 20)).toBe(400)
    expect(store.files.size).toBe(0)
  })
  it('takes POST only', async () => {
    expect((await handleSession(new Request(`${ORIGIN}/api/session`), wire)).status).toBe(405)
  })
  it('answers 503 when the state cannot be read or written', async () => {
    for (const broken of ['read', 'write']) {
      store.before = (op) => {
        if (op === broken) throw new Error('blob is down')
      }
      const res = await signIn()
      expect(res.status).toBe(503)
      expect(res.headers.get('set-cookie')).toBeNull()
      expect(await res.text()).not.toContain('blob')
    }
  })
})

describe('readSession', () => {
  it('knows the browser by its cookie', async () => {
    const cookie = cookieOf((await signIn()).headers.get('set-cookie'))
    const [{ id }] = await listSignIns(store)
    expect(await readSession(withCookie(cookie), wire)).toEqual({ id, setCookie: null })
    expect(await readSession(new Request(`${ORIGIN}/api/board`), wire)).toBeNull()
    expect(await readSession(withCookie(cookie.slice(0, -4) + 'AAAA'), wire)).toBeNull()
  })
  it('renews once a day, so a browser in use stays in and an idle one does not', async () => {
    let cookie = cookieOf((await signIn()).headers.get('set-cookie'))
    now = T0 + DAY - 1000
    expect((await readSession(withCookie(cookie), wire))!.setCookie).toBeNull()
    now = T0 + 29 * DAY
    const renewed = (await readSession(withCookie(cookie), wire))!.setCookie
    expect(renewed).toMatch(/^__Host-vault=.*HttpOnly; Secure; SameSite=Strict$/)
    expect((await listSignIns(store))[0].lastUsed).toBe(now)
    now = T0 + 31 * DAY
    expect(await readSession(withCookie(cookie), wire)).toBeNull()
    cookie = cookieOf(renewed)
    expect(await readSession(withCookie(cookie), wire)).not.toBeNull()
  })
  it('stops when its sign-in is ended, alone or with the rest', async () => {
    const a = cookieOf((await signIn()).headers.get('set-cookie'))
    now += 1000
    const b = cookieOf((await signIn()).headers.get('set-cookie'))
    await endSignIn(store, (await listSignIns(store))[1].id, now)
    expect(await readSession(withCookie(a), wire)).toBeNull()
    expect(await readSession(withCookie(b), wire)).not.toBeNull()
    await endEverySignIn(store, now)
    expect(await readSession(withCookie(b), wire)).toBeNull()
    now += 2 * DAY
    expect(await readSession(withCookie(b), wire)).toBeNull()
  })
  it('signs a browser out when the state was damaged, by the clock of the request', async () => {
    const cookie = cookieOf((await signIn()).headers.get('set-cookie'))
    store.force('vault/auth.json', '{')
    expect(await readSession(withCookie(cookie), wire)).toBeNull()
    expect((await signIn()).headers.get('retry-after')).toBe('900')
  })
  it('does not guess when the state cannot be read', async () => {
    const cookie = cookieOf((await signIn()).headers.get('set-cookie'))
    store.before = () => {
      throw new Error('blob is down')
    }
    await expect(readSession(withCookie(cookie), wire)).rejects.toThrow(AuthStateError)
  })
})

describe('small parts', () => {
  it('fromHere wants the exact origin', () => {
    const from = (origin?: string) => fromHere(new Request(ORIGIN, { method: 'PUT', headers: origin ? { Origin: origin } : {} }), wire)
    expect(from(ORIGIN)).toBe(true)
    expect(from('https://evil.example')).toBe(false)
    expect(from()).toBe(false)
  })
  it('names a device', () => {
    expect(deviceLabel(UA)).toBe('Chrome on Windows')
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 16; Pixel) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36')).toBe('Chrome on Android')
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1')).toBe('Safari on iOS')
    expect(deviceLabel('')).toBe('a browser')
  })
})
