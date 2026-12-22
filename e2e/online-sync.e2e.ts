import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { DOC_SCHEMA } from '../src/model/doc'
import type { Doc } from '../src/model/types'
import { MAX_BOARD_BYTES } from '../wire/store'
import { startAgent } from './helpers/agent'
import { callTool, connectClaude } from './helpers/claude'
import { plant, sample, settled } from './helpers/home'
import { startOnline, type Online } from './helpers/online'

/*
 * The browser side of the online board: the built app, two browsers, a real
 * MCP client and VAULT's own functions over a board in memory. What a person
 * would do is done by hand (the sheet, the form); the 30 s pull is hurried
 * along by coming back to the tab.
 */

const PASS = 'a passphrase for tests'
let online: Online
test.beforeEach(async () => {
  online = await startOnline(0, PASS)
})
test.afterEach(() => online.close())

const sheet = (page: Page) => page.getByTestId('sheet')
const say = (page: Page) => page.getByTestId('say')
const open = (page: Page, kind: string) => page.evaluate((k) => window.__vault!.send({ type: 'sheet', sheet: { kind: k } }), kind)
const exec = (page: Page, line: string) => page.evaluate((l) => window.__vault!.exec(l), line)
const boardOf = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc') ?? '{"doc":{"nodes":[],"notes":[],"events":[]}}') as { doc: Doc }).doc))
const titles = (d: Doc) => d.nodes.map((n) => n.title)
const onlineTitles = async () => titles((await online.board()).doc)
const snaps = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:backups') ?? '[]') as { doc: Doc }[]).map((b) => b.doc.nodes.map((n) => n.title)))

/** Back to the tab: what pulls between the 30 s ones. */
const look = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('focus')))
async function until<T>(page: Page, read: () => Promise<T>) {
  return expect.poll<T>(async () => (await look(page), read()), { timeout: 20_000, intervals: [300, 800, 1600] })
}

/** A browser with `doc` saved in it (none: the untouched sample), at the online site. */
async function visit(ctx: BrowserContext, doc?: Doc): Promise<Page> {
  if (doc) await plant(ctx, doc)
  else await ctx.addInitScript(() => localStorage.setItem('vault:test', '1'))
  const page = await ctx.newPage()
  await page.goto(online.url)
  await page.waitForFunction(() => window.__vault !== undefined)
  return page
}

/** Signs in as Jake does. */
async function signIn(page: Page, passphrase = PASS) {
  await open(page, 'online')
  await page.getByLabel('passphrase').fill(passphrase)
  await page.getByRole('button', { name: 'sign in' }).click()
}

/** Signed in, and past the first question. */
async function join(page: Page, answer: 'put this board online' | 'take the online board') {
  await signIn(page)
  await page.getByRole('button', { name: answer }).click()
  await expect(say(page)).toContainText(answer.startsWith('put') ? 'this board is online' : 'took the online board')
  await page.evaluate(() => window.__vault!.send({ type: 'sheet', sheet: null }))
}

test('a site with no online board says so in one line, and is never asked until the sheet opens', async ({ page, context }) => {
  const asked: string[] = []
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/api') && asked.push(r.url()))
  await plant(context, sample())
  await page.goto('/')
  await page.waitForFunction(() => window.__vault !== undefined)
  await page.waitForTimeout(500)
  expect(asked).toEqual([])
  for (const kind of ['online', 'claude']) {
    await open(page, kind)
    await expect(page.getByTestId('online-none')).toHaveText('no online board is set up for this site.')
    await expect(sheet(page).locator('.sh-body > *')).toHaveCount(1)
  }
})

test('signing in is a real password form, and the passphrase is kept nowhere', async ({ page: _, context }) => {
  const page = await visit(context, sample())
  await open(page, 'online')
  const field = page.getByLabel('passphrase')
  await expect(field).toBeFocused()
  await expect(field).toHaveAttribute('type', 'password')
  await expect(field).toHaveAttribute('autocomplete', 'current-password')
  const form = page.getByTestId('signin')
  expect(await form.evaluate((f: HTMLFormElement) => [f.method, new URL(f.action).pathname, f.elements.namedItem('username') !== null])).toEqual(['post', '/api/session', true])
  await field.fill('not the passphrase')
  await field.press('Enter')
  await expect(page.getByTestId('signin-word')).toHaveText('wrong passphrase.')
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await field.fill(PASS)
  await field.press('Enter')
  await expect(page.getByTestId('choice')).toBeVisible()
  await page.getByRole('button', { name: 'put this board online' }).click()
  await expect(say(page)).toContainText('this board is online · 31 rows')
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.documentElement.outerHTML, location.href]))
  expect(kept).not.toContain(PASS)
  expect(JSON.stringify([...online.store.files.values()])).not.toContain(PASS)
})

