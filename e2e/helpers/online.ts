import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Doc } from '../../src/model/types'
import { serve } from '../../wire/api'
import { deriveKeys } from '../../wire/auth'
import type { Wire } from '../../wire/env'
import { handleMcp } from '../../wire/mcp'
import { BOARD_PATH, MemoryStore, readBoard, updateBoard, type Board } from '../../wire/store'

/*
 * VAULT as Vercel serves it, for browser tests: `dist` and the functions in
 * api/ on one address, with the rewrites and headers of vercel.json, over a
 * board kept in memory. The passphrase is the caller's, and nothing outlives
 * `close`.
 *
 * Tests only. It is never online: Vercel publishes `dist` and the files in
 * api/, and wire/deploy.test.ts fails if anything there, or anything they run
 * on, imports from e2e/. It also listens on this machine only, and will not
 * start on Vercel.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DIST = path.join(ROOT, 'dist')
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }

type Config = { redirects: { source: string; destination: string; permanent: boolean }[]; rewrites: { source: string; destination: string }[]; headers: { source: string; headers: { key: string; value: string }[] }[] }
const FUNCTIONS = ['board', 'history', 'session', 'oauth'] as const

export type Online = {
  /** `http://localhost:<port>`: also what the server takes for its own origin. */
  url: string
  /** Every stored file. `store.before` can slow a call down or break it. */
  store: MemoryStore
  /** The stored board; rev 0 when there is none. */
  board: () => Promise<Board>
  /** Changes the stored board as Claude does, through the same door. Returns the new rev. */
  change: (fn: (doc: Doc) => Doc) => Promise<number>
  /** Removes the board file. With a history beside it, that is a lost board. */
  lose: () => Promise<void>
  /** Moves the server's clock on from the real one, by this many ms in all. */
  ahead: (ms: number) => void
  close: () => Promise<void>
}

/** `:name` is one part of a path, `:name*` any number of them; anything in brackets is a regular expression already. */
function matcher(source: string): (pathname: string) => Record<string, string> | null {
  const re = new RegExp(`^${source.replace(/\/:(\w+)\*/g, '(?:/(?<$1>.*))?').replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`)
  return (pathname) => {
    const m = re.exec(pathname)
    return m && { ...m.groups }
  }
}

/** Starts it on `port` (0: any free one). `npm run build` first: it serves `dist` as it stands (`app: false`: the functions alone). `tz`: Jake's time zone. */
export async function startOnline(port: number, passphrase: string, { app = true, tz }: { app?: boolean; tz?: string } = {}): Promise<Online> {
  if (process.env.VERCEL) throw new Error('a test server, never to run on Vercel')
  if (app && !fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('no dist: run `npm run build` first')
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')) as Config
  const redirects = config.redirects.map((r) => ({ match: matcher(r.source), to: r.destination, status: r.permanent ? 308 : 307 }))
  const rewrites = config.rewrites.map((r) => ({ match: matcher(r.source), to: r.destination }))
  const headers = config.headers.map((h) => ({ match: matcher(h.source), add: h.headers }))

  let skew = 0
  const now = () => Date.now() + skew
  const store = new MemoryStore()
  const wire: Wire = { origin: '', passphrase, keys: deriveKeys(`test ${Math.random()} ${Math.random()}`), store, now, ...(tz && { tz }) }

  async function answer(req: http.IncomingMessage): Promise<Response> {
    let url = new URL(req.url ?? '/', wire.origin)
    const moved = redirects.find((r) => r.match(url.pathname))
    if (moved) return new Response(null, { status: moved.status, headers: { Location: moved.to } })
    for (const { match, to } of rewrites) {
      const found = match(url.pathname)
      if (!found) continue
      const next = new URL(to.replace(/=:(\w+)/g, (_, name: string) => `=${found[name] ?? ''}`), wire.origin)
      for (const [k, v] of url.searchParams) next.searchParams.append(k, v)
      url = next
      break
    }
    const fn = FUNCTIONS.find((f) => url.pathname === `/api/${f}`)
    if (fn || url.pathname === '/api/mcp') {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk as Buffer)
      const sent = Object.entries(req.headers).map(([k, v]) => [k, String(v)] as [string, string])
      const asked = new Request(url, { method: req.method, headers: sent, body: chunks.length ? Buffer.concat(chunks) : undefined })
      return fn ? serve(fn, asked, wire) : handleMcp(asked, wire)
    }
    const file = path.join(DIST, decodeURIComponent(url.pathname), url.pathname.endsWith('/') ? 'index.html' : '')
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return new Response('not found', { status: 404 })
    return new Response(fs.readFileSync(file), { headers: { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' } })
  }

  const server = http.createServer((req, res) => {
    answer(req)
      .catch((err: unknown) => new Response(String(err), { status: 500 }))
      .then(async (out) => {
        const { pathname } = new URL(req.url ?? '/', wire.origin)
        for (const { match, add } of headers) if (match(pathname)) for (const { key, value } of add) res.setHeader(key, value)
        out.headers.forEach((value, key) => res.setHeader(key, value))
        res.writeHead(out.status).end(Buffer.from(await out.arrayBuffer()))
      })
      .catch(() => res.destroy())
  })
  await new Promise<void>((go, fail) => server.once('error', fail).listen(port, '127.0.0.1', go))
  wire.origin = `http://localhost:${(server.address() as AddressInfo).port}`

  return {
    url: wire.origin,
    store,
    board: async () => {
      const { rev, savedAt, doc } = await readBoard(store)
      return { rev, savedAt, doc }
    },
    change: async (fn) => (await updateBoard(store, (doc) => ({ doc: fn(doc), result: null }), now())).rev,
    lose: () => store.remove(BOARD_PATH),
    ahead: (ms) => {
      skew = ms
    },
    close: () =>
      new Promise((go) => {
        server.close(() => go())
        server.closeAllConnections()
      }),
  }
}
