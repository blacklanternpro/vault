import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * The timesheet and the weekly review, in the one sheet: `T` shows the month
 * by folder, `W` what actually happened. A line of the review opens its task
 * card, and closing that card puts focus back on the task. Sample ids: harbour 1,
 * NETWORK MAP 4, redraw the hero 10, NAV RESTRUCTURE 14 (late).
 */

const DAY = 86_400_000
const home = (page: Page) => page.getByTestId('home')
const say = (page: Page) => page.getByTestId('say')
const sheet = (page: Page) => page.getByTestId('sheet')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const exec = (page: Page, line: string) => page.evaluate((l) => window.__vault!.exec(l), line)

type Saved = { id: number; status: string }
const nodeOf = async (page: Page, id: number) => (await settled(page), page.evaluate((id) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.id === id), id))

test('T shows this month by folder; a bad month is refused', async ({ page, context }) => {
  const doc = sample()
  doc.nodes.find((n) => n.id === 4)!.spent = 3720
  doc.events.push({ at: Date.now(), kind: 'note', node: 4, text: 'session 1h 02m' })
  await plant(context, doc)
  await page.goto('/')
  await expect(home(page)).toBeVisible()

  await page.keyboard.press('Shift+T')
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'time')
  const harbour = sheet(page).getByRole('row', { name: /harbour/ })
  await expect(harbour).toContainText('1h 02m')
  await expect(harbour).toContainText('1.03')
  await expect(sheet(page).getByRole('columnheader')).toHaveText(['folder', 'this month', 'hours', 'all time'])

  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await exec(page, 'time 13')
  await expect(say(page)).toHaveText(/not a month\. try nov, 2026-11/)
  await expect(sheet(page)).toHaveCount(0)
})

test('time nov names another month; this month holds none of it', async ({ page, context }) => {
  const doc = sample()
  doc.nodes.find((n) => n.id === 4)!.spent = 3720
  doc.events.push({ at: Date.now(), kind: 'note', node: 4, text: 'session 1h 02m' })
  await plant(context, doc)
  await page.goto('/')
  await exec(page, 'time 2001-01')
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'time')
  await expect(page.getByRole('heading', { name: 'time · jan 2001' })).toBeVisible()
  const harbour = sheet(page).getByRole('row', { name: /harbour/ })
  await expect(harbour).toContainText('—')
  await expect(harbour).toContainText('1h 02m')
})

test('W opens what actually happened; Enter on a row opens its task card, and closing it comes back', async ({ page, context }) => {
  const doc = sample()
  doc.nodes.find((n) => n.id === 14)!.touched = Date.now() - 9 * DAY
  await plant(context, doc)
  await page.goto('/')
  await expect(home(page)).toBeVisible()

  await page.keyboard.press('Shift+W')
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'review')
  await expect(sheet(page)).toContainText('what actually happened')
  await expect(sheet(page)).toContainText('STUCK')
  await expect(sheet(page).getByTestId('sheet-review-14')).toContainText('untouched 9d')

  // The due line says it as the directory does (VOICE late-today), not the old board's sentence word.
  await expect(sheet(page).getByTestId('sheet-review-due-14')).toContainText('2d late')
  await sheet(page).getByTestId('sheet-review-14').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'NAV RESTRUCTURE' })).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)

  // The card's opener was handed over: closing it lands on the task, not <body>.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'NAV RESTRUCTURE' })).toHaveCount(0)
  await expect(card(page, 14)).toBeFocused()
})

test('dust on a stuck line shelves the task and the line goes; a mis-dust is one Ctrl+Z away, the sheet still open', async ({ page, context }) => {
  const doc = sample()
  doc.nodes.find((n) => n.id === 14)!.touched = Date.now() - 9 * DAY
  const was = doc.nodes.find((n) => n.id === 14)!.status
  await plant(context, doc)
  await page.goto('/')
  await exec(page, 'review')
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'review')
  await sheet(page).getByRole('button', { name: 'Dust NAV RESTRUCTURE' }).click()
  await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('dusted')
  await expect(sheet(page).getByTestId('sheet-review-14')).toHaveCount(0)
  await expect(sheet(page)).toBeVisible()

  // Undo and redo pass the open sheet (Ctrl+Z, Ctrl+Y, u): the line comes back, and the sheet stays.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe(was)
  await expect(sheet(page).getByTestId('sheet-review-14')).toBeVisible()
  await page.keyboard.press('Control+y')
  await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('dusted')
  await page.keyboard.press('u')
  await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe(was)
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'review')

  // Focus gone from the sheet to the page: its list keys still walk it, and x closes it.
  const inSheetRow = () => page.evaluate(() => !!document.activeElement?.closest('[data-testid="sheet"]') && document.activeElement!.hasAttribute('data-row'))
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('j')
  await expect.poll(inSheetRow).toBe(true)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('ArrowUp')
  await expect.poll(inSheetRow).toBe(true)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('x')
  await expect(sheet(page)).toHaveCount(0)
  expect((await nodeOf(page, 14))?.status).toBe(was)
})

