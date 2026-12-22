import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * Marks and batch: Ctrl+click, Shift+click and Space, J, K, Ctrl+A mark rows
 * and cards; the prompt line counts them; an action aimed at a marked row (a
 * key, the menu, a drag, a command that names one) acts on every marked row,
 * as one undo step, and the marks go. Esc clears them. Sample ids: harbour 1,
 * NETWORK MAP 4, redraw the hero 10, NAV RESTRUCTURE 14, SALES DECK 15,
 * ledger 2 (TENANT PORTAL 20, subtasks 21–23; LEDGER IMPORT 24), vault 3
 * (THE NEW HOME 25, PHONE APP 31).
 */

const home = (page: Page) => page.getByTestId('home')
const input = (page: Page) => page.getByTestId('prompt-input')
const say = (page: Page) => page.getByTestId('say')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const rowName = (page: Page, id: number) => row(page, id).locator('[data-part="name"]')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const marks = (page: Page) => page.getByTestId('marks')

type Saved = { id: number; title: string; parent: number | null; status: string }
const nodeOf = async (page: Page, id: number) => (await settled(page), page.evaluate((id) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.id === id), id))
const count = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).length))

async function openDir(page: Page) {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await page.keyboard.press('v')
  await expect(home(page)).toHaveAttribute('data-face', 'tree')
  // Let the 0.6s swap finish, so clicks aim at rows that have stopped moving.
  await expect.poll(async () => (await page.getByTestId('dir').boundingBox())!.width).toBeCloseTo(1440 - 52 - 292, 0)
}

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('Ctrl+click marks cards, the line counts them, 2 moves them all, one Ctrl+Z takes it back', async ({ page }) => {
  await page.goto('/')
  await card(page, 14).click({ modifiers: ['ControlOrMeta'] })
  await card(page, 24).click({ modifiers: ['ControlOrMeta'] })
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  await expect(marks(page)).toHaveText('2 marked · esc clears')
  await expect(card(page, 14)).toHaveAttribute('data-marked', '')
  await page.keyboard.press('2')
  for (const id of [14, 24]) await expect(page.getByTestId('lane-rnd').getByTestId(`card-${id}`)).toBeVisible()
  await expect(say(page)).toHaveText('r&d · 2 rows')
  await expect(marks(page)).toHaveCount(0)
  await page.keyboard.press('Control+z')
  for (const id of [14, 24]) await expect(page.getByTestId('lane-pending').getByTestId(`card-${id}`)).toBeVisible()
})

test('Space and J mark in the directory; a command on a marked row takes them all', async ({ page }) => {
  await openDir(page)
  await rowName(page, 14).click()
  await page.keyboard.press('Space')
  await page.keyboard.press('Shift+J')
  await expect(marks(page)).toHaveText('2 marked · esc clears')
  await expect(row(page, 14)).toHaveAttribute('data-marked', '')
  await expect(row(page, 15)).toHaveAttribute('data-marked', '')
  await expect(row(page, 14)).not.toHaveAttribute('data-cursor')
  await expect(row(page, 15)).toHaveAttribute('data-cursor', '')
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-marked]')).toHaveCount(0)
  await expect(marks(page)).toHaveCount(0)
  // Space marks the cursor row (15), not the name that has focus (14); K marks 14 and moves there.
  await page.keyboard.press('Space')
  await page.keyboard.press('Shift+K')
  await expect(row(page, 14)).toHaveAttribute('data-cursor', '')
  await expect(page.locator('[data-testid="dir"] [data-marked]')).toHaveCount(2)
  await expect(marks(page)).toHaveText('2 marked · esc clears')
  await page.keyboard.press(':')
  await input(page).fill('done nav')
  await expect(page.getByTestId('prompt-hint')).toHaveText('⏎ done · 2 rows')
  await page.keyboard.press('Enter')
  await expect.poll(async () => [(await nodeOf(page, 14))?.status, (await nodeOf(page, 15))?.status]).toEqual(['done', 'done'])
  await expect(say(page)).toHaveText('done · 2 rows')
  await expect(page.locator('[data-marked]')).toHaveCount(0)
})