test('first connection: put this board online, then a second browser takes it, and each keeps the other as a snapshot', async ({ browser }) => {
  const a = await visit(await browser.newContext(), sample())
  await signIn(a)
  await expect(a.getByTestId('choice')).toContainText('this browser: 31 rows · saved')
  await expect(a.getByTestId('choice')).toContainText('online: nothing yet')
  await expect(a.getByRole('button', { name: 'take the online board' })).toHaveCount(0)
  await a.getByRole('button', { name: 'put this board online' }).click()
  await expect.poll(onlineTitles).toContain('NETWORK MAP')

  const other: Doc = { nodes: [{ id: 1, title: 'paddock', status: 'none', parent: null }, { id: 2, title: 'FENCES', status: 'pending', parent: 1 }], notes: [], events: [] }
  const b = await visit(await browser.newContext(), other)
  await signIn(b)
  await expect(b.getByTestId('choice')).toContainText('this browser: 2 rows · saved')
  await expect(b.getByTestId('choice')).toContainText('online: 31 rows · saved')
  // Nothing has moved either way while the question stands.
  expect(titles(await boardOf(b))).toEqual(['paddock', 'FENCES'])
  expect(await onlineTitles()).not.toContain('FENCES')
  await b.getByRole('button', { name: 'take the online board' }).click()
  await expect(say(b)).toHaveText(/took the online board · 31 rows\. yours is in snapshots/)
  await expect.poll(async () => titles(await boardOf(b))).toContain('NETWORK MAP')
  expect(titles(await boardOf(b))).not.toContain('FENCES')
  expect(await snaps(b)).toContainEqual(['paddock', 'FENCES'])
  // Undo does not reach back over it: that would push the old board over the online one.
  await b.keyboard.press('Control+z')
  await b.waitForTimeout(2500)
  expect(await onlineTitles()).toContain('NETWORK MAP')

  const c = await visit(await browser.newContext(), other)
  await signIn(c)
  await c.getByRole('button', { name: 'put this board online' }).click()
  await expect.poll(onlineTitles).toEqual(['paddock', 'FENCES'])
  // Kept once the online board has taken this one: a moment after it is there to see.
  await expect.poll(async () => (await snaps(c)).some((s) => s.includes('NETWORK MAP'))).toBe(true)
})

test('an online board that changes while the question stands is asked about again, never written over', async ({ context, page: _ }) => {
  await online.change(() => ({ nodes: [{ id: 1, title: 'harbour', status: 'none', parent: null }], notes: [], events: [] }))
  const page = await visit(context, sample())
  await signIn(page)
  await expect(page.getByTestId('choice')).toContainText('online: 1 row ')
  await online.change((d) => ({ ...d, nodes: [...d.nodes, { id: 2, title: 'NEW FROM CLAUDE', status: 'pending', parent: 1 }] }))
  await page.getByRole('button', { name: 'put this board online' }).click()
  await expect(page.getByTestId('choice')).toContainText('the online board changed while you were reading')
  await expect(page.getByTestId('choice')).toContainText('online: 2 rows')
  expect(await onlineTitles()).toContain('NEW FROM CLAUDE')
})

