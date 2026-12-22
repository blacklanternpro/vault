import { beforeEach, describe, expect, it } from 'vitest'
import { deriveKeys, issueTxn, s256 } from './auth'
import { AuthStateError, endEverySignIn, listSignIns } from './authState'
import type { Wire } from './env'
import { checkAccess, handleOAuth, prmUrlOf } from './oauth'
import { authorizePage, errorPage } from './page'
import { MemoryStore } from './store'

/*
 * The whole round trip a client makes, in-process: discovery, registration,
 * /authorize (page, wrong passphrase, right passphrase), /token (code, then
 * refresh), and the question the MCP route asks of a bearer token.
 */

const ORIGIN = 'https://wire.example'
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const PASS = 'a long test passphrase'
const VERIFIER = 'x'.repeat(20) + 'verifier-for-the-test-flow-0123456789'
const T0 = Date.parse('2026-12-22T10:00:00Z')
const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' }

let store: MemoryStore
let now: number
let wire: Wire
beforeEach(() => {
  store = new MemoryStore()
  now = T0
  wire = { origin: ORIGIN, passphrase: PASS, keys: deriveKeys('test-secret-test-secret-test-secret-0123'), store, now: () => now }
})

const call = (op: string, path: string, init: RequestInit = {}) => handleOAuth(new Request(ORIGIN + path, init), op, wire)
const submit = (params: Record<string, string>) => call('authorize', '/authorize', { method: 'POST', headers: FORM, body: new URLSearchParams(params).toString() })

async function registerClient(redirects = [CALLBACK]): Promise<string> {
  const res = await call('register', '/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: redirects, client_name: 'Claude' }) })
  expect(res.status).toBe(201)
  return ((await res.json()) as { client_id: string }).client_id
}

function authorizeUrl(clientId: string, over: Record<string, string | null> = {}): string {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, code_challenge: s256(VERIFIER), code_challenge_method: 'S256', state: 'st-1', resource: `${ORIGIN}/api/mcp`, scope: 'vault' })
  for (const [k, v] of Object.entries(over)) if (v == null) q.delete(k)
  else q.set(k, v)
  return `/authorize?${q}`
}

async function txnFrom(res: Response): Promise<string> {
  const html = await res.text()
  const m = /name="txn" value="([^"]+)"/.exec(html)
  expect(m).toBeTruthy()
  return m![1]
}

async function codeFor(clientId: string): Promise<string> {
  const page = await call('authorize', authorizeUrl(clientId))
  const txn = await txnFrom(page)
  const res = await submit({ txn, passphrase: PASS })
  expect(res.status).toBe(302)
  const loc = new URL(res.headers.get('location')!)
  return loc.searchParams.get('code')!
}

const tokenReq = (params: Record<string, string>) => call('token', '/token', { method: 'POST', headers: FORM, body: new URLSearchParams(params).toString() })

const codeSignIn = async (clientId: string) => tokenReq({ grant_type: 'authorization_code', code: await codeFor(clientId), client_id: clientId, redirect_uri: CALLBACK, code_verifier: VERIFIER })

describe('discovery', () => {
  it('serves protected-resource and authorization-server metadata', async () => {
    const prm = (await (await call('prm', '/.well-known/oauth-protected-resource/api/mcp')).json()) as Record<string, unknown>
    expect(prm.resource).toBe(`${ORIGIN}/api/mcp`)
    expect(prm.authorization_servers).toEqual([ORIGIN])
    const as = (await (await call('as', '/.well-known/oauth-authorization-server')).json()) as Record<string, unknown>
    expect(as.issuer).toBe(ORIGIN)
    expect(as.code_challenge_methods_supported).toEqual(['S256'])
    expect(as.token_endpoint_auth_methods_supported).toContain('none')
    expect(as.registration_endpoint).toBe(`${ORIGIN}/register`)
    expect(as.client_id_metadata_document_supported).toBe(true)
  })
})

