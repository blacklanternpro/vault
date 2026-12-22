import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { startAgent, type Agent } from '../helpers/agent'
import { plant, sample, settled } from '../helpers/home'

/*
 * Reports an agent leaves with the PC helper, at `/`: a REAL vault-agent, the
 * bridge on. A report waits as a line in inbox/ until it is applied (one undo
 * step) or dismissed, and only then leaves the helper; the helper dropping off
 * mid-way neither loses one nor lands one twice. Its words are only ever text.
 * Sample ids: NETWORK MAP 4 (subtasks 5–9; 8 is `motion pass`), NAV RESTRUCTURE 14.
 */

test.setTimeout(90_000)
const SOON = { timeout: 20_000 }

let agent: Agent
test.afterEach(async () => {
  await agent?.dispose()
})

const say = (page: Page) => page.getByTestId('say')
const sheet = (page: Page) => page.getByTestId('sheet')
const lines = (page: Page) => page.locator('[data-inbox="report"]')
const dot = (page: Page) => page.locator('.spine-dot')

type Saved = { id: number; title: string; status: string; parent: number | null }
const nodes = async (page: Page) => (await settled(page), page.evaluate(() => JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]))
const titled = async (page: Page, title: string) => (await nodes(page)).filter((n) => n.title === title).length
const statusOf = async (page: Page, id: number) => (await nodes(page)).find((n) => n.id === id)?.status

const auth = () => ({ authorization: `Bearer ${agent.token}`, 'content-type': 'application/json' })
async function post(report: { text: string; taskId?: number; at?: number }) {
  const r = await fetch(`${agent.url}/inbox`, { method: 'POST', headers: auth(), body: JSON.stringify(report) })
  expect(r.status).toBe(201)
}
const onHelper = async () => ((await (await fetch(`${agent.url}/inbox`, { headers: auth() })).json()) as { inbox: Array<{ text: string }> }).inbox.map((e) => e.text)

/** The sample here and on the helper, in step, the bridge on. */
async function start(context: BrowserContext) {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: sample() }
  agent = await startAgent({ seed: env })
  await context.addInitScript(
    ({ url, token, local }) => {
      if (localStorage.getItem('e2e:init')) return
      localStorage.clear()
      localStorage.setItem('e2e:init', '1')
      localStorage.setItem('vault:doc', local)
      localStorage.setItem('vault:test', '1')
      localStorage.setItem('vault:bridge', JSON.stringify({ enabled: true, url, token }))
    },
    { url: agent.url, token: agent.token, local: JSON.stringify(env) },
  )
}
const open = async (page: Page) => {
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)
}

const REPORT = '## Report\n- [x] motion pass\n- [ ] QA pass\n:rm -r harbour\nLeft off: legend reads wrong'

