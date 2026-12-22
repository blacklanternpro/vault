import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * Paste a tree, inbox drafts, copy as tree. Ctrl+V of a list makes a draft in
 * inbox/ (a note in the save file); `m` files it under a folder,
 * `x` drops it, each one undo step. Pasted text is only ever names. Sample
 * ids: harbour 1, ledger 2 (TENANT PORTAL 20, subtasks 21–23; LEDGER IMPORT 24),
 * vault 3; 31 rows in all.
 */

const home = (page: Page) => page.getByTestId('home')
const say = (page: Page) => page.getByTestId('say')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const dir = (page: Page) => page.getByTestId('dir')
const picker = (page: Page) => page.getByTestId('picker')

type Saved = { id: number; title: string; parent: number | null; status: string }
const count = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).length))
const saved = async (page: Page) => (await settled(page), page.evaluate(() => JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]))

/** A paste event as the browser sends one after Ctrl+V, carrying `text`. */
const paste = (page: Page, text: string) =>
  page.evaluate((t) => {
    const data = new DataTransfer()
    data.setData('text/plain', t)
    window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, text)
/** A draft's head row in inbox/. */
const head = (page: Page) => page.locator('[data-testid^="draft-"]')

async function open(page: Page) {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)
}

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('a pasted list waits in inbox/ as a draft; m files it; Ctrl+Z brings the draft back; x drops it', async ({ page }) => {
  await open(page)
  await paste(page, 'LAUNCH\n  write copy\n  [x] book venue\nFOLLOW UP')
  await expect(say(page)).toHaveText('pasted a tree → inbox/ · 4 lines')
  await expect(home(page)).toHaveAttribute('data-face', 'tree')
  await expect(head(page)).toContainText('2 tasks · 4 lines · drag onto a folder')
  await expect(head(page)).toContainText('untitled/')
  await expect(dir(page)).toContainText('[x] book venue')
  // Dashed until filed: every line hangs off a dashed stem, in the stems' grey.
  const stems = await dir(page).locator('.dr-dh .dr-pv .dr-pc').evaluateAll((els) =>
    els.map((el) => {
      const [tick, stem] = [getComputedStyle(el, '::before'), getComputedStyle(el, '::after')]
      return `${tick.borderTopStyle} ${stem.borderLeftStyle} ${tick.borderTopColor}`
    }),
  )
  expect(stems).toEqual(Array(4).fill('dashed dashed rgb(123, 128, 138)'))
  // The inbox icon carries a dot while a draft waits, and its name says so.
  await expect(page.locator('.spine-dot')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Go to the inbox, 1 waiting', exact: true })).toBeVisible()
  await expect.poll(() => count(page)).toBe(31)

  await page.keyboard.press('m')
  await expect(picker(page)).toBeVisible()
  await expect(picker(page)).toContainText('+ new folder untitled/')
  await picker(page).locator('input').fill('ledg')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText('filed 4 rows → ledger/ · undo')
  await expect(dir(page)).toContainText('LAUNCH')
  await expect(head(page)).toHaveCount(0)
  await expect.poll(() => count(page)).toBe(35)
  const launch = (await saved(page)).find((n) => n.title === 'LAUNCH')!
  expect(launch).toMatchObject({ parent: 2, status: 'pending' })
  expect((await saved(page)).find((n) => n.title === 'book venue')).toMatchObject({ parent: launch.id, status: 'done' })

  await page.keyboard.press('Control+z')
  await expect(head(page)).toHaveCount(1)
  await expect.poll(() => count(page)).toBe(31)

  await page.keyboard.press('i')
  await expect(head(page).locator('[data-part="name"]')).toHaveClass(/dr-cur/)
  await page.keyboard.press('x')
  await expect(say(page)).toHaveText('draft dropped. undo')
  await expect(dir(page)).toContainText('nothing waiting')
  await expect(head(page)).toHaveCount(0)
  await expect(page.locator('.spine-dot')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Go to the inbox', exact: true })).toBeVisible()
})

test('text that looks like commands only makes a draft (Review Focus 3); a paste of your own yank is a put', async ({ page }) => {
  await open(page)
  await paste(page, ':rm -r harbour\nmv harbour/NAV dusted')
  await expect(head(page)).toContainText('2 tasks · 2 lines')
  await expect(row(page, 1)).toBeVisible()
  await expect(dir(page)).toContainText(':rm -r harbour')
  await expect.poll(() => count(page)).toBe(31)
  // A click anywhere on the head puts the keys on the draft, not only on its name.
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 14, zone: 'tree' }))
  await expect(head(page).locator('[data-part="name"]')).not.toHaveClass(/dr-cur/)
  await head(page).locator('.dr-meta').click()
  await expect(head(page).locator('[data-part="name"]')).toHaveClass(/dr-cur/)
  await expect(row(page, 14)).not.toHaveAttribute('data-cursor', '')
  expect((await saved(page)).find((n) => n.id === 14)!.status).toBe('pending')
  // Enter or Space on the focused head's name does what the click does, with a cursor row elsewhere: the keys go to the draft, and the cursor's task is left alone.
  for (const press of ['Enter', ' ']) {
    await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 14, zone: 'tree' }))
    await expect(head(page).locator('[data-part="name"]')).not.toHaveClass(/dr-cur/)
    await head(page).locator('[data-part="name"]').focus()
    await page.keyboard.press(press)
    await expect(head(page).locator('[data-part="name"]')).toHaveClass(/dr-cur/)
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(page.getByTestId('marks')).toHaveCount(0)
  }

  await page.evaluate(() => window.__vault!.run('export-tree', { id: 2 }))
  await expect(say(page)).toHaveText('copied the tree · 6 lines')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'ledger/\n  TENANT PORTAL\n    [x] tenant login\n    [ ] rent ledger view\n    [ ] repair requests\n  LEDGER IMPORT',
  )

  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 24, zone: 'tree' }))
  await page.keyboard.press('y')
  await expect(say(page)).toHaveText('yanked 1 row')
  await paste(page, 'LEDGER IMPORT')
  await expect(say(page)).toHaveText('put 1 row → ledger/')
  await expect(head(page)).toHaveCount(1)
  await expect.poll(() => count(page)).toBe(32)

  // Windows gives a yank of several lines back as \r\n, often with one more at the end: still your own yank, still a put.
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 20, zone: 'tree' }))
  await page.keyboard.press('y')
  await expect(say(page)).toHaveText('yanked 1 row')
  const yanked = await page.evaluate(() => navigator.clipboard.readText())
  expect(yanked.split('\n')).toHaveLength(4)
  await paste(page, yanked.replace(/\n/g, '\r\n') + '\r\n')
  await expect(say(page)).toHaveText('put 1 row → ledger/')
  await expect(head(page)).toHaveCount(1)
  await expect.poll(() => count(page)).toBe(36)
})

