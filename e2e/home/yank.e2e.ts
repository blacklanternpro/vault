import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * Yank and put: `y` copies a row and what is in it (and puts its tree text on
 * the clipboard), `p` lands the copies after the cursor row, as one undo
 * step. Sample ids: harbour 1, SALES DECK 15 (subtasks 16–19, 16 ticked),
 * ledger 2 (TENANT PORTAL 20, LEDGER IMPORT 24); 31 rows in all.
 */

const home = (page: Page) => page.getByTestId('home')
const say = (page: Page) => page.getByTestId('say')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const rowName = (page: Page, id: number) => row(page, id).locator('[data-part="name"]')

type Saved = { id: number; title: string; parent: number | null; status: string }
const count = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).length))

async function openDir(page: Page) {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await page.keyboard.press('v')
  await expect(home(page)).toHaveAttribute('data-face', 'tree')
  // Let the 0.6s swap finish, so clicks aim at rows that have stopped moving.
  await expect.poll(async () => (await page.getByTestId('dir').boundingBox())!.width).toBeCloseTo(1440 - 52 - 292, 0)
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('y then p copies a task with its subtasks; the clipboard holds its tree', async ({ page }) => {
  await openDir(page)
  await rowName(page, 15).click()
  await page.keyboard.press('y')
  await expect(say(page)).toHaveText('yanked 1 row')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('SALES DECK\n  [x] outline\n  [ ] pricing slide\n  [ ] case study\n  [ ] close')
  await rowName(page, 24).click()
  await page.keyboard.press('p')
  await expect(say(page)).toHaveText('put 1 row → ledger/')
  await expect.poll(() => count(page)).toBe(36)
  await page.keyboard.press('Control+z')
  await expect.poll(() => count(page)).toBe(31)
})