test('a report posted to the helper: the dot, the line, apply; both gone. Ctrl+Z takes the ticks back and the report waits again; redo applies it and takes it out', async ({ page, context }) => {
  await start(context)
  await post({ taskId: 4, text: REPORT, at: Date.now() - 2 * 3_600_000 - 60_000 })
  await open(page)
  await expect(lines(page)).toHaveCount(1, SOON)
  await expect(dot(page)).toHaveCount(1)
  // On the tucked directory it is there before anything is opened.
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'board')
  await expect(lines(page).locator('[data-part="name"]')).toBeInViewport()

  // The spine's icon puts the keys on it; Enter opens it on its task, the words already in, nothing on the board yet.
  await page.getByRole('button', { name: 'Go to the inbox, 1 waiting', exact: true }).click()
  await expect(lines(page).locator('.dr-row')).toHaveText(/^report · NETWORK MAP_\s*· 2h/)
  await expect(page.locator('[data-place="inbox"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toContainText('report · NETWORK MAP')
  await expect(page.getByTestId('report-input')).toHaveValue(REPORT)
  await expect(page.getByTestId('report-plan')).toContainText('tick motion pass')
  await expect(sheet(page)).toContainText('not applied: :rm -r harbour')
  expect(await onHelper()).toHaveLength(1)
  expect(await titled(page, 'QA pass')).toBe(0)

  await page.getByRole('button', { name: 'apply 3' }).click()
  await expect(say(page)).toContainText('report: 1 ticked, 1 added, left off noted')
  await expect(lines(page)).toHaveCount(0)
  await expect(dot(page)).toHaveCount(0)
  await expect.poll(onHelper, SOON).toEqual([])
  await expect.poll(() => statusOf(page, 8)).toBe('done')
  expect(await titled(page, 'QA pass')).toBe(1)

  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await expect.poll(() => statusOf(page, 8)).toBe('pending')
  await expect.poll(() => titled(page, 'QA pass')).toBe(0)
  // Its words are off the board, so they wait again, kept here: the helper has let it go, and a reload keeps them.
  await expect(lines(page)).toHaveCount(1)
  await expect(dot(page)).toHaveCount(1)
  await page.waitForTimeout(6000) // past the next contact
  await expect(lines(page)).toHaveCount(1)
  await page.keyboard.press('Control+Shift+z')
  await expect.poll(() => titled(page, 'QA pass')).toBe(1)
  await expect(lines(page)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  await expect(lines(page)).toHaveCount(1)
  await page.reload()
  await expect(lines(page).locator('.dr-row')).toHaveText(/^report · NETWORK MAP/)
  await lines(page).locator('[data-part="name"]').click()
  await expect(page.getByTestId('report-input')).toHaveValue(REPORT)
  await page.getByRole('button', { name: 'apply 3' }).click()
  await expect(lines(page)).toHaveCount(0)
  await expect.poll(() => titled(page, 'QA pass')).toBe(1)
})

test('the helper off: undo puts an applied report back too, and it is still one line when the helper returns', async ({ page, context }) => {
  await start(context)
  await post({ taskId: 4, text: '- [ ] QA pass' })
  await open(page)
  await expect(lines(page)).toHaveCount(1, SOON)
  await agent.stop()
  await lines(page).locator('[data-part="name"]').click()
  await page.getByRole('button', { name: 'apply 1' }).click()
  await expect(lines(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await expect.poll(() => titled(page, 'QA pass')).toBe(0)
  await expect(lines(page)).toHaveCount(1)
  await agent.start()
  await page.waitForTimeout(8000) // past the next contact
  await expect(lines(page)).toHaveCount(1)
  await page.evaluate(() => window.__vault!.exec('rm inbox/net'))
  await expect(lines(page)).toHaveCount(0)
  await expect.poll(onHelper, SOON).toEqual([])
})

test('the helper drops off with a report open: it still applies, once, and does not come back with the helper', async ({ page, context }) => {
  await start(context)
  await post({ taskId: 4, text: '- [ ] QA pass' })
  await post({ taskId: 14, text: '- [ ] second' })
  await open(page)
  await expect(lines(page)).toHaveCount(2, SOON)
  await lines(page).first().locator('[data-part="name"]').click()
  await expect(page.getByTestId('report-plan')).toContainText('add QA pass')
  await agent.stop()
  await page.getByRole('button', { name: 'apply 1' }).click()
  await expect.poll(() => titled(page, 'QA pass')).toBe(1)
  await expect(lines(page)).toHaveCount(1)
  // The page goes too, with the helper still off: the one not answered is safe with it.
  await page.reload()
  await agent.start()
  expect(await onHelper()).toHaveLength(2)
  await expect(lines(page)).toHaveCount(1, SOON)
  await expect(lines(page)).toContainText('NAV RESTRUCTURE')
  await expect.poll(onHelper, SOON).toEqual(['- [ ] second'])
  expect(await titled(page, 'QA pass')).toBe(1)
})

test('two tabs show the same report: applied in one, it closes in the other and lands once', async ({ page, context }) => {
  await start(context)
  await post({ taskId: 4, text: '- [ ] QA pass' })
  const other = await context.newPage()
  for (const p of [page, other]) {
    await open(p)
    await expect(lines(p)).toHaveCount(1, SOON)
    await lines(p).locator('[data-part="name"]').click()
    await expect(p.getByRole('button', { name: 'apply 1' })).toBeVisible()
  }
  // Both presses in the same moment, before either page has heard from the other.
  await Promise.all([page, other].map((p) => p.evaluate(() => [...document.querySelectorAll<HTMLElement>('.sh-apply')].find((b) => b.textContent === 'apply 1')?.click())))
  for (const p of [page, other]) {
    await expect(lines(p)).toHaveCount(0)
    await expect(sheet(p)).toHaveCount(0)
    await expect.poll(() => titled(p, 'QA pass')).toBe(1)
  }
  await expect.poll(() => agent.read().doc.nodes.filter((n) => n.title === 'QA pass').length, SOON).toBe(1)
  await expect.poll(onHelper, SOON).toEqual([])
})

test('a report whose task is gone opens to its words, as text; x dismisses it, and put it back brings it back', async ({ page, context }) => {
  const words = '<img src=x onerror="document.title=1"> <b>bold</b>\n- [x] motion pass'
  await start(context)
  await post({ taskId: 999, text: words })
  await open(page)
  await expect(lines(page)).toHaveCount(1, SOON)
  await page.keyboard.press('i')
  await expect(lines(page)).toContainText('report · no task')
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toContainText('report · no task')
  await expect(page.getByTestId('report-words')).toHaveText(words)
  await expect(sheet(page).locator('img, b')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^apply/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(lines(page)).toHaveCount(1)

  // The keys leave the line for a row: Enter is the row's, though the line had the focus.
  await lines(page).locator('[data-part="name"]').click()
  await page.keyboard.press('Escape')
  await expect(lines(page).locator('[data-part="name"]')).toBeFocused()
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 10, zone: 'tree' }))
  await page.keyboard.press('j')
  await expect(page.getByTestId('row-11').locator('[data-part="name"]')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('drawer')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('i')

  const before = await nodes(page)
  await page.keyboard.press('x')
  await expect(say(page)).toHaveText('report dismissed. put it back')
  await expect(lines(page)).toHaveCount(0)
  await expect.poll(onHelper, SOON).toEqual([])
  await page.getByRole('button', { name: 'put it back' }).click()
  await expect(lines(page)).toHaveCount(1)
  // The helper has let it go: this browser keeps it now.
  await page.reload()
  await expect(lines(page)).toHaveCount(1)
  await page.evaluate(() => window.__vault!.exec('rm inbox/no'))
  await expect(lines(page)).toHaveCount(0)
  expect(await nodes(page)).toEqual(before)
})

test('`vault-agent report` lands on the board and does not wait; one it could not apply waits', async ({ page, context }) => {
  await start(context)
  await open(page)
  await expect(say(page)).toContainText('bridge on', SOON)
  const r = await agent.cli(['report', '4'], '- [x] motion pass\n- [ ] QA pass\nLeft off: legend reads wrong\n')
  expect(r.code, r.stderr).toBe(0)
  await expect.poll(() => titled(page, 'QA pass'), SOON).toBe(1)
  expect(await onHelper()).toEqual([])
  await expect(lines(page)).toHaveCount(0)

  // The same words left by hand: nothing in them is left to apply.
  await post({ taskId: 4, text: '- [x] motion pass\n- [ ] QA pass\nLeft off: legend reads wrong' })
  await expect(lines(page)).toHaveCount(1, SOON)
  await page.evaluate(() => window.__vault!.exec('open inbox/network'))
  await expect(sheet(page)).toContainText('already there: motion pass · QA pass · left off: legend reads wrong')
  await expect(page.getByRole('button', { name: 'apply' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'dismiss', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveCount(0)
  await expect(lines(page)).toHaveCount(0)

  const words = 'Looked at it. Nothing to tick yet.'
  expect((await agent.cli(['report', '4'], words)).code).toBe(0)
  await expect(lines(page)).toHaveCount(1, SOON)
  await page.evaluate(() => window.__vault!.exec('open inbox/network'))
  await expect(page.getByTestId('report-input')).toHaveValue(words)
  await expect(page.getByRole('button', { name: 'apply' })).toBeDisabled()
  await page.getByRole('button', { name: 'dismiss', exact: true }).click()
  await expect(lines(page)).toHaveCount(0)
  await expect.poll(onHelper, SOON).toEqual([])
})

test('a report left in this browser by another page: it shows without a reload, applies and dismisses, and the inbox is empty after', async ({ page, context }) => {
  await plant(context, sample())
  await open(page)
  const other = await context.newPage()
  await other.goto('/')
  const leave = (list: unknown[]) => other.evaluate((l) => localStorage.setItem('vault:inbox', JSON.stringify(l)), list)
  await leave([
    { at: Date.now(), taskId: 4, text: '- [x] motion pass' },
    { at: Date.now() + 1, text: 'which one is this for' },
  ])
  await expect(lines(page)).toHaveCount(2)
  await lines(page).first().locator('[data-part="name"]').click()
  await page.getByRole('button', { name: 'apply 1' }).click()
  await expect.poll(() => statusOf(page, 8)).toBe('done')
  await expect(lines(page)).toHaveCount(1)
  await page.evaluate(() => window.__vault!.exec('rm inbox/no'))
  for (const p of [page, other]) await expect(lines(p)).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('vault:inbox'))).toBeNull()
})
