import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'
import { GRILL } from '../../src/model/cowork'
import { NOT_A_DATE, dueWord } from '../../src/model/dates'

/*
 * The task card: the 420px sheet over the board. It runs against the real
 * directory and board; the only hook use is writing a doc from a second tab.
 */

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

const drawer = (page: Page) => page.getByTestId('drawer')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const rowName = (page: Page, id: number) => row(page, id).locator('[data-part="name"]')
const clip = (page: Page) => page.evaluate(() => navigator.clipboard.readText())
const focusInDrawer = (page: Page) => page.evaluate(() => !!document.querySelector('[data-testid="drawer"]')?.contains(document.activeElement))

const pad = (n: number) => String(n).padStart(2, '0')
function inDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

async function openDirectory(page: Page) {
  await page.getByRole('button', { name: 'Open the directory' }).click()
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
}

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('a click on a card opens the sheet, Esc closes it and gives focus back; Enter on a row opens the same card', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await expect(drawer(page)).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'NETWORK MAP' })).toBeVisible()
  await expect.poll(async () => (await drawer(page).boundingBox())?.width).toBe(420)
  await expect.poll(() => focusInDrawer(page)).toBe(true)
  await expect(drawer(page)).toContainText('harbour/')
  await expect(drawer(page)).toContainText('active')

  await page.keyboard.press('Escape')
  await expect(drawer(page)).toBeHidden()
  await expect(card(page, 4)).toBeFocused()

  await rowName(page, 4).click()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'NETWORK MAP' })).toBeVisible()
  await page.getByTestId('drawer-close').click()
  await expect(drawer(page)).toBeHidden()
  await expect(rowName(page, 4)).toBeFocused()
})

test('a row Claude wrote carries the claude mark; a late due date reads late', async ({ page }) => {
  await page.goto('/')
  await card(page, 10).click()
  // The name is white like any other; the arrow after it says who wrote it.
  await expect(drawer(page).getByRole('img', { name: 'Claude wrote this', exact: true })).toHaveText('←')
  await expect(drawer(page).getByRole('heading', { name: 'redraw the hero', exact: true })).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(drawer(page)).not.toContainText('← claude')
  await card(page, 14).click()
  await expect(page.getByTestId('drawer-due')).toHaveValue('2d late')
  await expect(page.getByTestId('drawer-due')).toHaveAttribute('data-late', '1')
})

test('next, due and start save through the registry; a bad date word is shown and kept', async ({ page }) => {
  await page.goto('/')
  await card(page, 14).click()
  const next = page.getByTestId('drawer-next')
  await next.fill('call petra')
  await next.blur()
  await expect(card(page, 14)).toContainText('call petra')

  const due = page.getByTestId('drawer-due')
  await due.fill('+3d')
  await due.press('Enter')
  await expect(row(page, 14)).toContainText(`!${dueWord(inDays(3), new Date())}`)
  await expect(due).toHaveValue(dueWord(inDays(3), new Date()))

  await due.fill('5/12')
  await due.press('Enter')
  await expect(page.getByTestId('drawer-due-error')).toHaveText(NOT_A_DATE)
  await expect(due).toHaveValue('5/12')
  await expect(due).toBeFocused()

  await due.press('Escape')
  await expect(page.getByTestId('drawer-due-error')).toBeHidden()
  const start = page.getByTestId('drawer-start')
  await start.fill('tmrw')
  await start.press('Enter')
  await expect(card(page, 14)).toHaveCount(0)
  await expect(row(page, 14)).toContainText('waits till')
  await expect(drawer(page)).toBeVisible()
})

test('ticking and adding a subtask in the card shows at once in the directory', async ({ page }) => {
  await page.goto('/')
  await openDirectory(page)
  await rowName(page, 4).click()
  await page.keyboard.press('Enter')
  await expect(drawer(page)).toBeVisible()
  await expect(row(page, 8)).toContainText('[ ]')
  await page.getByTestId('drawer-tick-8').click()
  await expect(row(page, 8)).toContainText('[x]')
  // In the card a tick is a drawn box, not a glyph; its state is `aria-checked`.
  await expect(page.getByTestId('drawer-tick-8')).toHaveAttribute('aria-checked', 'true')
  await expect(page.getByTestId('drawer-tick-8')).toHaveText('')

  await page.getByTestId('drawer-add-sub').click()
  const field = page.getByTestId('drawer-sub-field')
  await field.fill('kerning')
  await field.press('Enter')
  // The directory puts its cursor on the new row (its name reads `kerning_`).
  await expect(page.getByTestId('dir').locator('[data-part="name"]', { hasText: /^kerning_?$/ })).toBeVisible()
  await expect(drawer(page).getByText('kerning', { exact: true })).toBeVisible()
})

