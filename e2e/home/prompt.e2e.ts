import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'
import type { Doc } from '../../src/model/types'

/*
 * The prompt line, the right-click menu and the move picker: one input that
 * filters both sides and runs verbs, says what Enter will do before you
 * press it, then offers undo; a menu that lists every action for a row with
 * its key; a small picker for `m`.
 */

const home = (page: Page) => page.getByTestId('home')
const input = (page: Page) => page.getByTestId('prompt-input')
const hint = (page: Page) => page.getByTestId('prompt-hint')
const say = (page: Page) => page.getByTestId('say')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const nameOf = (page: Page, id: number) => row(page, id).locator('[data-part="name"]')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const menu = (page: Page) => page.getByTestId('menu')
const picker = (page: Page) => page.getByTestId('picker')

type Saved = { id: number; title: string; parent: number | null; status: string }
const nodeOf = async (page: Page, id: number) => (await settled(page), page.evaluate((id) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.id === id), id))
const count = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).length))

async function open(page: Page) {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
}

async function type(page: Page, line: string) {
  await page.keyboard.press(':')
  await expect(input(page)).toBeFocused()
  await input(page).fill(line)
}

test.describe('the prompt line', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('/, : and Ctrl+K each focus the one input', async ({ page }) => {
    await open(page)
    for (const key of ['/', ':', 'Control+k']) {
      await page.locator('body').click({ position: { x: 700, y: 400 } })
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await expect(input(page)).not.toBeFocused()
      await page.keyboard.press(key)
      await expect(input(page)).toBeFocused()
      await expect(input(page)).toHaveValue('')
      await page.keyboard.press('Escape')
      await expect(input(page)).not.toBeFocused()
    }
  })

  test('the path reads jake@vault ~/ $ and follows cd', async ({ page }) => {
    await open(page)
    await expect(page.locator('.prompt')).toContainText('jake@vault')
    await expect(page.getByTestId('prompt-path')).toHaveText('~/ $')
    await type(page, 'cd harbour')
    await expect(hint(page)).toHaveText('⏎ ~/harbour')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('prompt-path')).toHaveText('~/harbour $')
    await expect(input(page)).toHaveValue('')
  })

  test('typing filters: rows leave the directory, cards dim, the hint counts; Esc clears, then leaves', async ({ page }) => {
    await open(page)
    await type(page, 'hero')
    await expect(hint(page)).toHaveText('1 match · esc clears')
    await expect(row(page, 10)).toBeVisible()
    await expect(row(page, 14)).toHaveCount(0)
    await expect(card(page, 14)).toHaveAttribute('data-dim', '1')
    await expect(card(page, 10)).not.toHaveAttribute('data-dim', '1')

    await page.keyboard.press('Escape')
    await expect(input(page)).toHaveValue('')
    await expect(input(page)).toBeFocused()
    await expect(row(page, 14)).toBeVisible()
    await expect(card(page, 14)).not.toHaveAttribute('data-dim', '1')
    await expect(hint(page)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(input(page)).not.toBeFocused()
  })

  test('mv nav a says what it will do, Enter moves the card, the say offers an undo that works', async ({ page }) => {
    await open(page)
    await type(page, 'mv nav a')
    await expect(hint(page)).toHaveText('⏎ NAV RESTRUCTURE → ACTIVE')
    await expect(hint(page)).toHaveAttribute('data-tone', 'go')
    // A command never filters.
    await expect(row(page, 24)).toBeVisible()
    await expect(card(page, 24)).not.toHaveAttribute('data-dim', '1')

    await page.keyboard.press('Enter')
    await expect(input(page)).toHaveValue('')
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('active')
    await expect(page.getByTestId('lane-active').getByTestId('card-14')).toBeVisible()
    await expect(say(page)).toContainText('NAV RESTRUCTURE → ACTIVE')
    await page.getByTestId('undo').click()
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('pending')
  })

  test('done hero and start import run the same way', async ({ page }) => {
    await open(page)
    await type(page, 'done hero')
    await expect(hint(page)).toHaveText(/^⏎ done\. redraw the hero/)
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 10))?.status).toBe('done')
    await expect(page.getByTestId('undo')).toBeVisible()

    await input(page).fill('start import')
    await expect(hint(page)).toHaveText('⏎ LEDGER IMPORT → ACTIVE')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 24))?.status).toBe('active')
  })

  test('done hero on the prompt line counts in done today and writes the trail line, as d does', async ({ page }) => {
    await open(page)
    const chute = page.getByTestId('chute')
    await expect(chute).toContainText('done today 0')
    await type(page, 'done hero')
    await page.keyboard.press('Enter')
    await expect(chute).toContainText('done today 1')
    // The claude mark goes: Jake changed it.
    await expect(row(page, 10)).not.toHaveAttribute('data-claude', '')
    await type(page, 'open hero')
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('drawer').locator('.dw-trail')).toContainText('→ DONE')
    await page.keyboard.press('Escape')
    // The fourth ACTIVE by command gets the same nudge as by key.
    await type(page, 'start import')
    await page.keyboard.press('Enter')
    await type(page, 'start phone')
    await expect(hint(page)).toHaveText('⏎ no. finish something.')
    await page.keyboard.press('Enter')
    await expect(say(page)).toContainText('no. finish something.')
  })

  test('the offered undo still works after the tab was hidden and shown again', async ({ page }) => {
    await open(page)
    await type(page, 'rm import')
    await page.keyboard.press('Enter')
    await expect.poll(async () => await nodeOf(page, 24)).toBeUndefined()
    const flip = (state: 'hidden' | 'visible') =>
      page.evaluate((s) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
        document.dispatchEvent(new Event('visibilitychange'))
      }, state)
    await flip('hidden')
    await expect.poll(() => page.evaluate(() => Number(localStorage.getItem('vault:seen')))).toBeGreaterThan(0)
    await flip('visible')
    await page.getByTestId('undo').click()
    await expect.poll(async () => (await nodeOf(page, 24))?.title).toBe('LEDGER IMPORT')
  })

  test('words that match nothing at ~ are a task for unsorted/, made on Enter with the folder; undo takes both', async ({ page }) => {
    await open(page)
    const before = await count(page)
    await type(page, 'CALL THE BANK')
    await expect(hint(page)).toHaveText('⏎ touch unsorted/CALL THE BANK')
    expect(await count(page)).toBe(before)
    await page.keyboard.press('Enter')
    await expect(input(page)).toHaveValue('')
    await expect(say(page)).toContainText('touch unsorted/CALL THE BANK')
    await expect.poll(() => count(page)).toBe(before + 2)
    // The prompt stays at the top: the new folder is not the one in scope.
    await expect(page.getByTestId('prompt-path')).toContainText('~/ $')
    await page.getByTestId('undo').click()
    await expect.poll(() => count(page)).toBe(before)
  })

  test('a leading folder/ on the line files the task there', async ({ page }) => {
    await open(page)
    const before = await count(page)
    await type(page, 'harbour/ SEND THE INVOICE !fri')
    await expect(hint(page)).toHaveText('⏎ touch harbour/SEND THE INVOICE !fri')
    await page.keyboard.press('Enter')
    await expect(say(page)).toContainText('touch harbour/SEND THE INVOICE')
    await expect.poll(() => count(page)).toBe(before + 1)
  })

  test(':frobnicate is not a thing and stays to be fixed', async ({ page }) => {
    await open(page)
    const before = await count(page)
    await type(page, ':frobnicate x')
    await expect(hint(page)).toHaveText('not a thing.')
    await expect(hint(page)).toHaveAttribute('data-tone', 'wr')
    await page.keyboard.press('Enter')
    await expect(input(page)).toHaveValue(':frobnicate x')
    await page.keyboard.press('Escape')
    await expect(say(page)).toHaveText('not a thing.')
    expect(await count(page)).toBe(before)
  })

  test('a bare undo says it will undo before Enter, and Enter undoes', async ({ page }) => {
    await open(page)
    await type(page, 'undo')
    await expect(hint(page)).toHaveText('nothing to undo.')
    await input(page).fill('mv nav a')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('active')
    await input(page).fill('undo')
    await expect(hint(page)).toHaveText('⏎ undo')
    await expect(hint(page)).toHaveAttribute('data-tone', 'go')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('pending')
    await expect(input(page)).toHaveValue('')
  })

  test('after a Ctrl+Z the bare undo follows the stack, not the say: it names no change and Enter does exactly what it says', async ({ page }) => {
    await open(page)
    await type(page, 'start import')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 24))?.status).toBe('active')
    await input(page).fill('mv nav a')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('active')
    // The fourth ACTIVE: the nudge, as by key.
    await expect(say(page)).toContainText('no. finish something.')
    // Ctrl+Z from the keys (not the line) takes the move back; the say naming it stays.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('pending')
    await expect(say(page)).toContainText('no. finish something.')

    await type(page, 'undo')
    await expect(hint(page)).toHaveText('⏎ undo')
    await page.keyboard.press('Enter')
    // What it undid is the earlier change, and nothing else.
    await expect.poll(async () => (await nodeOf(page, 24))?.status).toBe('pending')
    expect((await nodeOf(page, 14))?.status).toBe('pending')

    await input(page).fill('undo')
    await expect(hint(page)).toHaveText('nothing to undo.')
    await expect(hint(page)).toHaveAttribute('data-tone', 'wr')
    await page.keyboard.press('Enter')
    await expect(input(page)).toHaveValue('undo')
    expect((await nodeOf(page, 24))?.status).toBe('pending')
  })

  test('a bare undo inside a folder is still undo, never a task called undo', async ({ page }) => {
    await open(page)
    await type(page, 'cd harbour')
    await page.keyboard.press('Enter')
    await input(page).fill('start import')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 24))?.status).toBe('active')
    const before = await count(page)
    await input(page).fill('undo')
    await expect(hint(page)).toHaveText('⏎ undo')
    await page.keyboard.press('Enter')
    await expect.poll(async () => (await nodeOf(page, 24))?.status).toBe('pending')
    expect(await count(page)).toBe(before)
  })

  test('inside a folder, words that match nothing offer the touch, and Enter makes it', async ({ page }) => {
    await open(page)
    await type(page, 'cd harbour')
    await page.keyboard.press('Enter')
    await input(page).fill('zzz')
    await expect(hint(page)).toHaveText('⏎ touch harbour/zzz')
    // The create line matched nothing: every card dims, as the directory empties.
    await expect(card(page, 10)).toHaveAttribute('data-dim', '1')
    await expect(card(page, 14)).toHaveAttribute('data-dim', '1')
    const before = await count(page)
    await page.keyboard.press('Enter')
    await expect.poll(() => count(page)).toBe(before + 1)
    await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.title === 'zzz')?.parent)).toBe(1)
  })

  test("the create line makes the name exactly as typed: apostrophes, quotes and slashes", async ({ page }) => {
    await open(page)
    await type(page, 'cd harbour')
    await page.keyboard.press('Enter')
    const parentOf = (title: string) =>
      page.evaluate((t) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.title === t)?.parent, title)
    for (const name of ["zzq it's here", 'zzq "hero" copy', 'zzq a/b test']) {
      await input(page).fill(name)
      await expect(hint(page)).toHaveText(`⏎ touch harbour/${name}`)
      await page.keyboard.press('Enter')
      await expect.poll(() => parentOf(name), name).toBe(1)
      await expect(say(page)).toContainText(`touch harbour/${name}`)
    }
  })

  test('Tab completes a path; ↑ and ↓ recall the lines run before', async ({ page }) => {
    await open(page)
    await type(page, 'cd led')
    await page.keyboard.press('Tab')
    await expect(input(page)).toHaveValue('cd ledger/')
    await expect(input(page)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('prompt-path')).toHaveText('~/ledger $')
    await input(page).fill('cd ~')
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowUp')
    await expect(input(page)).toHaveValue('cd ~')
    await page.keyboard.press('ArrowUp')
    await expect(input(page)).toHaveValue('cd ledger/')
    await page.keyboard.press('ArrowDown')
    await expect(input(page)).toHaveValue('cd ~')
    await page.keyboard.press('ArrowDown')
    await expect(input(page)).toHaveValue('')
  })

  test('the delete confirm takes y or n on the line itself, nothing else', async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 3 }))
    await page.keyboard.press('x')
    await expect(say(page)).toHaveText('this takes 7 things with it. sure?')
    // `:` is not an answer, so the line is reached with the mouse while the question is up.
    await input(page).click()
    await page.keyboard.press('q')
    await expect(input(page)).toHaveValue('')
    // A paste while the question is up does not come back afterwards.
    await input(page).fill('pasted')
    await expect(input(page)).toHaveValue('')
    await expect(say(page)).toHaveText('this takes 7 things with it. sure?')
    await page.keyboard.press('Enter')
    await expect(say(page)).not.toContainText('sure?')
    await expect(input(page)).toHaveValue('')
    expect(await nodeOf(page, 3)).toBeTruthy()

    await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 3 }))
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await page.keyboard.press('x')
    await expect(say(page)).toContainText('sure?')
    await input(page).click()
    // Ctrl+Y is redo, not yes; only a bare y answers.
    await page.keyboard.press('Control+y')
    await expect(say(page)).toContainText('sure?')
    expect(await nodeOf(page, 3)).toBeTruthy()
    await page.keyboard.press('y')
    await expect.poll(() => nodeOf(page, 3)).toBeUndefined()
  })
})