test('review focus 4: the untouched sample can only take, or start an empty board; it never goes online', async ({ browser }) => {
  const a = await visit(await browser.newContext())
  await signIn(a)
  await expect(a.getByTestId('choice')).toContainText('this browser: only the sample board')
  await expect(a.getByRole('button', { name: 'put this board online' })).toHaveCount(0)
  expect((await online.board()).rev).toBe(0)
  await a.getByRole('button', { name: 'start with an empty board' }).click()
  await expect.poll(async () => (await online.board()).rev).toBe(1)
  expect(await onlineTitles()).toEqual([])
  await expect.poll(async () => titles(await boardOf(a))).toEqual([])

  await online.change(() => sample())
  const b = await visit(await browser.newContext())
  await signIn(b)
  await expect(b.getByTestId('choice')).toContainText('online: 31 rows')
  await expect(b.getByRole('button', { name: /empty|put/ })).toHaveCount(0)
  await b.getByRole('button', { name: 'take the online board' }).click()
  await expect.poll(async () => titles(await boardOf(b))).toContain('NETWORK MAP')
  await b.waitForTimeout(2500)
  expect((await online.board()).rev).toBe(2)
  expect(await onlineTitles()).not.toContain('SITE REDESIGN')
})

test('review focus 1: Jake edits offline on two devices while Claude pushes; nothing is lost and his version stands', async ({ browser }) => {
  const [ca, cb] = [await browser.newContext(), await browser.newContext()]
  const a = await visit(ca, sample())
  await join(a, 'put this board online')
  const b = await visit(cb, sample())
  await signIn(b)
  // The same board on both sides needs no question.
  await expect(b.getByTestId('online-state')).toContainText('on · saved')
  const { client } = await connectClaude(online.url, PASS)

  await ca.setOffline(true)
  await cb.setOffline(true)
  await exec(a, 'touch harbour/FROM THE PC')
  await exec(a, 'next harbour/network "call from the pc"')
  await exec(a, 'due harbour/sales 2027-03-01')
  await exec(b, 'touch ledger/FROM THE PHONE')
  await exec(b, 'due harbour/sales 2027-04-01')
  await exec(b, 'rm vault/phone')
  await callTool(client, 'vault_push', { folder: 'harbour', agreed: true, tasks: [{ title: 'FROM CLAUDE', subtasks: ['one', 'two'] }, { title: 'NETWORK MAP', next: 'claude has a next step', subtasks: ['legend'] }] })
  await open(a, 'online')
  await look(a)
  await expect(a.getByTestId('online-state')).toHaveText(/^offline · \d changes waiting$/, { timeout: 15_000 })

  await ca.setOffline(false)
  await (await until(a, onlineTitles)).toContain('FROM THE PC')
  await cb.setOffline(false)
  await (await until(b, onlineTitles)).toContain('FROM THE PHONE')
  const all = ['FROM THE PC', 'FROM THE PHONE', 'FROM CLAUDE', 'one', 'two', 'legend']
  for (const page of [a, b]) await (await until(page, async () => titles(await boardOf(page)))).toEqual(expect.arrayContaining(all))
  const now = (await online.board()).doc
  expect(titles(now)).toEqual(expect.arrayContaining(all))
  expect(titles(now)).not.toContain('PHONE APP')
  // Claude's next step met a field Jake had filled meanwhile: his stands, and nothing of Claude's is written over it.
  expect(now.nodes.find((n) => n.title === 'NETWORK MAP')!.next).toBe('call from the pc')
  // The two devices clashed: each was told, or has the other's in snapshots.
  expect(['2027-03-01', '2027-04-01']).toContain(now.nodes.find((n) => n.title === 'SALES DECK')!.due)
  await expect(b.locator('.pr')).toContainText('you and the online board both changed SALES DECK. kept yours; theirs is in snapshots')
  await client.close()
})

test('review focus 2: wrong passphrases arriving together are counted one by one, the sheet says it is locked, and a signed-in browser unlocks it', async ({ browser }) => {
  const a = await visit(await browser.newContext(), sample())
  await join(a, 'put this board online')
  const b = await visit(await browser.newContext(), sample())
  const got = await b.evaluate(async () => Promise.all(Array.from({ length: 12 }, (_, i) => fetch('/api/session', { method: 'POST', body: JSON.stringify({ passphrase: `wrong ${i}` }) }).then((r) => r.status))))
  expect(got.filter((s) => s === 401).length).toBeLessThanOrEqual(4)
  expect(got.every((s) => s === 401 || s === 429)).toBe(true)
  await signIn(b)
  await expect(b.getByTestId('signin-word')).toHaveText(/^too many wrong\. locked for 1[45] min\.$/)
  await open(a, 'online')
  await expect(sheet(a)).toContainText('new sign-ins are locked until')
  await sheet(a).getByRole('button', { name: 'unlock' }).click()
  await expect(sheet(a)).not.toContainText('locked until')
  await signIn(b)
  await expect(b.getByTestId('online-state')).toContainText('on · saved')
})