test('a rotting line keeps its task’s name: the quiet meta is cut first', async ({ page, context }) => {
  const doc = sample()
  doc.nodes.find((n) => n.id === 24)!.touched = Date.now() - 40 * DAY
  await plant(context, doc)
  await page.goto('/')
  await exec(page, 'review')
  const line = sheet(page).getByTestId('sheet-review-24')
  await expect(line).toContainText('LEDGER IMPORT')
  // Cut: drawn narrower than its text runs (to the sub-pixel: an ellipsis shows for a fraction of a pixel too).
  const cut = (part: string) =>
    line.locator(part).evaluate((el) => {
      const pen = document.createElement('canvas').getContext('2d')!
      pen.font = getComputedStyle(el).font
      return el.getBoundingClientRect().width + 0.01 < pen.measureText(el.textContent ?? '').width
    })
  expect(await cut('.sh-label')).toBe(false)
  expect(await cut('.sh-value')).toBe(true)
})

test('a Sunday offers the review once, and `open` opens it', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => false }))
  await plant(context, sample())
  await page.clock.setFixedTime(new Date(2026, 11, 13, 9, 0))
  await page.goto('/')
  await expect(say(page)).toHaveText('sunday. review the week? open')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vault:review-offered'))).toBe('2026-12-13')
  await page.getByTestId('undo').click()
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'review')
  await page.reload()
  await expect(home(page)).toBeVisible()
  await expect(say(page)).not.toContainText('sunday')
})

test('the export row says when you last did: never (late), 9 days ago, today', async ({ page, context }) => {
  await plant(context, sample())
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await page.keyboard.press(',')
  const row = page.getByTestId('sheet-export-file')
  await expect(row).toContainText(/\d+ KB · never exported$/)
  const never = row.getByText('never exported', { exact: true })
  // The row opens under the keys, in reverse: the light red there, the late red at rest.
  await expect(row).toBeFocused()
  await expect(never).toHaveCSS('color', 'rgb(255, 185, 177)')
  await page.getByTestId('sheet-import-file').focus()
  await expect(never).toHaveCSS('color', 'rgb(196, 41, 29)')

  const nine = new Date()
  nine.setDate(nine.getDate() - 9)
  await page.evaluate((at) => localStorage.setItem('vault:exported', String(at)), nine.getTime())
  await page.reload()
  await expect(home(page)).toBeVisible()
  await page.keyboard.press(',')
  await expect(row).toContainText(/\d+ KB · exported 9 days ago$/)

  const download = page.waitForEvent('download')
  await row.click()
  await download
  await expect(say(page)).toContainText(/wrote vault-.*\.json/)
  await expect(row).toContainText(/\d+ KB · exported today$/)
})

test('a save that had to drop snapshots to fit says so, once', async ({ page, context }) => {
  await plant(context, sample())
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  // Snapshots, then ballast up to the browser's limit, then a board that needs their room.
  await page.evaluate(() => {
    const { doc } = JSON.parse(localStorage.getItem('vault:doc')!)
    const big = { ...doc, nodes: doc.nodes.map((n: object) => ({ ...n, body: 'x'.repeat(4000) })) }
    const now = Date.now()
    localStorage.setItem('vault:backups', JSON.stringify(Array.from({ length: 8 }, (_, i) => ({ at: now - i * 60_000, doc: big }))))
    localStorage.setItem('vault:backups:at', String(now))
    let size = 1 << 22
    let fill = ''
    while (size >= 256) {
      try {
        localStorage.setItem('ballast', fill + 'x'.repeat(size))
        fill += 'x'.repeat(size)
      } catch {
        size >>= 1
      }
    }
  })
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('vault:backups') ?? '[]').length as number)
  await page.evaluate(() => window.__vault!.exec(`touch vault/${'k'.repeat(3000)}`))
  await expect(say(page)).toHaveText('snapshots trimmed to fit. export now')
  expect(await count()).toBeLessThan(8)
  expect(await count()).toBeGreaterThan(0)
  await exec(page, 'touch vault/after')
  await expect(say(page)).not.toHaveText(/trimmed/)
})
