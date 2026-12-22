import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

/* What Vercel is told, and what it would put online. */

const root = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const config = JSON.parse(readFileSync(root('vercel.json'), 'utf8')) as { redirects: { source: string; destination: string; permanent: boolean }[]; rewrites: { source: string; destination: string }[]; headers: { source: string; headers: { key: string; value: string }[] }[] }
const FUNCTIONS = ['board', 'history', 'mcp', 'oauth', 'session']

afterEach(() => vi.unstubAllEnvs())

describe('api/', () => {
  it('holds the entry points and nothing else, since every file in it goes online', () => {
    expect(readdirSync(root('api')).sort()).toEqual(FUNCTIONS.map((f) => `${f}.ts`))
  })
  it.each(FUNCTIONS)('%s answers that it is not set up, with no settings', async (fn) => {
    for (const name of ['VAULT_PASSPHRASE', 'VAULT_SECRET', 'VAULT_ORIGIN', 'BLOB_READ_WRITE_TOKEN']) vi.stubEnv(name, '')
    const { default: entry } = (await import(`../api/${fn}.ts`)) as { default: { fetch: (req: Request) => Promise<Response> } }
    const res = await entry.fetch(new Request(`https://vault.example/api/${fn}`))
    if (fn === 'session') expect([res.status, await res.json()]).toEqual([200, { setUp: false, signedIn: false }])
    else expect([res.status, await res.text()]).toEqual([503, 'not set up'])
  })
  it('reaches no test helper: nothing it runs on imports from e2e, or a test', () => {
    const files = ['api', 'wire', 'src'].flatMap((dir) => readdirSync(root(dir), { recursive: true, encoding: 'utf8' }).map((f) => `${dir}/${f}`)).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    expect(files.length).toBeGreaterThan(20)
    for (const f of files) expect(readFileSync(root(f), 'utf8'), f).not.toMatch(/from '[^']*(e2e\/|\.test)/)
  })
  it('names files with their ending, as Node needs', () => {
    for (const f of [...readdirSync(root('api')).map((x) => `api/${x}`), ...readdirSync(root('wire')).map((x) => `wire/${x}`)].filter((x) => !x.endsWith('.test.ts'))) {
      for (const [, path] of readFileSync(root(f), 'utf8').matchAll(/from '(\.[^']*)'/g)) expect(path, f).toMatch(/\.js$/)
    }
  })
})

describe('vercel.json', () => {
  const headersOf = (path: string) => new Headers(config.headers.filter((h) => new RegExp(`^${h.source}$`).test(path)).flatMap((h) => h.headers.map((x) => [x.key, x.value] as [string, string])))
  it('sends every address to a function that is there', () => {
    for (const { source, destination } of config.rewrites) expect(existsSync(root(`${new URL(destination, 'https://x').pathname.slice(1)}.ts`)), source).toBe(true)
  })
  it('sends the old board’s addresses to the home, and takes no other', () => {
    const to = (path: string) => config.redirects.find((r) => new RegExp(`^${r.source}$`).test(path))?.destination
    for (const path of ['/classic', '/classic/', '/classic/index.html', '/classic/a/b']) expect(to(path), path).toBe('/')
    for (const path of ['/', '/classical', '/api/board', '/assets/classic.js', '/authorize']) expect(to(path), path).toBeUndefined()
  })
  it('guards every page, and leaves the sign-in page the policy it sends itself', () => {
    for (const path of ['/', '/index.html', '/assets/home.js', '/authorized', '/tokens']) {
      expect(headersOf(path).get('content-security-policy'), path).toContain("frame-ancestors 'none'")
      expect(headersOf(path).get('content-security-policy')!.match(/default-src/g), `${path}: one policy, not two at once`).toHaveLength(1)
    }
    // form-action on /authorize would stop the way back to Claude.
    for (const path of ['/authorize', '/token', '/register', '/api/board', '/api/mcp', '/.well-known/oauth-protected-resource/api/mcp']) expect(headersOf(path).get('content-security-policy'), path).toBeNull()
    for (const path of ['/', '/authorize', '/api/board']) expect(headersOf(path).get('x-content-type-options'), path).toBe('nosniff')
  })
  it('runs no script but its own, and never tells a page to send `Origin: null`', () => {
    const csp = headersOf('/').get('content-security-policy')!
    expect(csp).toContain("script-src 'self';")
    // Under no-referrer a form posted to its own site says it comes from nowhere.
    expect(headersOf('/').get('referrer-policy')).toBe('same-origin')
  })
})