test.describe('two tasks that both start with na', () => {
  test('Review Focus 3: mv na a with two NAV tasks asks which one, and Enter changes nothing', async ({ context, page }) => {
    const doc: Doc = sample()
    doc.nodes.push({ id: 40, title: 'NAV LABELS', status: 'pending', parent: 1 })
    await plant(context, doc)
    await open(page)
    await type(page, 'mv na a')
    await expect(hint(page)).toHaveText(/^which one\? NAV LABELS, NAV RESTRUCTURE/)
    await expect(hint(page)).toHaveAttribute('data-tone', 'wr')
    await page.keyboard.press('Enter')
    // Refused: the line stays so one word can be fixed.
    await expect(input(page)).toHaveValue('mv na a')
    await page.keyboard.press('Escape')
    await expect(say(page)).toContainText('which one?')
    await expect(page.getByTestId('undo')).toHaveCount(0)
    expect((await nodeOf(page, 14))?.status).toBe('pending')
    expect((await nodeOf(page, 40))?.status).toBe('pending')
  })
})

test.describe('the right-click menu and the picker', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('right-click a task row: every action with its key; rename opens the field', async ({ page }) => {
    await open(page)
    await nameOf(page, 14).click({ button: 'right' })
    await expect(menu(page)).toBeVisible()
    const rename = menu(page).getByRole('menuitem', { name: /^rename/ })
    await expect(rename).toContainText('r')
    await expect(rename.locator('kbd')).toHaveText('r')
    await expect(menu(page).getByRole('menuitem', { name: /^delete/ }).locator('kbd')).toHaveText('x')
    await expect(menu(page).getByRole('menuitem').first()).toBeFocused()
    // Kept inside the window.
    const box = (await menu(page).boundingBox())!
    // Never over the prompt line (38px).
    expect(box.y + box.height).toBeLessThanOrEqual(900 - 38)
    expect(box.x + box.width).toBeLessThanOrEqual(1440)

    await rename.click()
    await expect(menu(page)).toHaveCount(0)
    await expect(row(page, 14).getByTestId('field')).toBeFocused()
    await page.keyboard.press('Escape')
  })

  test('j/k and arrows move, Enter runs, Esc closes; Shift+F10 opens it at the cursor', async ({ page }) => {
    await open(page)
    await nameOf(page, 14).click()
    await expect(row(page, 14)).toHaveAttribute('data-cursor', '')
    await page.keyboard.press('Shift+F10')
    await expect(menu(page)).toBeVisible()
    // At the cursor on the open side: the board is open, so under the card.
    const rowBox = (await card(page, 14).boundingBox())!
    const box = (await menu(page).boundingBox())!
    expect(Math.abs(box.x - rowBox.x)).toBeLessThan(2)
    expect(box.y).toBeGreaterThanOrEqual(0)
    expect(box.y + box.height).toBeLessThanOrEqual(900 - 38)

    const items = menu(page).getByRole('menuitem')
    await expect(items.nth(0)).toBeFocused()
    await page.keyboard.press('j')
    await expect(items.nth(1)).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(items.nth(2)).toBeFocused()
    await page.keyboard.press('k')
    await expect(items.nth(1)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)

    await page.keyboard.press('Shift+F10')
    const done = menu(page).getByRole('menuitem', { name: /^done/ })
    await done.focus()
    await page.keyboard.press('Enter')
    await expect(menu(page)).toHaveCount(0)
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('done')
  })

  test('? opens the keys sheet with every action', async ({ page }) => {
    await open(page)
    await page.keyboard.press('?')
    await expect(menu(page)).toBeVisible()
    await expect(menu(page)).toContainText('man vault')
    for (const [label, key] of [
      ['move the cursor', 'j'],
      ['rename', 'r'],
      ['delete', 'x'],
      ['the palette', 'Ctrl+K'],
      ['man', '?'],
    ]) {
      await expect(menu(page).locator('[data-action]', { hasText: label }).first()).toContainText(key)
    }
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
  })

  test('m on a task opens the picker; typing narrows, Enter moves it under ledger', async ({ page }) => {
    await open(page)
    await nameOf(page, 14).click()
    await page.keyboard.press('m')
    await expect(picker(page)).toBeVisible()
    const pick = picker(page).getByRole('textbox')
    await expect(pick).toBeFocused()
    // Never the row itself.
    await expect(picker(page).getByRole('option', { name: /NAV RESTRUCTURE/ })).toHaveCount(0)
    await pick.fill('led')
    await expect(picker(page).getByRole('option').first()).toHaveText(/ledger\/$/)
    await page.keyboard.press('Enter')
    await expect(picker(page)).toHaveCount(0)
    await expect.poll(async () => (await nodeOf(page, 14))?.parent).toBe(2)
  })

  test('the picker never offers a row inside the one being moved; Esc cancels', async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.__vault!.run('move', { id: 1 }))
    await expect(picker(page)).toBeVisible()
    await picker(page).getByRole('textbox').fill('network')
    await expect(picker(page).getByRole('option')).toHaveCount(0)
    await expect(picker(page)).toContainText('_')
    await picker(page).getByRole('textbox').fill('')
    await expect(picker(page).getByRole('option', { name: /^harbour/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    expect((await nodeOf(page, 1))?.parent).toBe(null)
  })
})

