import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { startOnline, type Online } from '../e2e/helpers/online'
import { byId, sanitizeDoc } from '../src/model/doc'
import type { Doc } from '../src/model/types'
import { isOwnNote } from '../src/model/verbs'
import { AUTH_PATH } from './authState'
import { deriveKeys } from './auth'
import { handleOAuth } from './oauth'
import { MemoryStore, updateBoard } from './store'

/*
 * What must hold whoever is asking: a stranger at the door, another site, and
 * Claude itself with the wrong idea. Over HTTP, on a board in memory.
 */

const PASS = 'a passphrase for tests'
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'

let online: Online
beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  online = await startOnline(0, PASS, { app: false })
})
afterEach(async () => {
  await online.close()
  vi.restoreAllMocks()
})

const verifier = randomBytes(32).toString('base64url')

/** The passphrase page as a client that registered itself for `redirect` gets it. */
async function page(redirect = CALLBACK) {
  const reg = (await (await fetch(`${online.url}/register`, { method: 'POST', body: JSON.stringify({ redirect_uris: [redirect] }) })).json()) as { client_id: string }
  const query = new URLSearchParams({ client_id: reg.client_id, redirect_uri: redirect, response_type: 'code', state: 's', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' })
  const html = await (await fetch(`${online.url}/authorize?${query}`)).text()
  return { html, clientId: reg.client_id, txn: /name="txn" value="([^"]+)"/.exec(html)![1] }
}
const send = (path: string, form: Record<string, string>) => fetch(online.url + path, { method: 'POST', body: new URLSearchParams(form), redirect: 'manual' })

async function token(): Promise<string> {
  const { txn, clientId } = await page()
  const code = new URL((await send('/authorize', { txn, passphrase: PASS })).headers.get('location')!).searchParams.get('code')!
  const got = (await (await send('/token', { grant_type: 'authorization_code', code, client_id: clientId, code_verifier: verifier })).json()) as { access_token: string }
  return got.access_token
}

async function claude() {
  const client = new Client({ name: 'claude', version: '1' })
  await client.connect(new StreamableHTTPClientTransport(new URL('/api/mcp', online.url), { requestInit: { headers: { Authorization: `Bearer ${await token()}` } } }))
  return async (name: string, args: Record<string, unknown>) => {
    const res = await client.callTool({ name, arguments: args })
    return { error: res.isError === true, text: (res.content as { text: string }[])[0].text }
  }
}

describe('a stranger', () => {
  it('writes nothing with any number of guesses past the fifth, and leaves one small file', async () => {
    const { txn } = await page()
    let writes = 0
    online.store.before = (op) => void (op === 'write' && writes++)
    const guesses = await Promise.all(Array.from({ length: 40 }, (_, i) => send('/authorize', { txn, passphrase: `guess ${i}` })))
    expect(guesses.filter((r) => r.status === 401)).toHaveLength(4)
    expect(guesses.filter((r) => r.status === 429)).toHaveLength(36)
    const before = writes
    for (let i = 0; i < 20; i++) await send('/authorize', { txn, passphrase: `later ${i}` })
    expect(writes).toBe(before)
    expect([...online.store.files.keys()]).toEqual([AUTH_PATH])
    expect(online.store.files.get(AUTH_PATH)!.text.length).toBeLessThan(400)
  })

  it('is not read past a few KB: /register, /token and /authorize stop there', async () => {
    const wire = { origin: 'https://vault.example', passphrase: PASS, keys: deriveKeys('k'.repeat(32)), store: new MemoryStore() }
    for (const op of ['register', 'token', 'authorize']) {
      let pulled = 0
      const body = new ReadableStream({
        pull(c) {
          pulled += 1
          if (pulled > 400) c.close()
          else c.enqueue(new Uint8Array(10_000).fill(120))
        },
      })
      const res = await handleOAuth(new Request(`https://vault.example/${op}`, { method: 'POST', body, duplex: 'half' } as RequestInit), op, wire)
      expect(res.status, op).toBe(400)
      expect(pulled, op).toBeLessThan(10)
    }
  })

  it('a client’s metadata document is not read past its limit either', async () => {
    let pulled = 0
    const body = new ReadableStream({
      pull(c) {
        pulled += 1
        if (pulled > 400) c.close()
        else c.enqueue(new Uint8Array(10_000).fill(120))
      },
    })
    const wire = { origin: 'https://vault.example', passphrase: PASS, keys: deriveKeys('k'.repeat(32)), store: new MemoryStore(), fetchImpl: async () => new Response(body) }
    const res = await handleOAuth(new Request(`https://vault.example/authorize?client_id=${encodeURIComponent('https://claude.ai/x')}`), 'authorize', wire)
    expect([res.status, await res.text()]).toEqual([400, expect.stringContaining('too large')])
    expect(pulled).toBeLessThan(10)
  })
})

describe('the sign-in page', () => {
  it('says to go on only if he asked for this, wherever it leads back to', async () => {
    expect((await page()).html).toContain('go on only if you just pressed connect in Claude.')
    const local = (await page('http://localhost:5555/cb')).html
    expect(local).toContain('go on only if you started it.')
    expect(local).not.toContain('pressed connect in Claude')
  })
})

describe('function time', () => {
  it('has a ceiling on every function', () => {
    const config = JSON.parse(readFileSync(fileURLToPath(new URL('../vercel.json', import.meta.url)), 'utf8')) as { functions?: Record<string, { maxDuration?: number }> }
    expect(config.functions?.['api/*.ts']?.maxDuration).toBeLessThanOrEqual(60)
  })

  it('no stream is held open for a client that asks to listen', async () => {
    const res = await fetch(`${online.url}/api/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': 'subscriptions/listen' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'subscriptions/listen', params: { notifications: { toolsListChanged: true }, _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'x', version: '1' }, 'io.modelcontextprotocol/clientCapabilities': {} } } }),
      signal: AbortSignal.timeout(3000),
    })
    expect(await res.text()).toContain('"error"')
  })

  it('the biggest calls over thousands of rows are answered in seconds', async () => {
    const words = (seed: string) => `${seed} `.repeat(60).slice(0, 199)
    const rows = Array.from({ length: 6000 }, (_, i) => ({ id: i + 3, title: words(`row ${i}`), status: 'pending', parent: i < 3000 ? 2 : 1 }))
    await online.change(() => sanitizeDoc({ nodes: [{ id: 1, title: 'harbour', status: 'none', parent: null }, { id: 2, title: 'big', status: 'pending', parent: 1 }, ...rows], notes: [], events: [] }))
    const call = await claude()
    const start = performance.now()
    const lines = (seed: string) => Array.from({ length: 40 }, (_, i) => words(`${seed} ${i}`))
    expect((await call('vault_report', { task: 'big', done: lines('done'), found: lines('found') })).text).toBe('→ harbour/ · BIG · 80 subtasks added')
    expect((await call('vault_push', { folder: 'harbour', agreed: true, tasks: Array.from({ length: 30 }, (_, i) => ({ title: words(`task ${i}`), subtasks: Array.from({ length: 40 }, (__, j) => `s ${j}`) })) })).error).toBe(false)
    expect((await call('vault_read', { task: words('nothing like it') })).error).toBe(true)
    expect(performance.now() - start).toBeLessThan(15_000)
  }, 40_000)
})

describe('room', () => {
  it('Claude cannot fill the file to where Jake’s next edit is refused', async () => {
    const store = new MemoryStore()
    const add = (text: string) => updateBoard(store, (d) => ({ doc: sanitizeDoc({ ...d, notes: [...d.notes, { id: `n${d.notes.length}`, date: '', text }] }), result: null }), 1)
    await add('x'.repeat(3 * 1024 * 1024))
    await expect(add('x'.repeat(900 * 1024))).rejects.toThrow('room')
    await add('x'.repeat(100 * 1024))
  })
})

describe('Claude, honest or tricked', () => {
  const TITLES = ['harbour', 'hаrbour', 'HARBOUR/', 'Harb\u200bour', 'NETWORK MAP', 'network  map', 'Netwrok map', 'NETWORK', 'phase 1', 'phase 2', 'phase 10', '#2', '2', '99', '__proto__', '../board', 'ask-2-due', 'push-harbour', 'no-2', '\u202e', '*', '"]}', 'delete harbour']
  const his = (): Doc =>
    sanitizeDoc({
      nodes: [
        { id: 1, title: 'harbour', status: 'none', parent: null },
        { id: 2, title: 'NETWORK MAP', status: 'active', parent: 1, body: 'his', next: 'his', due: '2026-12-24', start: '2026-12-01', prompt: 'his', leftOff: 'his', urgent: true, tonight: true, spent: 60, links: [{ label: 'his', url: 'https://x.example/' }] },
        { id: 3, title: 'phase 1', status: 'pending', parent: 2 },
        { id: 4, title: 'phase 2', status: 'done', parent: 2 },
        { id: 5, title: 'phase 1', status: 'dusted', parent: 1, next: 'his' },
        { id: 6, title: 'hаrbour', status: 'none', parent: null },
        { id: 7, title: 'network map', status: 'done', parent: 6, leftOff: 'his' },
      ],
      notes: [{ id: 'n1', date: '', text: 'due: 2027-01-01', node: 2 }],
      events: [{ at: 1, kind: 'note', text: 'session 1h 00m', node: 2 }],
    })

  it('every tool, every field, hostile names: nothing he wrote is changed, emptied, reopened or gone', async () => {
    const before = his()
    await online.change(() => before)
    const call = await claude()
    let n = 0
    const pick = <T,>(list: readonly T[]) => list[(n = (n * 31 + 17) % 9973) % list.length]
    const refusals: string[] = []
    for (let i = 0; i < 120; i++) {
      const text = () => pick(['mine', 'due: 2027-01-01', '', ' ', '\u202e', 'status: pending'])
      const [name, args] = pick<() => [string, Record<string, unknown>]>([
        () => ['vault_push', { folder: pick(TITLES), agreed: pick([true, true, false]), tasks: [{ title: pick(TITLES), subtasks: [pick(TITLES), { title: pick(TITLES), done: true }], due: '2027-01-01', start: '2027-01-01', next: text(), body: text(), status: pick(['pending', 'rnd', 'active', 'done', 'dusted']), by: 'x', id: 2, parent: 3, urgent: false, links: [] }] }],
        () => ['vault_report', { task: pick(TITLES), done: [pick(TITLES)], found: [pick(TITLES)], note: text(), left_off: text(), prompt: text(), title: 'x', next: '' }],
        () => ['vault_tidy', { folder: pick(TITLES) }],
        () => ['vault_read', { task: pick(TITLES) }],
      ])()
      const out = await call(name, args)
      if (out.error) refusals.push(out.text)
    }
    const { doc } = await online.board()
    for (const was of before.nodes) {
      const { status, ...now } = byId(doc, was.id)!
      const { status: lane, ...same } = was
      // A blank may be filled; what was there is there still.
      expect(now, was.title).toMatchObject(same)
      expect([now.by, now.urgent, now.links], was.title).toEqual([was.by, was.urgent, was.links])
      if (lane === 'done' || lane === 'dusted') expect(['done', 'dusted']).toContain(status)
    }
    expect(doc.notes.filter((x) => !isOwnNote(x))).toEqual(before.notes)
    expect(doc.events[0]).toEqual(before.events[0])
    expect(refusals.length).toBeGreaterThan(0)
    expect(refusals.every((t) => t.length < 1000)).toBe(true)
  }, 30_000)
})
