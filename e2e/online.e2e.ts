import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type ConsoleMessage, type Page } from '@playwright/test'
import { DOC_SCHEMA } from '../src/model/doc'
import { plant, sample } from './helpers/home'
import { startOnline, type Online } from './helpers/online'

/*
 * The built app under the headers Vercel will send, and the board API as the
 * page itself reaches it: same origin, a cookie no script can see.
 */

const PASS = 'a passphrase for tests'
let online: Online
test.beforeEach(async () => {
  online = await startOnline(0, PASS)
})
test.afterEach(() => online.close())

/** Console errors, page errors, and anything the content security policy stopped. */
async function troubles(page: Page): Promise<string[]> {
  const out: string[] = []
  page.on('console', (m: ConsoleMessage) => m.type() === 'error' && out.push(m.text()))
  page.on('pageerror', (e) => out.push(String(e)))
  await page.exposeFunction('__blocked', (what: string) => out.push(what))
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => void (window as unknown as { __blocked: (s: string) => void }).__blocked(`${e.violatedDirective} ${e.blockedURI}`)))
  return out
}

/** A call the page makes itself. */
const ask = (page: Page, path: string, method = 'GET', body?: unknown) =>
  page.evaluate(
    async ({ path, method, body }) => {
      const res = await fetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
      return { status: res.status, body: await res.json() }
    },
    { path, method, body },
  )

test('the home opens under the headers with nothing stopped, its task card and sheet too', async ({ page, context }) => {
  const seen = await troubles(page)
  await plant(context, sample())
  const res = await page.goto(online.url)
  expect(res!.headers()['content-security-policy']).toContain("script-src 'self'")
  expect(res!.headers()['x-content-type-options']).toBe('nosniff')
  expect(res!.headers()['referrer-policy']).toBe('same-origin')
  await expect(page.getByText('NETWORK MAP').first()).toBeVisible()
  await page.evaluate(() => window.__vault!.send({ type: 'open', id: 4 }))
  await expect(page.getByTestId('drawer-close')).toBeVisible()
  await page.evaluate(() => window.__vault!.send({ type: 'sheet', sheet: { kind: 'wire' } }))
  await expect(page.getByRole('switch')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'error').length)).toBe(0)
  expect(seen).toEqual([])
})

test('a bookmark of the old board lands on the home, with the board and a helper link’s token intact', async ({ page, context }) => {
  await plant(context, sample())
  for (const old of ['/classic', '/classic/', '/classic/index.html']) {
    await page.goto(online.url + old)
    expect(new URL(page.url()).pathname, old).toBe('/')
    await expect(page.getByTestId('card-4')).toHaveAttribute('title', 'NETWORK MAP')
  }
  await page.goto(`${online.url}/classic/#bridge-token=from-an-old-link`)
  await expect(page.getByTestId('say')).toContainText('bridge token saved')
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('vault:bridge')))!)).toMatchObject({ enabled: false, token: 'from-an-old-link' })
})

test('the page may reach the PC helper at both its addresses, and nowhere else', async ({ page }) => {
  // Answered here, so nothing leaves the test: routes run after the policy has had its say.
  await page.route(/7331|example/, (route) => route.fulfill({ body: 'reached', headers: { 'access-control-allow-origin': '*' } }))
  await page.goto(online.url)
  const reach = (url: string) => page.evaluate((u) => fetch(u).then((r) => r.text(), () => 'stopped'), url)
  expect(await reach('http://localhost:7331/health')).toBe('reached')
  expect(await reach('http://127.0.0.1:7331/health')).toBe('reached')
  expect(await reach('https://vault.example/')).toBe('stopped')
  expect(await reach('http://localhost:7332/')).toBe('stopped')
})