test('open in cowork copies the full brief and the grill-me text and leaves the link to the root; it never sends', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-brief')).toContainText('Task: harbour/NETWORK MAP')
  await page.getByRole('button', { name: 'open in cowork' }).click()
  await expect(page.getByTestId('say')).toHaveText('copied. opening cowork. you press send.')
  const text = await clip(page)
  expect(text.startsWith('# NETWORK MAP\n')).toBe(true)
  expect(text).toContain('- [ ] motion pass')
  expect(text.endsWith(`\n\n${GRILL}`)).toBe(true)
  await expect(page.getByTestId('home')).toHaveAttribute('data-last-link', /^claude:\/\/cowork\/new\?q=/)

  await page.getByRole('button', { name: 'copy as brief' }).click()
  await expect(page.getByTestId('say')).toContainText('brief copied')
})

test('the saved prompt: empty line, typed and kept over a reload, copied', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  const prompt = page.getByTestId('drawer-prompt')
  await expect(prompt).toHaveValue('')
  await expect(prompt).toHaveAttribute('placeholder', 'no prompt yet.')
  await prompt.fill('Build the network map.\nStart with the hero.')
  await prompt.blur()
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP prompt saved')

  await page.reload()
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-prompt')).toHaveValue('Build the network map.\nStart with the hero.')
  await page.getByRole('button', { name: 'copy', exact: true }).click()
  expect(await clip(page)).toBe('Build the network map.\nStart with the hero.')
})

test('; on a directory row opens the card with the description focused; it saves when focus leaves', async ({ page }) => {
  await page.goto('/')
  await openDirectory(page)
  await rowName(page, 15).click()
  await page.keyboard.press(';')
  await expect(page.getByRole('dialog', { name: 'SALES DECK' })).toBeVisible()
  const body = page.getByTestId('drawer-body')
  await expect(body).toBeFocused()
  await body.pressSequentially('pricing first')
  await body.blur()
  await expect(page.getByTestId('say')).toHaveText('SALES DECK body set')
})

test('another tab deletes the open task: the card closes without an error', async ({ page, context }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await card(page, 4).click()
  await expect(drawer(page)).toBeVisible()

  const other = await context.newPage()
  await other.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<html></html>' }))
  await other.goto('/blank')
  const doc = sample()
  const gone = new Set([4, 5, 6, 7, 8, 9])
  doc.nodes = doc.nodes.filter((n) => !gone.has(n.id))
  await other.evaluate((body) => localStorage.setItem('vault:doc', body), JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc }))

  await expect(drawer(page)).toBeHidden()
  await expect(card(page, 4)).toHaveCount(0)
  await expect(page.getByTestId('home')).toBeVisible()
  expect(errors).toEqual([])
})

test('Esc in the description keeps what was typed: Esc twice closes the card and the text is saved', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  const body = page.getByTestId('drawer-body')
  await body.click()
  await body.pressSequentially('esc keeps this')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP body set')
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toBeHidden()
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-body')).toHaveValue('esc keeps this')
})

test('closing the card with its x saves an unsaved prompt', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await page.getByTestId('drawer-prompt').fill('keep me')
  await page.getByTestId('drawer-close').click()
  await expect(drawer(page)).toBeHidden()
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-prompt')).toHaveValue('keep me')
})

test('a due date opened by key and refused on blur keeps its line, and the keys still work', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await expect.poll(() => focusInDrawer(page)).toBe(true)
  await page.keyboard.press('!')
  const due = page.getByTestId('drawer-due')
  await expect(due).toBeFocused()
  await due.fill('5/12')
  await page.getByTestId('board').locator('.bk-sh').click()
  await expect(page.getByTestId('drawer-due-error')).toHaveText(NOT_A_DATE)
  await expect(due).toHaveValue('5/12')
  await page.keyboard.press('j')
  await expect(page.getByTestId('drawer-tick-5').locator('xpath=..')).toHaveAttribute('data-cursor', '1')
})

test('the head renames, and toggles urgent and tonight', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await drawer(page).getByRole('button', { name: 'NETWORK MAP' }).click()
  const name = page.getByRole('textbox', { name: 'Rename' })
  await name.fill('NETWORK MAPS')
  await name.press('Enter')
  await expect(page.getByRole('dialog', { name: 'NETWORK MAPS' })).toBeVisible()
  await expect(card(page, 4)).toContainText('Network Maps')

  const urgent = page.getByRole('button', { name: 'Urgent' })
  await expect(urgent).toHaveAttribute('aria-pressed', 'false')
  await urgent.click()
  await expect(urgent).toHaveAttribute('aria-pressed', 'true')
  await expect(card(page, 4).locator('.bk-urgent')).toHaveText('^')

  const tonight = page.getByRole('button', { name: 'On tonight' })
  await expect(tonight).toHaveAttribute('aria-pressed', 'true')
  await tonight.click()
  await expect(tonight).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByTestId('say')).toHaveText('off tonight 1/3')
})