test('review focus 3: a code works once; a refresh sent again within a minute gets the same answer, and later ends that sign-in', async ({ context, page: _ }) => {
  const page = await visit(context, sample())
  await join(page, 'put this board online')
  const { client, signing } = await connectClaude(online.url, PASS)
  const token = async (body: Record<string, string>) => {
    const res = await fetch(`${online.url}/token`, { method: 'POST', body: new URLSearchParams(body) })
    return { status: res.status, body: (await res.json()) as Record<string, string> }
  }
  const { client_id } = (signing.clientInformation() as { client_id: string })!
  const resource = `${online.url}/api/mcp`
  const again = await token({ grant_type: 'authorization_code', code: signing.callback!.get('code')!, code_verifier: signing.codeVerifier(), client_id, redirect_uri: signing.redirectUrl, resource })
  expect(again.status).toBe(400)
  const refresh_token = (signing.tokens() as { refresh_token: string }).refresh_token
  const [one, two] = [await token({ grant_type: 'refresh_token', refresh_token, client_id, resource }), await token({ grant_type: 'refresh_token', refresh_token, client_id, resource })]
  expect([one.status, two.status]).toEqual([200, 200])
  await open(page, 'claude')
  await expect(page.getByTestId('step-2')).toContainText('done')
  online.ahead(61_000)
  expect((await token({ grant_type: 'refresh_token', refresh_token, client_id, resource })).status).toBe(400)
  await expect(page.getByTestId('step-2')).not.toContainText('done', { timeout: 10_000 })
  await client.close().catch(() => {})
})

const stands = (page: Page) => page.getByTestId('stands')

for (const [how, word, first] of [['missing', 'missing', 'news'], ['missing', 'missing', 'work'], ['empty', 'damaged', 'news'], ['damaged', 'damaged', 'work']] as const) {
  test(`review focus 5: an online board that is ${how} is said to be, work goes on here, and this board puts it right (${first} first)`, async ({ context, page: _ }) => {
    const page = await visit(context, sample())
    await join(page, 'put this board online')
    // A second save an hour on, so there is a kept copy behind the board.
    online.ahead(3_700_000)
    await exec(page, 'touch harbour/SECOND SAVE')
    await expect.poll(onlineTitles, { timeout: 10_000 }).toContain('SECOND SAVE')
    if (how === 'missing') await online.lose()
    else online.store.force('vault/board.json', how === 'empty' ? '' : '{"rev":2,"doc":{"nodes":[')
    const said = `the online board is ${word}. yours is safe here`
    const work = async () => {
      await exec(page, 'touch harbour/STILL WORKING')
      await expect(say(page)).toContainText('touch harbour/STILL WORKING')
    }
    if (first === 'work') await work()
    await (await until(page, () => stands(page).count())).toBe(1)
    // The receipt has its moment, and the news is there again after it.
    if (first === 'news') {
      await work()
      await expect(stands(page)).toHaveCount(0)
    }
    await expect(stands(page)).toContainText(said, { timeout: 15_000 })
    await expect.poll(async () => titles(await boardOf(page))).toContain('STILL WORKING')
    await stands(page).getByRole('button', { name: 'look' }).click()
    await expect(page.getByTestId('online-state')).toHaveText(`${word} · yours is safe here`)
    await page.getByRole('button', { name: 'put this board back online' }).click()
    await expect(say(page)).toContainText('this board is back online · 33 rows')
    await page.evaluate(() => window.__vault!.send({ type: 'sheet', sheet: null }))
    await expect(stands(page)).toHaveCount(0)
    expect(await onlineTitles()).toEqual(expect.arrayContaining(['NETWORK MAP', 'SECOND SAVE', 'STILL WORKING']))
  })
}

