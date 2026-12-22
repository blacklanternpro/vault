import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * The session clock: `s` (or `clock PATH`, or the task card's `start clock`)
 * runs it on the row's card, a live dot and the time on its row and card and
 * a dot on the spine's `_` mark; it ticks without redrawing anything else,
 * carries on across a reload (`vault:session`, shared with /classic/), and a
 * stop books the seconds (rounded, as /classic/ rounds them) to the task's
 * `spent` as one undo step. A board swap (import, restore) books it to the
 * outgoing board first and stops it; so does deleting the task it runs on.
 * Sample ids: harbour 1, NETWORK MAP 4, NAV RESTRUCTURE 14.
 */

const home = (page: Page) => page.getByTestId('home')
const say = (page: Page) => page.getByTestId('say')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const rowName = (page: Page, id: number) => row(page, id).locator('[data-part="name"]')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const exec = (page: Page, line: string) => page.evaluate((l) => window.__vault!.exec(l), line)

type Saved = { id: number; title: string; parent: number | null; status: string; spent?: number }
const nodeOf = async (page: Page, id: number) => (await settled(page), page.evaluate((id) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.id === id), id))

/** A clock on `id` started `ago` ms before the tab's first load, as a reload (or /classic/) leaves it. */
const running = (ctx: BrowserContext, id: number, ago: number) =>
  ctx.addInitScript(
    ({ id, ago }) => {
      if (sessionStorage.getItem('e2e:clock')) return
      sessionStorage.setItem('e2e:clock', '1')
      localStorage.setItem('vault:session', JSON.stringify({ id, startedAt: Date.now() - ago }))
    },
    { id, ago },
  )

/** DOM changes outside the clock marks over 2.5 s: the clock must cause none. */
const stray = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((done) => {
        let n = 0
        const inClock = (t: Node) => (t instanceof Element ? t : t.parentElement)?.closest('[data-testid="clock"]') != null
        const seen = new MutationObserver((list) => {
          for (const m of list) if (!inClock(m.target)) n += 1
        })
        seen.observe(document.querySelector('[data-testid="home"]')!, { subtree: true, childList: true, characterData: true, attributes: true })
        setTimeout(() => {
          seen.disconnect()
          done(n)
        }, 2500)
      }),
  )

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('s starts the clock; a reload keeps it; nothing else redraws (Review Focus 4)', async ({ page }) => {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await rowName(page, 4).click()
  await page.keyboard.press('s')
  await expect(say(page)).toHaveText('clock on NETWORK MAP')
  await expect(row(page, 4).getByTestId('clock')).toHaveText(/^0:00:0\d$/)
  await expect(card(page, 4).getByTestId('clock')).toHaveCount(1)
  await expect(page.getByTestId('slim-4').getByTestId('clock')).toHaveCount(1) // the tucked board's slim card, for when the directory is open
  await expect(page.getByRole('button', { name: 'Go to the running clock' })).toBeVisible()
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vault:session')!).id)).toBe(4)

  // Out of the way of every row and card, so no hover lands while the page loads.
  await page.mouse.move(700, 4)
  await page.reload()
  await expect(row(page, 4).getByTestId('clock')).toHaveText(/^0:00:\d\d$/)
  await expect(card(page, 4).getByTestId('clock')).toHaveCount(1)
  expect(await stray(page)).toBe(0)
  // It ticked meanwhile, on its own.
  await expect(row(page, 4).getByTestId('clock')).not.toHaveText('0:00:00')
})

