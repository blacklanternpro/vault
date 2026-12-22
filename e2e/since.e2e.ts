import AxeBuilder from '@axe-core/playwright'
import type { Client } from '@modelcontextprotocol/client'
import { expect, test, type Page } from '@playwright/test'
import type { Doc } from '../src/model/types'
import { callTool, connectClaude } from './helpers/claude'
import { plant, sample } from './helpers/home'
import { startOnline, type Online } from './helpers/online'

/*
 * While you were out: a real MCP client pushes, reports and asks while the
 * page is away; the line, the sheet, `u`, `U`, and that it does not nag.
 */

const PASS = 'a passphrase for tests'
let online: Online
let claude: Client
let page: Page

const sheet = () => page.getByTestId('sheet')
const say = () => page.getByTestId('say')
const lines = () => sheet().locator('[data-change]')
const doc = async () => (await online.board()).doc
const titles = (d: Doc) => d.nodes.map((n) => n.title)
const focus = () => page.evaluate(() => void window.dispatchEvent(new Event('focus')))
const row = (d: Doc, title: string) => d.nodes.find((n) => n.title === title)!

/** Away from the tab, or back at it. */
const away = (hidden: boolean) =>
  page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)

test.beforeEach(async ({ browser }, info) => {
  online = await startOnline(0, PASS)
  const ctx = await browser.newContext({ viewport: info.title.includes('390') ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
  await plant(ctx, sample())
  page = await ctx.newPage()
  await page.goto(online.url)
  await page.waitForFunction(() => window.__vault !== undefined)
  await page.evaluate(() => window.__vault!.exec('online'))
  await page.getByLabel('passphrase').fill(PASS)
  await page.getByLabel('passphrase').press('Enter')
  await page.getByRole('button', { name: 'put this board online' }).click()
  await expect(say()).toContainText('this board is online')
  await page.evaluate(() => window.__vault!.send({ type: 'sheet', sheet: null }))
  claude = (await connectClaude(online.url, PASS)).client
})
test.afterEach(async () => {
  await claude.close().catch(() => {})
  await page.context().close()
  await online.close()
})

/** Two hours of Claude, with the tab away: 2 tasks in a new folder, 1 subtask, 1 next step, 1 tick, 1 date that has to wait. */
async function night() {
  await away(true)
  await callTool(claude, 'vault_push', { folder: 'kiln', agreed: true, tasks: [{ title: 'GLAZE', subtasks: ['test tiles', 'order cobalt'] }, { title: 'FIRE' }] })
  await callTool(claude, 'vault_push', { folder: 'harbour', agreed: true, tasks: [{ title: 'NETWORK MAP', next: 'call petra', due: '2027-01-30', subtasks: ['legend'] }] })
  await callTool(claude, 'vault_report', { task: 'NETWORK MAP', done: ['motion pass'] })
  await page.waitForTimeout(1600)
  await away(false)
}

test('one line on the way back; the sheet lists it by folder; opened once, it is not said again', async () => {
  await night()
  await expect(say()).toHaveText('claude: 3 added, 1 changed, 1 ticked, 1 waiting', { timeout: 15_000 })
  await page.getByRole('button', { name: 'look' }).click()
  await expect(sheet()).toHaveAttribute('aria-label', 'While you were out')
  await expect(sheet().locator('h3')).toHaveText([/^kiln\/ 2$/, /^harbour\/ 4$/])
  await expect(lines()).toHaveText([/^\+GLAZE · 2 subtasks\d\d:\d\d$/, /^\+FIRE\d\d:\d\d$/, /^~NETWORK MAP · next call petra/, /^\+NETWORK MAP · legend/, /^xNETWORK MAP · motion pass/, /^\?NETWORK MAP · due .+ → 30 jan/])
  await expect(lines().first()).toBeFocused()
  await page.keyboard.press('x')

  // Away and back, and a reload: nothing more is said, and `since` still has the lot.
  await page.evaluate(() => window.__vault!.send({ type: 'say', say: null }))
  await away(true)
  await page.waitForTimeout(1600)
  await away(false)
  await page.waitForTimeout(1500)
  await expect(say()).toHaveText('')
  await page.reload()
  await page.waitForFunction(() => window.__vault !== undefined)
  await page.waitForTimeout(1500)
  await expect(say()).not.toContainText('claude:')
  await page.keyboard.press('Shift+O')
  await expect(lines()).toHaveCount(6)
})

test('a line not looked at is not said again after leaving, and Jake’s own work is never in it', async () => {
  await night()
  await expect(say()).toContainText('claude: 3 added', { timeout: 15_000 })
  await page.evaluate(() => window.__vault!.exec('touch harbour/MINE'))
  await page.waitForTimeout(3000)
  await page.reload()
  await page.waitForFunction(() => window.__vault !== undefined)
  await page.waitForTimeout(1500)
  await expect(say()).not.toContainText('claude:')
  await page.evaluate(() => window.__vault!.exec('since'))
  await expect(lines()).toHaveCount(6)
  await expect(sheet()).not.toContainText('MINE')
})

test('u takes one thing back and leaves what came after; the rest of the list keeps the keys; Ctrl+Z brings it back', async () => {
  await night()
  await expect(say()).toContainText('claude: 3 added', { timeout: 15_000 })
  // Jake's own, later, on the same task.
  await page.evaluate(() => window.__vault!.exec('leftoff harbour/network "nodes done"'))
  await page.keyboard.press('Shift+O')
  await expect(lines()).toHaveCount(6)
  for (const _ of [1, 2]) await page.keyboard.press('j')
  await page.keyboard.press('u')
  await expect(say()).toHaveText('took back: NETWORK MAP · next call petra · undo')
  await expect(lines()).toHaveCount(5)
  await expect(lines().nth(2)).toBeFocused()
  await expect.poll(async () => row(await doc(), 'NETWORK MAP').next, { timeout: 10_000 }).toBeUndefined()
  expect(row(await doc(), 'NETWORK MAP')).toMatchObject({ leftOff: 'nodes done' })
  expect(titles(await doc())).toContain('legend')
  // Claude is told no when it tries the same again.
  expect(await callTool(claude, 'vault_push', { folder: 'harbour', agreed: true, tasks: [{ title: 'NETWORK MAP', next: 'call petra' }] })).toContain('next already turned down')
  await page.keyboard.press('Control+z')
  await expect(lines()).toHaveCount(6)
  // One that waits is answered, not taken back.
  await lines().last().focus()
  await page.keyboard.press('u')
  await expect(say()).toHaveText('not taken back: it waits for your yes: y or n')
  await page.keyboard.press('n')
  await expect(lines()).toHaveCount(5)
})

test('what cannot be taken back cleanly says so and changes nothing; U is one undo step', async () => {
  await night()
  await expect(say()).toContainText('claude: 3 added', { timeout: 15_000 })
  await page.evaluate(() => window.__vault!.exec('rename kiln/glaze/test "tiles, all six"'))
  await page.keyboard.press('Shift+O')
  await sheet().getByRole('button', { name: 'Take back: GLAZE · 2 subtasks' }).click()
  await expect(say()).toHaveText('not taken back: you have worked on it since')
  await expect(lines()).toHaveCount(6)
  await lines().first().focus()
  await page.keyboard.press('Shift+U')
  await expect(say()).toHaveText('took back 4 · left 1: you have worked on it since · undo')
  await expect.poll(async () => titles(await doc()), { timeout: 10_000 }).not.toContain('FIRE')
  const now = await doc()
  expect(titles(now)).toEqual(expect.arrayContaining(['kiln', 'GLAZE', 'tiles, all six']))
  expect(titles(now)).not.toContain('legend')
  expect(row(now, 'motion pass').status).toBe('pending')
  await page.keyboard.press('Control+z')
  await expect.poll(async () => titles(await doc()), { timeout: 10_000 }).toEqual(expect.arrayContaining(['FIRE', 'legend']))
  expect(row(await doc(), 'motion pass').status).toBe('done')
  await expect(lines()).toHaveCount(6)
})

for (const width of [1440, 390]) {
  test(`at ${width} the three sheets have no accessibility faults, and nothing is cut off`, async () => {
    await night()
    await focus()
    for (const kind of ['since', 'online', 'claude']) {
      await page.evaluate((k) => window.__vault!.send({ type: 'sheet', sheet: { kind: k } }), kind)
      await page.waitForTimeout(900)
      // `aria-allowed-role`: the frame every sheet and the task card share is an <aside> that is a dialog.
      const { violations } = await new AxeBuilder({ page }).include('[data-testid="sheet"]').disableRules('aria-allowed-role').analyze()
      expect(violations.map((v) => `${kind}: ${v.id} ${v.nodes[0].html}`)).toEqual([])
      const box = (await sheet().boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(await sheet().locator('.sh-body').evaluate((el) => el.scrollWidth <= el.clientWidth), kind).toBe(true)
    }
  })
}