for (const width of [1440, 390]) {
  test(`what stands comes back after every receipt, is read out once, never stacks and leaves the find field its room (${width})`, async ({ browser }) => {
    test.setTimeout(90_000)
    const ctx = await browser.newContext({ viewport: { width, height: 844 } })
    const page = await visit(ctx, sample())
    await join(page, 'put this board online')
    await page.evaluate(() => {
      const said = document.querySelector('[data-testid="stands-said"]')!
      const w = window as unknown as { told: string[] }
      w.told = []
      new MutationObserver(() => w.told.push(said.textContent ?? '')).observe(said, { childList: true, characterData: true, subtree: true })
    })
    // Signed out from elsewhere.
    online.store.force('vault/auth.json', JSON.stringify({ ...(JSON.parse(online.store.files.get('vault/auth.json')!.text) as object), signIns: [] }))
    await (await until(page, () => stands(page).count())).toBe(1)
    const field = page.getByTestId('prompt-input')
    for (const name of ['ONE', 'TWO']) {
      await exec(page, `touch harbour/${name}`)
      await expect(say(page)).toContainText(`touch harbour/${name}`)
      await expect(stands(page)).toHaveCount(0)
      expect((await field.boundingBox())!.width).toBeGreaterThan(60)
      await expect(stands(page)).toContainText('online: this sign-in has ended', { timeout: 12_000 })
      await expect(stands(page).getByRole('button', { name: 'sign in' })).toBeInViewport({ ratio: 1 })
      await expect(say(page)).toHaveText('')
      expect((await field.boundingBox())!.width).toBeGreaterThan(60)
    }
    // Typing has the line to itself.
    await field.fill('network')
    await expect(stands(page)).toHaveCount(0)
    await field.fill('')
    await expect(stands(page)).toHaveCount(1)
    // A save this browser refuses is worse, and stays over it.
    await page.evaluate(() => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'vault:doc') throw new DOMException('full', 'QuotaExceededError')
        return set.call(this, key, value)
      }
    })
    await exec(page, 'touch harbour/THREE')
    await expect(say(page)).toContainText('not saved: this browser refused the write')
    await page.waitForTimeout(9000)
    await expect(say(page)).toContainText('not saved: this browser refused the write')
    await expect(stands(page)).toHaveCount(0)
    expect(await page.evaluate(() => (window as unknown as { told: string[] }).told)).toEqual(['online: this sign-in has ended. sign in again to sync'])
    await ctx.close()
  })
}

test('a lost board is still lost while the connection is away', async ({ context, page: _ }) => {
  const page = await visit(context, sample())
  await join(page, 'put this board online')
  online.ahead(3_700_000)
  await exec(page, 'touch harbour/SECOND SAVE')
  await expect.poll(onlineTitles, { timeout: 10_000 }).toContain('SECOND SAVE')
  await online.lose()
  await (await until(page, () => stands(page).count())).toBe(1)
  await context.setOffline(true)
  await (await until(page, () => say(page).textContent())).toContain('offline · working locally')
  await expect(stands(page)).toContainText('the online board is missing', { timeout: 12_000 })
})

test('a sign-in ended from another device: said once, work goes on, and signing in again sends what waited', async ({ browser }) => {
  const a = await visit(await browser.newContext(), sample())
  await join(a, 'put this board online')
  const b = await visit(await browser.newContext(), sample())
  await signIn(b)
  await expect(b.getByTestId('online-state')).toContainText('on · saved')
  await open(a, 'online')
  await expect(a.getByTestId('signins').getByRole('button', { name: /^End the sign-in/ })).toHaveCount(1)
  await a.getByRole('button', { name: /^End the sign-in/ }).click()
  await expect(a.getByTestId('signins').getByRole('button', { name: /^End the sign-in/ })).toHaveCount(0)

  await exec(b, 'touch harbour/WHILE OUT')
  await expect(b.getByTestId('online-state')).toHaveText('signed out · 1 change waiting', { timeout: 10_000 })
  await expect(b.locator('.pr')).toContainText('online: this sign-in has ended. sign in again to sync')
  await exec(b, 'touch harbour/STILL OUT')
  await expect.poll(async () => titles(await boardOf(b))).toContain('STILL OUT')
  expect(await onlineTitles()).not.toContain('WHILE OUT')
  await b.getByLabel('passphrase').fill(PASS)
  await b.getByLabel('passphrase').press('Enter')
  // It knows the online board already: no question, and both rows go.
  await expect.poll(onlineTitles).toEqual(expect.arrayContaining(['WHILE OUT', 'STILL OUT']))
  await expect(b.getByTestId('choice')).toHaveCount(0)
})