describe('addresses', () => {
  it('come from the configured origin, whatever the request claims', async () => {
    const lying = { 'X-Forwarded-Host': 'evil.example', 'X-Forwarded-Proto': 'http', Host: 'evil.example' }
    for (const op of ['prm', 'as']) {
      const res = await handleOAuth(new Request('https://evil.example/x', { headers: lying }), op, wire)
      expect(await res.text()).not.toContain('evil')
    }
    const page = await handleOAuth(new Request(`https://evil.example${authorizeUrl(await registerClient())}`, { headers: lying }), 'authorize', wire)
    const done = await handleOAuth(new Request('https://evil.example/authorize', { method: 'POST', headers: { ...FORM, ...lying }, body: new URLSearchParams({ txn: await txnFrom(page), passphrase: PASS }).toString() }), 'authorize', wire)
    expect(new URL(done.headers.get('location')!).searchParams.get('iss')).toBe(ORIGIN)
    expect(prmUrlOf(ORIGIN)).toBe(`${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`)
  })
})

describe('dynamic client registration', () => {
  it('refuses a body that is no registration', async () => {
    for (const body of ['', 'null', '[]', '{}', 'x'.repeat(9000)]) expect((await call('register', '/register', { method: 'POST', body })).status, body.slice(0, 10)).toBe(400)
  })
  it("refuses redirects that are not Claude's or loopback", async () => {
    const res = await call('register', '/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: [CALLBACK, 'https://evil.com/cb'] }) })
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toBe('invalid_redirect_uri')
  })
})

describe('authorize', () => {
  it('renders the passphrase page and names where it sends you', async () => {
    const res = await call('authorize', authorizeUrl(await registerClient()))
    expect(res.status).toBe(200)
    expect(res.headers.get('x-frame-options')).toBe('DENY')
    const html = await res.text()
    expect(html).toContain('VAULT<b>_</b>')
    expect(html).toContain('claude.ai')
  })
  it('requires PKCE S256 and state, sending the error back to the client', async () => {
    const cid = await registerClient()
    const cases: Record<string, string | null>[] = [{ code_challenge_method: 'plain' }, { code_challenge: null }, { state: null }]
    for (const over of cases) {
      const res = await call('authorize', authorizeUrl(cid, over))
      expect(res.status).toBe(302)
      expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('invalid_request')
    }
  })
  it('never redirects to a URI the client did not register', async () => {
    const cid = await registerClient()
    const res = await call('authorize', authorizeUrl(cid, { redirect_uri: 'http://localhost:9999/callback' }))
    expect(res.status).toBe(400)
    expect(res.headers.get('location')).toBeNull()
  })
  it('refuses a forged client id', async () => {
    const res = await call('authorize', authorizeUrl('eyJhbGciOiJIUzI1NiJ9.e30.bad'))
    expect(res.status).toBe(400)
  })
  it('a wrong passphrase gets the page again, and no code', async () => {
    const txn = await txnFrom(await call('authorize', authorizeUrl(await registerClient())))
    const res = await submit({ txn, passphrase: 'wrong' })
    expect(res.status).toBe(401)
    expect(res.headers.get('location')).toBeNull()
    expect(await res.text()).toContain('wrong passphrase.')
  })
  it('cancel sends access_denied back', async () => {
    const txn = await txnFrom(await call('authorize', authorizeUrl(await registerClient())))
    const res = await submit({ txn, deny: '1' })
    expect(new URL(res.headers.get('location')!).searchParams.get('error')).toBe('access_denied')
  })
  it('locks after five wrong, and says for how long', async () => {
    const txn = await txnFrom(await call('authorize', authorizeUrl(await registerClient())))
    for (let i = 0; i < 4; i++) expect((await submit({ txn, passphrase: 'wrong' })).status).toBe(401)
    expect((await submit({ txn, passphrase: 'wrong' })).status).toBe(429)
    now += 60_000
    const res = await submit({ txn, passphrase: PASS })
    expect(res.status).toBe(429)
    expect(res.headers.get('location')).toBeNull()
    expect(res.headers.get('retry-after')).toBe('840')
    expect(await res.text()).toContain('locked for 14 min.')
  })
  it('refuses the right passphrase when the state cannot be written', async () => {
    const txn = await txnFrom(await call('authorize', authorizeUrl(await registerClient())))
    store.before = (op) => {
      if (op === 'write') throw new Error('blob is down')
    }
    const res = await submit({ txn, passphrase: PASS })
    expect(res.status).toBe(503)
    expect(res.headers.get('location')).toBeNull()
    expect(await res.text()).not.toContain('blob')
  })
  it('opens again by itself after the state was damaged, 15 minutes later', async () => {
    const txn = async () => txnFrom(await call('authorize', authorizeUrl(await registerClient())))
    store.force('vault/auth.json', '{')
    const res = await submit({ txn: await txn(), passphrase: PASS })
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('900')
    now += 15 * 60_000
    expect((await submit({ txn: await txn(), passphrase: PASS })).status).toBe(302)
  })
  it('refuses a signed request whose redirect is off the list', async () => {
    const txn = await issueTxn(wire.keys, { client_id: 'c', redirect_uri: 'https://evil.example/cb', code_challenge: s256(VERIFIER), state: 's', resource: `${ORIGIN}/api/mcp`, scope: 'vault', label: 'x' }, T0 / 1000)
    const res = await submit({ txn, passphrase: PASS })
    expect(res.status).toBe(400)
    expect(res.headers.get('location')).toBeNull()
  })
  it('goes by the host a client sends you back to, never by the name it gives itself', async () => {
    for (const [uri, shown] of [[CALLBACK, 'claude.ai'], ['http://localhost:4567/cb', 'localhost']]) {
      const reg = await call('register', '/register', { method: 'POST', body: JSON.stringify({ redirect_uris: [uri], client_name: 'Claude (the real one) <img src=x>' }) })
      const { client_id } = (await reg.json()) as { client_id: string }
      const html = await (await call('authorize', authorizeUrl(client_id, { redirect_uri: uri }))).text()
      expect(html).toContain(`<h1>connect ${shown}</h1>`)
      expect(html).not.toMatch(/real one|<img/)
    }
    await codeSignIn(await registerClient())
    expect(await listSignIns(store)).toMatchObject([{ label: 'claude.ai' }])
  })
  it('writes whatever it shows as text', () => {
    const html = authorizePage({ txn: '"><i>', clientLabel: '<b>', returnHost: '<b>', loopback: false, error: '<b>' }) + errorPage('<b>')
    expect(html).not.toMatch(/<b>(?!_)|<i>/)
  })
  it('does not count an empty passphrase', async () => {
    const txn = await txnFrom(await call('authorize', authorizeUrl(await registerClient())))
    for (const form of [{ txn }, { txn, passphrase: '' }]) expect((await submit(form as Record<string, string>)).status).toBe(401)
    expect(store.files.size).toBe(0)
  })
  it('accepts a Client ID Metadata Document from claude.ai only', async () => {
    const cimd = 'https://claude.ai/oauth/test-client-metadata'
    const fetchImpl = (async () => new Response(JSON.stringify({ client_id: cimd, redirect_uris: [CALLBACK] }))) as typeof fetch
    const ok = await handleOAuth(new Request(ORIGIN + authorizeUrl(cimd)), 'authorize', { ...wire, fetchImpl })
    expect(ok.status).toBe(200)
    const bad = await handleOAuth(new Request(ORIGIN + authorizeUrl('https://evil.com/meta')), 'authorize', { ...wire, fetchImpl })
    expect(bad.status).toBe(400)
  })
})

describe('token', () => {
  it('exchanges a code with the right verifier, then refreshes', async () => {
    const cid = await registerClient()
    const code = await codeFor(cid)
    const bad = await tokenReq({ grant_type: 'authorization_code', code, client_id: cid, redirect_uri: CALLBACK, code_verifier: VERIFIER.replace('x', 'y') })
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_grant')
    const other = await registerClient()
    expect((await tokenReq({ grant_type: 'authorization_code', code, client_id: other, redirect_uri: CALLBACK, code_verifier: VERIFIER })).status).toBe(400)

    const res = await tokenReq({ grant_type: 'authorization_code', code, client_id: cid, redirect_uri: CALLBACK, code_verifier: VERIFIER, resource: `${ORIGIN}/api/mcp` })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    const t = (await res.json()) as { access_token: string; refresh_token: string; token_type: string; expires_in: number }
    expect(t.token_type).toBe('Bearer')
    expect(t.expires_in).toBe(3600)

    const r = await tokenReq({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: cid })
    expect(r.status).toBe(200)
    const t2 = (await r.json()) as { access_token: string; refresh_token: string }
    expect(t2.refresh_token).not.toBe(t.refresh_token)
    expect((await tokenReq({ grant_type: 'refresh_token', refresh_token: 'nope', client_id: cid })).status).toBe(400)
  })

  type Tokens = { access_token: string; refresh_token: string }
  const redeem = (cid: string, code: string) => tokenReq({ grant_type: 'authorization_code', code, client_id: cid, redirect_uri: CALLBACK, code_verifier: VERIFIER })
  const refresh = (cid: string, refresh_token: string) => tokenReq({ grant_type: 'refresh_token', refresh_token, client_id: cid })
  async function connect(): Promise<{ cid: string; code: string; t: Tokens }> {
    const cid = await registerClient()
    const code = await codeFor(cid)
    const res = await redeem(cid, code)
    expect(res.status).toBe(200)
    return { cid, code, t: (await res.json()) as Tokens }
  }

  it('takes a code once, and not after a minute', async () => {
    const { cid, code } = await connect()
    const again = await redeem(cid, code)
    expect(again.status).toBe(400)
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' })
    expect(await listSignIns(store)).toHaveLength(1)
    const late = await codeFor(cid)
    now += 61_000
    expect((await redeem(cid, late)).status).toBe(400)
  })
  it('gives one answer to a code sent twice at once', async () => {
    const cid = await registerClient()
    const code = await codeFor(cid)
    const both = await Promise.all([redeem(cid, code), redeem(cid, code)])
    expect(both.map((r) => r.status).sort()).toEqual([200, 400])
  })
  it('a refresh token used twice ends the sign-in: its access token and the newer refresh token too', async () => {
    const { cid, t } = await connect()
    const t2 = (await (await refresh(cid, t.refresh_token)).json()) as Tokens
    expect(await checkAccess(t.access_token, wire)).not.toBeNull()
    expect(await checkAccess(t2.access_token, wire)).not.toBeNull()
    now += 61_000
    expect((await refresh(cid, t.refresh_token)).status).toBe(400)
    expect(await checkAccess(t2.access_token, wire)).toBeNull()
    expect((await refresh(cid, t2.refresh_token)).status).toBe(400)
  })
  it('a refresh sent again within the minute gets an answer that works, and ends nothing', async () => {
    const { cid, t } = await connect()
    const lost = (await (await refresh(cid, t.refresh_token)).json()) as Tokens
    now += 30_000
    const res = await refresh(cid, t.refresh_token)
    expect(res.status).toBe(200)
    const again = (await res.json()) as Tokens
    expect(await checkAccess(again.access_token, wire)).not.toBeNull()
    expect(await checkAccess(lost.access_token, wire)).not.toBeNull()
    now += 3_600_000
    expect((await refresh(cid, again.refresh_token)).status).toBe(200)
  })
  it('answers 503, not a verdict, when the state cannot be read', async () => {
    const { cid, t } = await connect()
    store.before = () => {
      throw new Error('blob is down')
    }
    const res = await refresh(cid, t.refresh_token)
    expect(res.status).toBe(503)
    expect(await res.json()).toMatchObject({ error: 'temporarily_unavailable' })
    await expect(checkAccess(t.access_token, wire)).rejects.toThrow(AuthStateError)
    store.before = null
    expect((await refresh(cid, t.refresh_token)).status).toBe(200)
  })
  it('an access token says whose it is, for an hour, unless every sign-in is ended', async () => {
    const { cid, t } = await connect()
    expect(await checkAccess(t.access_token, wire)).toMatchObject({ cid, scope: 'vault', sid: (await listSignIns(store))[0].id })
    expect(await checkAccess(t.refresh_token, wire)).toBeNull()
    expect(await checkAccess('garbage', wire)).toBeNull()
    now += 3_601_000
    expect(await checkAccess(t.access_token, wire)).toBeNull()
    now = T0
    await endEverySignIn(store, now)
    expect(await checkAccess(t.access_token, wire)).toBeNull()
  })
})