test('a draft dragged onto a folder files there, onto + new folder it is a folder of its own; a draft is a note in the save file', async ({ page }) => {
  // Tall enough that inbox/ and the foot of the tree are both in view: a drag here never scrolls.
  await page.setViewportSize({ width: 1440, height: 1600 })
  await open(page)
  await paste(page, 'site/\n  HERO\n    [x] copy\n  NAV')
  await expect(head(page)).toContainText('site/')
  // Let the 0.6s swap finish, so the drag aims at rows that have stopped moving.
  await expect.poll(async () => (await page.getByTestId('dir').boundingBox())!.width).toBeCloseTo(1440 - 52 - 292, 0)
  await head(page).dragTo(row(page, 3))
  await expect(say(page)).toHaveText('filed 3 rows → vault/ · undo')
  await expect.poll(async () => (await saved(page)).filter((n) => n.parent === 3).map((n) => n.title)).toEqual(['THE NEW HOME', 'PHONE APP', 'HERO', 'NAV'])

  await paste(page, 'site/\n  HERO\n  NAV')
  await head(page).dragTo(page.getByTestId('new-folder'))
  await expect(say(page)).toHaveText('filed 2 rows → site/ · undo')
  await expect.poll(async () => (await saved(page)).filter((n) => n.parent === null).map((n) => n.title)).toEqual(['harbour', 'ledger', 'vault', 'site'])

  await paste(page, 'LAUNCH\n  write copy')
  await expect(head(page)).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('vault:doc')!).doc.notes.map((n: { id: string; text: string }) => [n.id.slice(0, 6), n.text]))).toEqual([['draft-', 'untitled/\n  LAUNCH\n    write copy']])
})

test('paste on the prompt line reads the clipboard; refused, it says to press ctrl+v', async ({ page, context }) => {
  await open(page)
  await page.evaluate(() => navigator.clipboard.writeText('site/\n  HERO\n  NAV'))
  await page.keyboard.press(':')
  await page.getByTestId('prompt-input').fill('paste')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText('pasted a tree → inbox/ · 2 lines')
  await expect(head(page)).toHaveCount(1)
  // Ctrl+V itself is left to the browser: the paste event it sends carries the text. In a text field it is the field's.
  await page.evaluate(() => navigator.clipboard.writeText('A\n  b\nC'))
  await page.getByTestId('prompt-input').focus()
  await page.keyboard.press('Control+v')
  await expect(page.getByTestId('prompt-input')).toHaveValue(/A/)
  await page.keyboard.press('Escape')
  await expect(head(page)).toHaveCount(1)
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+v')
  await expect(say(page)).toHaveText('pasted a tree → inbox/ · 3 lines')
  await expect(head(page)).toHaveCount(2)
  await context.clearPermissions()
  await page.evaluate(() => window.__vault!.exec('paste'))
  await expect(say(page)).toHaveText('no clipboard access. press ctrl+v instead')
  await expect(head(page)).toHaveCount(2)
})