test('a board too big, a newer format and a server that fails each have their own words, and none stops work here', async ({ context, page: _ }) => {
  const page = await visit(context, sample())
  await join(page, 'put this board online')
  await open(page, 'online')
  const state = page.getByTestId('online-state')
  let n = 0
  const work = async () => {
    const name = `WORK ${++n}`
    await exec(page, `touch harbour/"${name}"`)
    await expect.poll(async () => titles(await boardOf(page))).toContain(name)
  }

  online.store.before = () => {
    throw new Error('the store is away')
  }
  await work()
  await expect(state).toHaveText(/^no answer · \d changes? waiting$/, { timeout: 10_000 })
  await expect(page.locator('.pr')).toContainText("the online board isn't answering. working locally")
  online.store.before = null
  await (await until(page, onlineTitles)).toContain('WORK 1')
  await expect(state).toContainText('on · saved')

  await page.route('**/api/board*', async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()).replace(/"schema":\d+/, `"schema":${DOC_SCHEMA + 1}`) })
  })
  await work()
  await expect(state).toHaveText(/^reload the page · \d changes? waiting$/, { timeout: 10_000 })
  await expect(page.locator('.pr')).toContainText('this page is older than the online board. reload it')
  await page.unroute('**/api/board*')
  await (await until(page, onlineTitles)).toContain('WORK 2')

  await page.route('**/api/board', (route) => (route.request().method() === 'PUT' ? route.fulfill({ status: 413, contentType: 'application/json', body: '{"error":"the board is over 4 MB"}' }) : route.continue()))
  await work()
  await expect(state).toHaveText(/^too big · \d changes? waiting$/, { timeout: 10_000 })
  await expect(page.locator('.pr')).toContainText('too big to go online: over 4 MB. working locally')
  // What Claude adds still comes in.
  await online.change((d) => ({ ...d, nodes: [...d.nodes, { id: 900, title: 'STILL COMES IN', status: 'pending', parent: 1 }] }))
  await (await until(page, async () => titles(await boardOf(page)))).toContain('STILL COMES IN')
  await page.unroute('**/api/board')
  await work()
  await expect.poll(onlineTitles, { timeout: 10_000 }).toEqual(expect.arrayContaining(['WORK 3', 'WORK 4']))
  expect(MAX_BOARD_BYTES).toBe(4 * 1024 * 1024)
})

test('two tabs of one browser: one pull does for both, a change goes once, and a hidden tab does not pull', async ({ context, page: _ }) => {
  // Once for the browser, not once a tab as `plant` does.
  await context.addInitScript((body) => localStorage.getItem('vault:doc') ?? localStorage.setItem('vault:doc', body), JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc: sample() }))
  // Before the pages load, so the app's own timers are the ones that are moved on.
  // One clock for both: it is the context's.
  await context.clock.install()
  const one = await visit(context)
  await join(one, 'put this board online')
  const two = await context.newPage()
  const calls: string[] = []
  context.on('request', (r) => new URL(r.url()).pathname === '/api/board' && calls.push(r.method()))
  await two.goto(online.url)
  await expect.poll(() => calls.length).toBe(1)
  calls.length = 0
  await exec(one, 'touch harbour/ONCE')
  await context.clock.runFor(2500)
  await expect.poll(async () => (await onlineTitles()).filter((t) => t === 'ONCE').length).toBe(1)
  const rev = (await online.board()).rev
  await context.clock.runFor(3000)
  await two.waitForTimeout(500)
  expect((await online.board()).rev).toBe(rev)
  expect(calls.filter((m) => m === 'PUT')).toHaveLength(1)
  await expect.poll(async () => titles(await boardOf(two))).toContain('ONCE')

  // Two minutes in view: a pull every 30 s between the two, not each.
  calls.length = 0
  for (let i = 0; i < 12; i++) await context.clock.runFor(10_000)
  await one.waitForTimeout(300)
  expect(calls.length).toBeGreaterThanOrEqual(3)
  expect(calls.length).toBeLessThanOrEqual(5)

  for (const p of [one, two])
    await p.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
  await one.waitForTimeout(300)
  calls.length = 0
  await context.clock.runFor(120_000)
  await one.waitForTimeout(300)
  expect(calls).toEqual([])
})

