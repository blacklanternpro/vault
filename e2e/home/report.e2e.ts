import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * The report paste: `paste report` in the task card (or `R`, or `report PATH`)
 * opens the sheet on the task; the pasted text becomes a plan of ticks, new
 * lines and a left-off note, shown before anything lands; apply writes it as
 * one undo step. A command in the text is only ever a note.
 * Sample ids: r1i 1, NETWORK MAP 4 (subtasks 5–9; 8 is `motion pass`).
 */

const say = (page: Page) => page.getByTestId('say')
const sheet = (page: Page) => page.getByTestId('sheet')

type Saved = { id: number; title: string; parent: number | null; status: string }
const nodeOf = (page: Page, id: number) =>
  page.evaluate((id) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.id === id), id)
/** How many rows the saved board holds. */
const count = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).length)

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('paste report in the task card: the plan shows, apply lands it, one Ctrl+Z takes all of it back', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('card-4').click()
  await expect(page.getByTestId('drawer')).toBeVisible()
  await page.getByRole('button', { name: 'paste report' }).click()
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'report')
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  await expect(sheet(page)).toContainText('report · NETWORK MAP')

  await page.getByTestId('report-input').fill('## Report\n- [x] motion pass\n- [ ] QA pass\n:rm -r r1i\nLeft off: legend reads wrong')
  await expect(page.getByTestId('report-plan')).toContainText('tick motion pass')
  await expect(page.getByTestId('report-plan')).toContainText('add QA pass')
  await expect(sheet(page)).toContainText('not applied: :rm -r r1i')

  const before = await count(page)
  await page.getByRole('button', { name: 'apply 3' }).click()
  await expect(say(page)).toContainText('report: 1 ticked, 1 added, left off noted')
  await expect(page.getByTestId('drawer')).toBeVisible()
  await expect.poll(async () => (await nodeOf(page, 8))?.status).toBe('done')
  await expect.poll(() => count(page)).toBe(before + 1)

  // The text was only ever read: the folder it named is still there.
  await expect(page.getByTestId('row-1')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  await expect(page.getByTestId('card-4')).toBeFocused()
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await nodeOf(page, 8))?.status).toBe('pending')
  await expect.poll(() => count(page)).toBe(before)
  await expect(page.getByTestId('row-1')).toBeVisible()
})