test('links: add one, open it in a new tab, remove one by its x and one by the x key', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  for (const line of ['https://github.com/x/y repo', 'https://preview.example.com preview']) {
    await page.getByRole('button', { name: 'Add a link' }).click()
    const field = page.getByRole('textbox', { name: 'New link' })
    await field.fill(line)
    await field.press('Enter')
  }
  const repo = drawer(page).getByRole('link', { name: 'repo' })
  await expect(repo).toHaveAttribute('href', 'https://github.com/x/y')
  await expect(repo).toHaveAttribute('target', '_blank')
  await expect(repo).toHaveAttribute('rel', /noopener/)
  await expect(page.getByTestId('drawer-brief')).toContainText('Links: repo, preview')

  await drawer(page).getByRole('link', { name: 'preview' }).hover()
  await page.getByRole('button', { name: 'Remove the link preview' }).click()
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP unlinked preview')
  await expect(drawer(page).getByRole('link', { name: 'preview' })).toHaveCount(0)

  await repo.focus()
  await page.keyboard.press('x')
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP unlinked repo')
  await expect(drawer(page).getByRole('link')).toHaveCount(0)
  await expect(card(page, 4)).toBeVisible() // the x key took the link, not the task
})

test('deleting a subtask in the card takes it out of the directory too', async ({ page }) => {
  await page.goto('/')
  await openDirectory(page)
  await rowName(page, 4).click()
  await page.keyboard.press('Enter')
  await expect(row(page, 9)).toBeVisible()
  await page.getByTestId('drawer-tick-9').hover()
  await page.getByRole('button', { name: 'Delete handover notes' }).click()
  await expect(page.getByTestId('drawer-tick-9')).toHaveCount(0)
  await expect(row(page, 9)).toHaveCount(0)
})

test('x twice on the links takes both links and never the task; x on the sheet does nothing', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  for (const line of ['https://github.com/x/y repo', 'https://preview.example.com preview']) {
    await page.getByRole('button', { name: 'Add a link' }).click()
    const field = page.getByRole('textbox', { name: 'New link' })
    await field.fill(line)
    await field.press('Enter')
  }
  await drawer(page).getByRole('link', { name: 'repo' }).focus()
  await page.keyboard.press('x')
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP unlinked repo')
  await expect(drawer(page).getByRole('link', { name: 'preview' })).toBeFocused()
  await page.keyboard.press('x')
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP unlinked preview')
  await expect(drawer(page).getByRole('link')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Add a link' })).toBeFocused()
  await page.keyboard.press('x')
  await expect(drawer(page)).toBeVisible()
  await expect(card(page, 4)).toBeVisible()

  await drawer(page).focus()
  for (const key of ['x', 'Delete', 'Backspace']) await page.keyboard.press(key)
  await expect(drawer(page)).toBeVisible()
  await expect(card(page, 4)).toBeVisible()
  await expect(page.getByTestId('drawer-tick-5')).toBeVisible()
})

test('x on a focused subtask line deletes that line and moves focus to the next one', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await page.getByTestId('drawer-tick-8').focus()
  await page.keyboard.press('x')
  await expect(page.getByTestId('drawer-tick-8')).toHaveCount(0)
  await expect(page.getByTestId('drawer-tick-9')).toBeFocused()
  await expect(card(page, 4)).toBeVisible()
})

test('a reload while typing in the prompt or the description keeps what was typed', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  const prompt = page.getByTestId('drawer-prompt')
  await prompt.click()
  await prompt.pressSequentially('kept over a reload')
  await expect(prompt).toBeFocused()
  await page.reload()
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-prompt')).toHaveValue('kept over a reload')

  const body = page.getByTestId('drawer-body')
  await body.click()
  await body.pressSequentially('the body too')
  await page.reload()
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-body')).toHaveValue('the body too')
})

test('d on a focused subtask line ticks that line, never the open task', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  await page.getByTestId('drawer-tick-8').focus()
  await page.keyboard.press('d')
  await expect(page.getByTestId('drawer-tick-8')).toHaveAttribute('aria-checked', 'true')
  await expect(card(page, 4)).toBeVisible()
  await settled(page)
  const status = await page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Array<{ id: number; status: string }>).find((n) => n.id === 4)!.status)
  expect(status).toBe('active')
})