test('a held save keeps its own mark on the prompt line until it is answered', async ({ context, page }) => {
  // An unreadable save, and storage too full to set it aside: VAULT must not save over it until told.
  await context.addInitScript(() => {
    if (sessionStorage.getItem('e2e:planted')) return
    sessionStorage.setItem('e2e:planted', '1')
    localStorage.clear()
    localStorage.setItem('vault:doc', '{not a board')
    localStorage.setItem('vault:test', '1')
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('vault:unreadable:')) throw new DOMException('full', 'QuotaExceededError')
      return set.call(this, key, value)
    }
  })
  await open(page)
  const held = page.getByTestId('held')
  await expect(held).toContainText("not saving: the saved board couldn't be read or set aside")
  // Other messages come and go; the mark stays, and nothing is written.
  await type(page, 'mkdir acme')
  await page.keyboard.press('Enter')
  await expect(say(page)).toContainText('mkdir acme/')
  await expect(held).toBeVisible()
  await type(page, 'zzzz')
  await expect(held).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('vault:doc'))).toBe('{not a board')
  await held.getByRole('button', { name: 'save over it' }).click()
  await expect(held).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vault:doc')?.includes('acme'))).toBe(true)
})

test.describe('closing a floating list gives focus back', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('the menu, the keys sheet and the picker return focus to where it was', async ({ page }) => {
    await open(page)
    const opener = nameOf(page, 14)
    await opener.click()
    await page.keyboard.press('Shift+F10')
    await expect(menu(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu(page)).toHaveCount(0)
    await expect(opener).toBeFocused()

    await page.keyboard.press('?')
    await expect(menu(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(opener).toBeFocused()

    await page.keyboard.press('m')
    await expect(picker(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(picker(page)).toHaveCount(0)
    await expect(opener).toBeFocused()
  })
})

test('a slow clipboard does not talk over a newer message', async ({ context, page }) => {
  await plant(context, sample())
  await context.addInitScript(() => {
    const w = window as unknown as { __clipDone?: () => void }
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>((done) => (w.__clipDone = done)) } })
  })
  await open(page)
  await type(page, 'brief nav')
  await page.keyboard.press('Enter')
  // Something else speaks while the browser is still deciding about the clipboard.
  await page.evaluate(() => window.__vault!.send({ type: 'say', say: { text: 'newer.', code: 0 } }))
  await expect(say(page)).toHaveText('newer.')
  await page.evaluate(() => (window as unknown as { __clipDone: () => void }).__clipDone())
  await page.waitForTimeout(150)
  await expect(say(page)).toHaveText('newer.')
})

test('copied. only when the clipboard took it; a refused clipboard says so and Cowork still opens', async ({ context, page }) => {
  await plant(context, sample())
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => Promise.reject(new Error('refused')) } })
  })
  await open(page)
  await type(page, 'brief nav')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText('not copied: this browser refused the clipboard.')
  await expect(say(page)).toHaveAttribute('data-tone', 'wr')
  await page.evaluate(() => window.__vault!.run('cowork', { id: 4 }))
  await expect(say(page)).toHaveText('not copied: this browser refused the clipboard.')
  await expect(home(page)).toHaveAttribute('data-last-link', /^claude:\/\//)
})