test('a clock left running an hour reads 1:02 and books 1h 02m (Review Focus 4)', async ({ context, page }) => {
  await running(context, 4, 3_725_000)
  await page.goto('/')
  await expect(row(page, 4).getByTestId('clock')).toHaveText(/^1:02:\d\d$/)
  await exec(page, 'clock stop')
  await expect(say(page)).toHaveText('+1h 02m → NETWORK MAP · undo')
  await expect(page.getByTestId('clock')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Go to the top of the vault' })).toBeVisible()
  await expect.poll(async () => (await nodeOf(page, 4))!.spent ?? 0).toBeGreaterThanOrEqual(3725)
  expect(await page.evaluate(() => localStorage.getItem('vault:session'))).toBeNull()
  // One undo step takes the time back off; the clock stays stopped.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await nodeOf(page, 4))!.spent).toBeUndefined()
  await expect(page.getByTestId('clock')).toHaveCount(0)
})

test('clock PATH on another task books the one running and moves the clock; the spine mark goes to it', async ({ context, page }) => {
  await running(context, 4, 120_000)
  await page.goto('/')
  await expect(card(page, 4).getByTestId('clock')).toHaveCount(1)
  await exec(page, 'clock nav')
  await expect(say(page)).toHaveText(/^clock on NAV RESTRUCTURE/)
  await expect(card(page, 4).getByTestId('clock')).toHaveCount(0)
  await expect(card(page, 14).getByTestId('clock')).toHaveText(/^0:00:0\d$/)
  await expect.poll(async () => (await nodeOf(page, 4))!.spent ?? 0).toBeGreaterThanOrEqual(120)

  // The `_` mark goes to the running task: the working folder and the line cleared, the cursor on it.
  await exec(page, 'cd ledger')
  await page.getByRole('button', { name: 'Go to the running clock' }).click()
  await expect(card(page, 14)).toHaveAttribute('data-cursor', '1')
  await expect(card(page, 14)).toBeFocused()
  await expect(page.getByTestId('prompt-path')).toHaveText('~/ $')

  // The task card's button stops it.
  await card(page, 14).click()
  await page.getByRole('button', { name: 'stop clock' }).click()
  await expect(say(page)).toHaveText(/^(\+\d+s → NAV RESTRUCTURE · undo|clock off)$/)
  await expect(page.getByTestId('clock')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'start clock' })).toBeVisible()
})

test('an import while a clock runs and rows are marked (Review Focus 1)', async ({ context, page }) => {
  await running(context, 4, 600_000)
  await page.goto('/')
  await card(page, 14).click({ modifiers: ['ControlOrMeta'] })
  await expect(page.getByTestId('marks')).toHaveCount(1)
  const other = sample()
  other.nodes = other.nodes.filter((n) => n.id !== 14).map((n) => (n.id === 4 ? { ...n, title: 'SOMETHING ELSE' } : n))
  const body = JSON.stringify({ app: 'vault', version: 1, savedAt: 1, doc: other })
  await page.getByTestId('import-file').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(body) })
  await expect(say(page)).toHaveText('read other.json · 30 rows · undo puts yours back')
  await expect(page.getByTestId('clock')).toHaveCount(0) // it did not carry on against the stranger with id 4
  await expect(page.getByTestId('marks')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('vault:session'))).toBeNull()
  await expect.poll(async () => (await nodeOf(page, 4))!.title).toBe('SOMETHING ELSE')
  expect((await nodeOf(page, 4))!.spent).toBeUndefined()
  await page.keyboard.press('Control+z') // yours back, with the ten minutes on it
  await expect.poll(async () => (await nodeOf(page, 4))!.spent ?? 0).toBeGreaterThanOrEqual(600)
  expect((await nodeOf(page, 4))!.title).toBe('NETWORK MAP')
  await expect(page.getByTestId('clock')).toHaveCount(0)
})

test('deleting the running task books its time and stops the clock; one undo brings it back with the time (ruling M1)', async ({ context, page }) => {
  await running(context, 4, 600_000)
  await page.goto('/')
  await expect(card(page, 4).getByTestId('clock')).toHaveCount(1)
  await rowName(page, 4).click()
  await page.keyboard.press('x')
  await expect(say(page)).toHaveText(/^rm (-r )?NETWORK MAP( \(\+\d+\))? · clock off · gone\. ?undo$/)
  await expect(page.getByTestId('clock')).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem('vault:session'))).toBeNull()
  await expect.poll(async () => await nodeOf(page, 4)).toBeUndefined()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await nodeOf(page, 4))?.spent ?? 0).toBeGreaterThanOrEqual(600)
  await expect(page.getByTestId('clock')).toHaveCount(0)
})