test('no other page can frame it', async ({ page }) => {
  // A real page on this machine: Chromium stops a made-up or public one from framing a local address by itself, headers or not.
  // `bare` is the same app without the headers, to show that this page can frame.
  const bare = await fetch(online.url).then((r) => r.text())
  const other = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(req.url === '/bare' ? bare : `<iframe name="bare" src="/bare"></iframe><iframe name="vault" src="${online.url}/"></iframe>`)
  })
  await new Promise<void>((go) => other.listen(0, '127.0.0.1', go))
  try {
    await page.goto(`http://127.0.0.1:${(other.address() as AddressInfo).port}/`)
    await expect(page.frameLocator('[name=bare]').locator('#root')).toHaveCount(1)
    await expect(page.frameLocator('[name=vault]').locator('#root')).toHaveCount(0)
  } finally {
    other.closeAllConnections()
    other.close()
  }
})

test('a browser signs in, saves, is told of a newer board, restores, and signs out', async ({ page, context }) => {
  await page.goto(online.url)
  expect(await ask(page, '/api/session')).toEqual({ status: 200, body: { setUp: true, signedIn: false } })
  expect((await ask(page, '/api/board')).status).toBe(401)
  expect((await ask(page, '/api/session', 'POST', { passphrase: PASS })).status).toBe(200)
  expect(await page.evaluate(() => document.cookie)).toBe('')
  expect((await context.cookies())[0]).toMatchObject({ name: '__Host-vault', httpOnly: true, secure: true, sameSite: 'Strict' })
  expect(await ask(page, '/api/session')).toEqual({ status: 200, body: { setUp: true, signedIn: true } })

  const save = (base: number) => ask(page, '/api/board', 'PUT', { base, doc: sample(), schema: DOC_SCHEMA })
  expect(await save(0)).toEqual({ status: 200, body: { rev: 1 } })
  expect(await online.change((doc) => ({ ...doc, nodes: doc.nodes.slice(0, 1) }))).toBe(2)
  expect(await save(1)).toMatchObject({ status: 409, body: { rev: 2 } })

  await online.lose()
  const lost = await ask(page, '/api/board?base=2')
  expect(lost).toMatchObject({ status: 410, body: { error: 'the online board is missing', newest: { rev: 1 } } })
  const { id } = lost.body.newest
  expect((await ask(page, `/api/history/${id}`)).body.doc.nodes).toHaveLength(sample().nodes.length)
  expect((await ask(page, '/api/restore', 'POST', { id, base: 2 })).status).toBe(200)
  expect((await online.board()).doc.nodes).toHaveLength(sample().nodes.length)

  const { signIns } = (await ask(page, '/api/signins')).body
  expect(signIns).toMatchObject([{ here: true }])
  expect((await ask(page, '/api/unlock', 'POST')).status).toBe(200)
  expect((await ask(page, `/api/signins/${signIns[0].id}`, 'DELETE')).status).toBe(200)
  expect((await ask(page, '/api/session')).body.signedIn).toBe(false)
  expect(await context.cookies()).toEqual([])
})

test('the way in from Claude keeps its own policy, and is allowed back out', async ({ page }) => {
  await page.goto(online.url)
  const meta = await page.request.get(`${online.url}/.well-known/oauth-protected-resource/api/mcp`)
  expect((await meta.json()).resource).toBe(`${online.url}/api/mcp`)
  // The same server by its other name: another origin, so a form-action rule would stop it.
  const callback = `${online.url.replace('localhost', '127.0.0.1')}/back`
  const reg = await page.request.post(`${online.url}/register`, { data: { redirect_uris: [callback], client_name: 'someone' } })
  const { client_id } = (await reg.json()) as { client_id: string }
  const q = new URLSearchParams({ response_type: 'code', client_id, redirect_uri: callback, state: 's', code_challenge: 'a'.repeat(43), code_challenge_method: 'S256' })
  const res = await page.goto(`${online.url}/authorize?${q}`)
  expect(res!.headers()['content-security-policy']).toContain("default-src 'none'; style-src 'unsafe-inline'")
  await expect(page.getByRole('heading')).toHaveText('connect 127.0.0.1')
  await page.getByLabel('passphrase').fill(PASS)
  await page.getByRole('button', { name: 'connect' }).click()
  await page.waitForURL(/127\.0\.0\.1:\d+\/back\?code=[^&]+&state=s&iss=/)
})