test('the card as set on 12 Dec: a path, plain underlined words (no chips), sections, metadata lines, the count and its bar', async ({ page }) => {
  await page.goto('/')
  await card(page, 4).click()
  const d = drawer(page)
  await expect(d.locator('.dw-crumb')).toHaveText('harbour / active')
  // What it is, in words: the lane, tonight (on), urgent (off), the folder. Underlined when it holds; nothing has a fill.
  const lane = d.locator('.dw-lane')
  await expect(lane).toHaveText('Active')
  await expect(d.locator('.dw-proj')).toHaveText('harbour')
  const look = (sel: string) => d.locator(sel).evaluate((el) => ({ line: getComputedStyle(el).textDecorationLine, fill: getComputedStyle(el).backgroundColor }))
  expect(await look('.dw-lane')).toEqual({ line: 'underline', fill: 'rgba(0, 0, 0, 0)' })
  expect(await look('.dw-proj')).toEqual({ line: 'underline', fill: 'rgba(0, 0, 0, 0)' })
  expect(await look('.dw-flag[aria-label="On tonight"]')).toEqual({ line: 'underline', fill: 'rgba(0, 0, 0, 0)' })
  expect(await look('.dw-flag[aria-label="Urgent"]')).toEqual({ line: 'none', fill: 'rgba(0, 0, 0, 0)' })
  // The name is the board's sans, not a serif.
  expect(await d.locator('.dw-name').evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Manrope')
  // Sections, in order; there is no way to open the card full screen.
  await expect(d.locator('.dw-label')).toHaveText(['description', 'metadata', 'subtasks', 'links', 'handoff', 'prompt', 'trail'])
  await expect(d.getByRole('button', { name: /expand|full/i })).toHaveCount(0)
  // Metadata: a label and its field on one line; next and left off run the width.
  await expect(d.locator('.dw-meta label')).toHaveText(['due', 'starts', 'next', 'left off'])
  const box = async (id: string) => (await page.locator(id).boundingBox())!
  expect(Math.abs((await box('#dw-due')).y - (await box('#dw-start')).y)).toBeLessThan(2)
  expect((await box('#dw-next')).width).toBeGreaterThan((await box('#dw-due')).width * 1.8)
  // Subtasks: 2 of 4 ticked, said as a count with a bar; ticking one moves both.
  await expect(page.getByTestId('drawer-count')).toHaveText('2 / 4 · 50%')
  const bar = () => d.locator('.dw-bar i').evaluate((el) => Math.round((el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width) * 100))
  await d.locator('.dw-tick[aria-checked="false"]').first().click()
  await expect(page.getByTestId('drawer-count')).toHaveText('3 / 4 · 75%')
  await expect.poll(bar).toBe(75)
  // The handoff buttons are one family: the same height and outline.
  const acts = d.locator('.dw-acts .dw-btn')
  await expect(acts).toHaveText(['open in cowork', 'copy as brief', 'start clock', 'paste report'])
  const drawn = await acts.evaluateAll((els) => els.map((el) => `${getComputedStyle(el).height} ${getComputedStyle(el).boxShadow} ${getComputedStyle(el).backgroundColor}`))
  expect(new Set(drawn).size).toBe(1)
})

test('a note typed at the foot of the card lands on its trail and goes nowhere; n on a row does the same', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost') && !r.url().startsWith('http://127.0.0.1') && !r.url().startsWith('data:')) asked.push(r.url())
  })
  await page.goto('/')
  await card(page, 4).click()
  const note = page.getByTestId('drawer-note')
  const add = page.getByTestId('drawer-note-add')
  await expect(note).toHaveAttribute('placeholder', 'add a note…')
  await expect(add).toHaveText('add')
  await expect(add).toBeDisabled()
  await note.fill('petra wants the legend moved left')
  await note.press('Enter')
  await expect(page.getByTestId('say')).toHaveText('NETWORK MAP noted')
  await expect(note).toHaveValue('')
  await expect(drawer(page).locator('.dw-trail li').first()).toContainText('petra wants the legend moved left')
  // The button does what Enter does.
  await note.fill('second thought')
  await add.click()
  await expect(drawer(page).locator('.dw-trail li').first()).toContainText('second thought')
  await expect(note).toBeFocused()
  // Esc leaves the line; one Ctrl+Z takes the last note back.
  await page.keyboard.press('Escape')
  expect(await focusInDrawer(page)).toBe(true)
  await page.keyboard.press('Control+z')
  await expect(drawer(page).locator('.dw-trail')).not.toContainText('second thought')
  await expect(drawer(page).locator('.dw-trail li').first()).toContainText('petra wants the legend moved left')
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toHaveCount(0)

  // From the directory: n, type, Enter. From the prompt line: note PATH "TEXT".
  await openDirectory(page)
  await rowName(page, 14).click()
  await page.keyboard.press('n')
  const field = row(page, 14).getByRole('textbox', { name: 'Note' })
  await field.fill('ask about the footer links')
  await field.press('Enter')
  await expect(page.getByTestId('say')).toHaveText('NAV RESTRUCTURE noted')
  await page.keyboard.press('Enter')
  await expect(drawer(page).locator('.dw-trail li').first()).toContainText('ask about the footer links')
  expect(asked).toEqual([])
})