test('the marked look: a quiet grey bar and dotted ring on a row, a dashed ring on a card; never blue, yellow or a fill', async ({ page }) => {
  await openDir(page)
  await rowName(page, 10).click({ modifiers: ['ControlOrMeta'] })
  await expect(row(page, 10)).toHaveAttribute('data-marked', '')
  await page.mouse.move(1300, 20) // off the row: no hover wash
  await expect(row(page, 10)).not.toHaveAttribute('data-hot')
  const grey = 'rgb(123, 128, 138)'
  const look = () =>
    row(page, 10).evaluate((el) => {
      const name = el.querySelector('[data-part="name"]')!
      const r = getComputedStyle(el)
      const n = getComputedStyle(name)
      return { bar: r.boxShadow, ring: `${n.outlineStyle} ${n.outlineWidth} ${n.outlineColor}`, fill: n.backgroundColor }
    })
  // The click that marks brings the cursor to the row (a key is then aimed at it); the mark has no fill of its own, so step the cursor off to read it.
  await expect(row(page, 10)).toHaveAttribute('data-cursor', '')
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 14 }))
  await expect(row(page, 10)).not.toHaveAttribute('data-cursor')
  await expect.poll(async () => (await look()).fill).toBe('rgba(0, 0, 0, 0)')
  expect((await look()).bar).toContain(grey)
  expect((await look()).ring).toBe(`dotted 1px ${grey}`)
  await page.keyboard.press('v')
  await expect(home(page)).toHaveAttribute('data-face', 'board')
  await expect(card(page, 10)).toHaveAttribute('data-marked', '')
  const ring = await card(page, 10).evaluate((el) => {
    const s = getComputedStyle(el)
    return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}`
  })
  // On the board's picture the ring is white.
  expect(ring).toBe('dashed 2px rgb(255, 255, 255)')
})

test('Shift+click marks a range; the menu on a marked card acts on them all; a drag of a marked card takes them all', async ({ page }) => {
  await page.goto('/')
  // The cursor on NAV RESTRUCTURE (14); Shift+click LEDGER IMPORT (24): pending reads 10 14 24 31, so 14 and 24.
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 14 }))
  await card(page, 24).click({ modifiers: ['Shift'] })
  await expect(marks(page)).toHaveText('2 marked · esc clears')
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  // The menu on a marked card: one choice, every marked card.
  await card(page, 24).click({ button: 'right' })
  await page.getByTestId('menu').locator('[data-action="set-active"]').click()
  for (const id of [14, 24]) await expect(page.getByTestId('lane-active').getByTestId(`card-${id}`)).toBeVisible()
  await expect(say(page)).toHaveText('active · 2 rows')
  await page.keyboard.press('Control+z')
  // A drag: mark two, drag one onto r&d.
  await card(page, 14).click({ modifiers: ['ControlOrMeta'] })
  await card(page, 31).click({ modifiers: ['ControlOrMeta'] })
  await card(page, 31).dragTo(page.getByTestId('tray-rnd'))
  for (const id of [14, 31]) await expect(page.getByTestId('lane-rnd').getByTestId(`card-${id}`)).toBeVisible()
  await page.keyboard.press('Control+z')
  for (const id of [14, 31]) await expect(page.getByTestId('lane-pending').getByTestId(`card-${id}`)).toBeVisible()
  // A card that is not marked is dragged alone.
  await card(page, 10).click({ modifiers: ['ControlOrMeta'] })
  await card(page, 24).dragTo(page.getByTestId('tray-rnd'))
  await expect(page.getByTestId('lane-rnd').getByTestId('card-24')).toBeVisible()
  await expect(page.getByTestId('lane-pending').getByTestId('card-10')).toBeVisible()
})

test('a folder and its own child marked: the one confirm asks once with the true count; one Ctrl+Z puts it all back', async ({ page }) => {
  await openDir(page)
  const before = await count(page)
  // ledger (2, five rows inside), TENANT PORTAL inside it (20), and PHONE APP elsewhere (31).
  for (const id of [2, 20, 31]) await rowName(page, id).click({ modifiers: ['ControlOrMeta'] })
  await expect(marks(page)).toHaveText('3 marked · esc clears')
  await page.keyboard.press('x')
  // With rows marked the confirm counts every row that goes: ledger and its five, and PHONE APP.
  await expect(say(page)).toHaveText('this deletes 7 rows. sure?')
  await page.keyboard.press('y')
  for (const id of [2, 20, 31]) await expect(row(page, id)).toHaveCount(0)
  await expect(say(page)).toHaveText('rm 2 rows · gone. undo')
  await expect.poll(() => count(page)).toBe(before - 7)
  await page.keyboard.press('Control+z')
  for (const id of [2, 20, 31]) await expect(row(page, id)).toBeVisible()
  await expect.poll(() => count(page)).toBe(before)
})

test('the prompt line’s hint follows the marks: a command on a marked row says it takes them all, and Esc takes that back', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press(':')
  await input(page).fill('done nav')
  const hint = page.getByTestId('prompt-hint')
  await expect(hint).toHaveText('⏎ done. NAV RESTRUCTURE ↓')
  // The line stays when focus leaves it; marking rows changes what Enter will do.
  await card(page, 14).click({ modifiers: ['ControlOrMeta'] })
  await card(page, 24).click({ modifiers: ['ControlOrMeta'] })
  await expect(input(page)).toHaveValue('done nav')
  await expect(hint).toHaveText('⏎ done · 2 rows')
  // Esc clears the marks before the line, and the hint says so.
  await page.keyboard.press('Escape')
  await expect(marks(page)).toHaveCount(0)
  await expect(input(page)).toHaveValue('done nav')
  await expect(hint).toHaveText('⏎ done. NAV RESTRUCTURE ↓')
})

test('a focused button keeps Space; a text field keeps Ctrl+A; Ctrl+A elsewhere marks every row shown, and again clears', async ({ page }) => {
  await openDir(page)
  // Space on the cog presses it: the settings sheet opens, nothing is marked.
  await page.getByTestId('cog').focus()
  await page.keyboard.press('Space')
  await expect(page.getByTestId('sheet')).toBeVisible()
  await expect(marks(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  // Ctrl+A in the prompt line selects its text.
  await page.keyboard.press(':')
  await input(page).fill('hero')
  await page.keyboard.press('ControlOrMeta+a')
  expect(await input(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 4])
  await expect(marks(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  // Ctrl+A with the directory's keys: every row it shows.
  await rowName(page, 14).click()
  await page.keyboard.press('ControlOrMeta+a')
  const shown = await page.locator('[data-testid="dir"] [data-testid^="row-"]').count()
  await expect(page.locator('[data-testid="dir"] [data-marked]')).toHaveCount(shown)
  await expect(marks(page)).toHaveText(`${shown} marked · esc clears`)
  await page.keyboard.press('ControlOrMeta+a')
  await expect(page.locator('[data-marked]')).toHaveCount(0)
})