test('an earlier copy goes back for every device, and each keeps what it had', async ({ browser }) => {
  const a = await visit(await browser.newContext(), sample())
  await join(a, 'put this board online')
  const b = await visit(await browser.newContext(), sample())
  await signIn(b)
  await expect(b.getByTestId('online-state')).toContainText('on · saved')
  online.ahead(3_700_000)
  await exec(a, 'touch harbour/AFTER THE COPY')
  await expect.poll(onlineTitles, { timeout: 10_000 }).toContain('AFTER THE COPY')
  await (await until(b, async () => titles(await boardOf(b)))).toContain('AFTER THE COPY')
  await open(a, 'online')
  await a.getByTestId('sheet-copy-1').click()
  await expect(a.locator('.pr')).toContainText('the online board went back to an earlier copy. yours is in snapshots')
  expect(await onlineTitles()).not.toContain('AFTER THE COPY')
  await expect.poll(async () => titles(await boardOf(a))).not.toContain('AFTER THE COPY')
  await (await until(b, async () => titles(await boardOf(b)))).not.toContain('AFTER THE COPY')
  await expect(b.locator('.pr')).toContainText('the online board went back to an earlier copy. yours is in snapshots')
  for (const page of [a, b]) expect((await snaps(page))[0]).toContain('AFTER THE COPY')
})

test('the PC helper and the online board together: Claude pushes through one while an agent reports through the other', async ({ context, page: _ }) => {
  const agent = await startAgent({ seed: { app: 'vault', version: 1, savedAt: 1, rev: 1, doc: sample() }, origins: [online.url] })
  try {
    await plant(context, sample())
    const page = await context.newPage()
    // The page may only reach the helper at its own two addresses, so this one is stood in for there.
    await page.route('http://localhost:7331/**', async (route) => {
      const r = route.request()
      const res = await fetch(r.url().replace('http://localhost:7331', agent.url), { method: r.method(), headers: { ...r.headers(), host: `127.0.0.1:${agent.port}`, origin: online.url }, body: r.postData() ?? undefined })
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: res.status === 204 ? undefined : await res.text() })
    })
    await page.goto(online.url)
    await page.evaluate((token) => localStorage.setItem('vault:bridge', JSON.stringify({ enabled: true, url: 'http://localhost:7331', token })), agent.token)
    await page.reload()
    await expect(say(page)).toContainText('bridge on', { timeout: 10_000 })
    await join(page, 'put this board online')
    const { client } = await connectClaude(online.url, PASS)

    // Both at once, so both hand out the same next id.
    const [receipt, cli] = await Promise.all([
      callTool(client, 'vault_push', { folder: 'harbour', agreed: true, tasks: [{ title: 'FROM CLAUDE', subtasks: ['edges', 'legend'] }] }),
      agent.cli(['report', 'NETWORK MAP'], '## Report\n- [x] motion pass\n- [ ] agent found this\nLeft off: nodes done'),
    ])
    expect(receipt).toContain('FROM CLAUDE')
    expect(cli.code, cli.stderr).toBe(0)
    const all = ['FROM CLAUDE', 'edges', 'legend', 'agent found this']
    await (await until(page, async () => titles(await boardOf(page)))).toEqual(expect.arrayContaining(all))
    await (await until(page, onlineTitles)).toEqual(expect.arrayContaining(all))
    await expect.poll(() => agent.read().doc.nodes.map((n) => n.title), { timeout: 20_000 }).toEqual(expect.arrayContaining(all))
    const rows = (d: { nodes: { id: number; title: string; parent: number | null; status: string }[] }) => d.nodes.map((n) => `${n.id} ${n.title} ${n.parent} ${n.status}`).sort()
    const here = rows(await boardOf(page))
    await expect.poll(async () => rows((await online.board()).doc)).toEqual(here)
    await expect.poll(() => rows(agent.read().doc), { timeout: 20_000 }).toEqual(here)
    // One id, one task: what Claude was told of online is what it still is.
    const map = (await online.board()).doc.nodes
    expect(new Set(map.map((n) => n.id)).size).toBe(map.length)
    expect(map.find((n) => n.title === 'motion pass')!.status).toBe('done')
    // Then it is quiet: neither side keeps the other busy.
    const [rev, file] = [(await online.board()).rev, agent.read().rev]
    await page.waitForTimeout(7000)
    expect([(await online.board()).rev, agent.read().rev]).toEqual([rev, file])
    await client.close()
  } finally {
    await agent.dispose()
  }
})

