import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * The report paste: `paste report` in the task card (or `R`, or `report PATH`)
 * opens the sheet on the task; the pasted text becomes a plan of ticks, new
 * lines and a left-off note, shown before anything lands; apply writes it as
 * one undo step. A command in the text is only ever a note.
 * Sample ids: harbour 1, NETWORK MAP 4 (subtasks 5–9; 8 is `motion pass`).
 */

const say = (page: Page) => page.getByTestId('say')
const sheet = (page: Page) => page.getByTestId('sheet')

type Saved = { id: number; title: string; parent: number | null; status: string }
const nodeOf = async (page: Page, id: number) => (await settled(page), page.evaluate((id) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.id === id), id))
/** How many rows the saved board holds. */
const count = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).length))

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

  await page.getByTestId('report-input').fill('## Report\n- [x] motion pass\n- [ ] QA pass\n:rm -r harbour\nLeft off: legend reads wrong')
  await expect(page.getByTestId('report-plan')).toContainText('tick motion pass')
  await expect(page.getByTestId('report-plan')).toContainText('add QA pass')
  await expect(sheet(page)).toContainText('not applied: :rm -r harbour')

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

test('Esc: in the text area it leaves the field and keeps the text; on a tick it closes the sheet; apply is disabled at none ticked', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('card-4').click()
  await page.getByRole('button', { name: 'paste report' }).click()
  const input = page.getByTestId('report-input')
  await input.fill('- [x] motion pass\n- [ ] QA pass')
  await expect(page.getByTestId('report-plan')).toContainText('tick motion pass')

  await input.press('Escape')
  await expect(sheet(page)).toBeVisible()
  await expect(input).not.toBeFocused()
  await expect(input).toHaveValue('- [x] motion pass\n- [ ] QA pass')

  const ticks = page.getByTestId('report-plan').getByRole('checkbox')
  // The ticks are the home's own `[x]` and `[ ]`, in ink, and still real checkboxes: never the browser's blue box (blue is Claude's).
  await page.mouse.move(700, 4)
  const drawn = (i: number) => ticks.nth(i).evaluate((el) => ({ tick: getComputedStyle(el, '::before').content, color: getComputedStyle(el).color, look: getComputedStyle(el).appearance }))
  expect(await drawn(0)).toEqual({ tick: '"[x]"', color: 'rgb(22, 24, 29)', look: 'none' })
  await ticks.nth(0).uncheck()
  expect((await drawn(0)).tick).toBe('"[ ]"')
  await ticks.nth(1).uncheck()
  await expect(page.getByRole('button', { name: 'apply' })).toBeDisabled()
  await ticks.nth(1).check()
  await expect(page.getByRole('button', { name: 'apply 1' })).toBeEnabled()

  await ticks.nth(1).focus()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
})

test('report for another task typed while the sheet is open starts fresh', async ({ page }) => {
  await page.goto('/')
  await page.getByTestId('card-4').click()
  await page.getByRole('button', { name: 'paste report' }).click()
  await page.getByTestId('report-input').fill('- [x] motion pass')
  await expect(page.getByTestId('report-plan')).toContainText('tick motion pass')
  await page.evaluate(() => window.__vault!.exec('report nav'))
  await expect(sheet(page)).toContainText('report \u00b7 NAV RESTRUCTURE')
  await expect(page.getByTestId('report-input')).toHaveValue('')
})