test('set up Claude: three steps, each copied with a press, and each done once the server says so', async ({ context, page: _ }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: online.url })
  const page = await visit(context, sample())
  await exec(page, 'connect claude')
  await expect(sheet(page)).toContainText('Once, then say “vault it” in any chat, phone or computer.')
  await expect(sheet(page)).toContainText('sign in here too, to see what is done.')
  await expect(sheet(page).getByText('done', { exact: true })).toHaveCount(0)
  const clip = () => page.evaluate(() => navigator.clipboard.readText())
  await page.getByRole('button', { name: 'copy the address' }).click()
  await expect(page.getByTestId('step-1')).toContainText('copied')
  expect(await clip()).toBe(`${online.url}/api/mcp`)
  await sheet(page).getByRole('button', { name: 'sign in' }).click()
  await page.getByLabel('passphrase').fill(PASS)
  await page.getByLabel('passphrase').press('Enter')
  await page.getByRole('button', { name: 'put this board online' }).click()
  await expect(say(page)).toContainText('this board is online')

  await open(page, 'claude')
  await expect(page.getByTestId('heard')).toHaveText('Not heard from Claude yet')
  const { client } = await connectClaude(online.url, PASS)
  await expect(page.getByTestId('step-1')).toContainText('done', { timeout: 10_000 })
  await expect(page.getByTestId('step-2')).toContainText('done')
  await expect(page.getByTestId('step-3')).not.toContainText('done')
  await page.getByRole('button', { name: 'copy a test line' }).click()
  expect(await clip()).toContain('Vault it')
  await callTool(client, 'vault_push', { folder: 'try it', agreed: true, tasks: [{ title: 'hello from Claude', subtasks: ['tick me'] }] })
  await expect(page.getByTestId('step-3')).toContainText('done', { timeout: 10_000 })
  await expect(page.getByTestId('heard')).toHaveText('Last heard from Claude just now')
  await page.getByRole('button', { name: 'Copy the nightly sweep' }).click()
  expect(await clip()).toContain('agreed: false')
  await page.getByRole('button', { name: 'Disconnect' }).click()
  await expect(page.getByTestId('step-1')).not.toContainText('done')
  await expect(callTool(client, 'vault_status')).rejects.toThrow()
  await client.close().catch(() => {})
})

test('what was typed 10 ms ago goes with a push, and is on disk before the push is remembered', async ({ page: _, context }) => {
  // Planted by hand, once: `plant` would clear the next tab's first load.
  const page = await visit(context)
  await page.evaluate((body) => localStorage.setItem('vault:doc', body), JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc: sample() }))
  await page.reload()
  await page.waitForFunction(() => window.__vault !== undefined)
  await join(page, 'put this board online')
  /** Types a row, and 10 ms later does what makes the page get in touch; true if the row was on disk by then. */
  const type = (name: string, then: 'hide' | 'close') =>
    page.evaluate(
      async ([name, then]) => {
        window.__vault!.exec(`touch vault/${name}`)
        await new Promise((r) => setTimeout(r, 10))
        const early = localStorage.getItem('vault:doc')!.includes(name)
        if (then === 'close') return early
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
        document.dispatchEvent(new Event('visibilitychange'))
        return early
      },
      [name, then],
    )
  expect(await type('JUST-TYPED', 'hide')).toBe(false)
  // Well inside the 2 s a change waits by itself: this is the push made on leaving.
  await expect.poll(onlineTitles, { timeout: 1500, intervals: [50] }).toContain('JUST-TYPED')
  // What is remembered as agreed is never ahead of the board on disk.
  const [disk, base] = await page.evaluate(() => [localStorage.getItem('vault:doc')!, JSON.stringify({ ...localStorage })])
  expect(disk).toContain('JUST-TYPED')
  expect(base).toContain('JUST-TYPED')

  await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }))
  expect(await type('JUST-CLOSED', 'close')).toBe(false)
  await page.close()
  const next = await context.newPage()
  await next.goto(online.url)
  await (await until(next, onlineTitles)).toContain('JUST-CLOSED')
})
