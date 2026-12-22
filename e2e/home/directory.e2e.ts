import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * The directory: a sideways unix tree of folders, tasks and subtasks that is
 * also the full editor (add, rename, tick, delete, move, reorder, status), in
 * its open form and tucked beside the board.
 */

const home = (page: Page) => page.getByTestId('home')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const nameOf = (page: Page, id: number) => row(page, id).locator('[data-part="name"]')
const field = (page: Page) => page.getByTestId('field')
const say = (page: Page) => page.getByTestId('say')

type Saved = { id: number; title: string; parent: number | null; status: string; due?: string; urgent?: boolean; next?: string }
/** The doc as the page last saved it. */
const saved = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).map((n) => n)))
const nodeOf = async (page: Page, id: number) => (await saved(page)).find((n) => n.id === id)
/** Row ids in screen order. */
const rowOrder = (page: Page) =>
  page.locator('[data-testid="dir"] [data-testid^="row-"]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-testid')!.slice(4))))

/** The day word the row shows for a date three days out (VOICE late-today: a weekday within a week). */
const in3 = () => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(Date.now() + 3 * 86_400_000).getDay()]

async function openDir(page: Page) {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await page.keyboard.press('v')
  await expect(home(page)).toHaveAttribute('data-face', 'tree')
  // Let the 0.6s swap finish, so drags and clicks aim at rows that have stopped moving.
  await expect.poll(async () => (await page.getByTestId('dir').boundingBox())!.width).toBeCloseTo(1440 - 52 - 292, 0)
}

test.describe('the directory, open', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('draws the nest: ~/, tonight/, inbox/, folders, tasks with quiet meta, subtasks with boxes', async ({ page }) => {
    await openDir(page)
    const dir = page.getByTestId('dir')
    await expect(dir.getByText('~/', { exact: true })).toBeVisible()
    await expect(dir.locator('[data-place="tonight"]')).toBeVisible()
    await expect(dir.locator('[data-place="inbox"]')).toBeVisible()
    await expect(dir).toContainText('nothing waiting')
    await expect(nameOf(page, 1)).toHaveText('harbour/')
    await expect(row(page, 4)).toContainText('active')
    await expect(row(page, 4)).toContainText('2/4') // the loose one has its own card
    await expect(row(page, 14)).toContainText('2d late')
    // A row Claude wrote ends in one arrow, named for a screen reader; the word is not drawn.
    await expect(row(page, 10).getByRole('img', { name: 'Claude wrote this', exact: true })).toHaveText('←')
    await expect(row(page, 10)).not.toContainText('claude')
    await expect(row(page, 5)).toContainText('[x]')
    await expect(row(page, 8)).toContainText('[ ]')
    // Every pointer target is at least 24 by 24.
    await row(page, 24).hover()
    for (const target of [page.getByTestId('new-folder'), page.getByTestId('ghost-1'), row(page, 8).getByRole('checkbox'), row(page, 24).getByRole('button', { name: 'New row', exact: true }), row(page, 24).getByRole('button', { name: 'Delete LEDGER IMPORT', exact: true })]) {
      const b = (await target.boundingBox())!
      expect(b.width).toBeGreaterThanOrEqual(24)
      expect(b.height).toBeGreaterThanOrEqual(24)
    }
    // A tonight pick moves the cursor to the real row.
    await dir.locator('[data-tonight="15"]').click()
    await expect(row(page, 15)).toHaveAttribute('data-cursor', '')
  })

  test('N adds a folder; Esc on an empty new row leaves no row', async ({ page }) => {
    await openDir(page)
    const before = (await rowOrder(page)).length
    await page.keyboard.press('Shift+N')
    await expect(field(page)).toBeFocused()
    await page.keyboard.type('acme')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-testid^="row-"] [data-part="name"]', { hasText: /^acme\/_?$/ })).toHaveCount(1)
    await expect(field(page)).toHaveCount(0)
    expect((await rowOrder(page)).length).toBe(before + 1)

    await page.keyboard.press('Shift+N')
    await expect(field(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(field(page)).toHaveCount(0)
    expect((await rowOrder(page)).length).toBe(before + 1)
  })

  test('the ghost row takes a whole line with its marks; a bad date keeps the field and says so', async ({ page }) => {
    await openDir(page)
    await page.getByTestId('ghost-1').click()
    await expect(field(page)).toBeFocused()
    await page.keyboard.type('NAV RESTRUCTURE !+3d ^urgent > call petra')
    await page.keyboard.press('Enter')
    await expect(row(page, 32)).toContainText('NAV RESTRUCTURE')
    await expect(row(page, 32)).toContainText(`!${in3()}`)
    await expect(row(page, 32)).toContainText('^')
    expect(await nodeOf(page, 32)).toMatchObject({ parent: 1, urgent: true, next: 'call petra' })

    await page.getByTestId('ghost-1').click()
    await page.keyboard.type('x !5/12')
    await page.keyboard.press('Enter')
    await expect(field(page)).toBeVisible()
    await expect(field(page)).toHaveValue('x !5/12')
    await expect(say(page)).toContainText('not a date. try fri, tmrw, +3d, 2026-12-05')
  })

  test('+ adds a subtask; r renames verbatim; d ticks; x deletes with undo', async ({ page }) => {
    await openDir(page)
    await row(page, 24).hover()
    await row(page, 24).getByRole('button', { name: 'New row', exact: true }).click()
    await page.keyboard.type('spec it')
    await page.keyboard.press('Enter')
    await expect(row(page, 32)).toContainText('spec it')
    expect(await nodeOf(page, 32)).toMatchObject({ parent: 24 })
    await expect(row(page, 32)).toHaveAttribute('data-cursor', '')

    await page.keyboard.press('r')
    await field(page).fill('A > B')
    await page.keyboard.press('Enter')
    await expect(nameOf(page, 32)).toHaveText('A > B_')
    expect((await nodeOf(page, 32))!.title).toBe('A > B')

    await page.keyboard.press('d')
    await expect(row(page, 32)).toContainText('[x]')

    await page.keyboard.press('x')
    await expect(say(page)).toHaveText(/gone\. undo$/)
    await expect(row(page, 32)).toHaveCount(0)
    await page.getByTestId('undo').click()
    await expect(row(page, 32)).toBeVisible()
  })

  test('x on a folder with things in it asks; n keeps it, y takes it', async ({ page }) => {
    await openDir(page)
    await nameOf(page, 3).click()
    await page.keyboard.press('x')
    await expect(say(page)).toHaveText('this takes 7 things with it. sure?')
    await page.keyboard.press('n')
    await expect(row(page, 3)).toBeVisible()
    await page.keyboard.press('x')
    await page.keyboard.press('y')
    await expect(row(page, 3)).toHaveCount(0)
    await expect(row(page, 25)).toHaveCount(0)
  })

  test('the folder + handle adds a task; a task shows its _ ghost only while the cursor is on it', async ({ page }) => {
    await openDir(page)
    await row(page, 2).hover()
    await row(page, 2).getByRole('button', { name: 'New row', exact: true }).click()
    await expect(field(page)).toBeFocused()
    await page.keyboard.type('INVOICING')
    await page.keyboard.press('Enter')
    await expect(page.locator('[data-node="2"] [data-testid="row-32"]')).toContainText('INVOICING')
    expect(await nodeOf(page, 32)).toMatchObject({ parent: 2 })

    // No cursor on it: a task draws no subtask ghost, and one without subtasks draws no stem.
    await expect(page.getByTestId('ghost-24')).toHaveCount(0)
    await expect(page.locator('[data-node="24"] > .dr-hd > i')).toHaveCount(0)
    await nameOf(page, 24).click()
    await page.getByTestId('ghost-24').click()
    await page.keyboard.type('mapping')
    await page.keyboard.press('Enter')
    expect(await nodeOf(page, 33)).toMatchObject({ parent: 24, title: 'mapping' })
  })

  test('Alt+↓ reorders, Tab indents, Shift+Tab outdents, 3 makes it active, m opens the picker', async ({ page }) => {
    await openDir(page)
    await nameOf(page, 14).click()
    await page.keyboard.press('Alt+ArrowDown')
    await expect.poll(async () => {
      const order = await rowOrder(page)
      return order.indexOf(14) > order.indexOf(15)
    }).toBe(true)

    await page.keyboard.press('Tab')
    await expect.poll(async () => (await nodeOf(page, 14))?.parent).toBe(15)
    await page.keyboard.press('Shift+Tab')
    await expect.poll(async () => (await nodeOf(page, 14))?.parent).toBe(1)

    await page.keyboard.press('3')
    await expect.poll(async () => (await nodeOf(page, 14))?.status).toBe('active')
    await expect(row(page, 14)).toContainText('active')

    await page.keyboard.press('m')
    await expect(page.getByTestId('picker')).toHaveCount(1)
  })

  test('drag onto a folder moves it there; onto a sibling\'s top edge reorders', async ({ page }) => {
    await openDir(page)
    await row(page, 14).dragTo(row(page, 2))
    await expect(page.locator('[data-node="2"] [data-testid="row-14"]')).toBeVisible()
    expect((await nodeOf(page, 14))!.parent).toBe(2)

    await row(page, 15).dragTo(row(page, 10), { targetPosition: { x: 20, y: 2 } })
    await expect.poll(async () => {
      const order = await rowOrder(page)
      return order.indexOf(15) < order.indexOf(10)
    }).toBe(true)
  })

  test('drag onto the top edge of a row under another parent moves it there, above that row, as one undo step', async ({ page }) => {
    await openDir(page)
    // motion pass 8 (in NETWORK MAP 4) onto the top edge of new headline 11 (in redraw the hero 10).
    await row(page, 8).dragTo(row(page, 11), { targetPosition: { x: 20, y: 2 } })
    await expect.poll(async () => (await nodeOf(page, 8))?.parent).toBe(10)
    const order = await rowOrder(page)
    expect(order.indexOf(8)).toBe(order.indexOf(11) - 1)
    await page.keyboard.press('Control+z')
    await expect.poll(async () => (await nodeOf(page, 8))?.parent).toBe(4)
  })

  test('drag onto tonight/ puts it on the shelf', async ({ page }) => {
    await openDir(page)
    await row(page, 24).dragTo(page.locator('[data-place="tonight"]'))
    await expect(page.locator('[data-tonight="24"]')).toBeVisible()
  })

  test('the cursor: reverse video ending _, j/k walk the nest, h folds, l unfolds', async ({ page }) => {
    await openDir(page)
    await nameOf(page, 4).click()
    await expect(row(page, 4)).toHaveAttribute('data-cursor', '')
    await expect(nameOf(page, 4)).toHaveText(/_$/)
    await expect(page.getByTestId('dir').locator('[data-cursor]')).toHaveCount(1)

    await page.keyboard.press('j')
    await expect(row(page, 5)).toHaveAttribute('data-cursor', '')
    await page.keyboard.press('k')
    await expect(row(page, 4)).toHaveAttribute('data-cursor', '')

    await page.keyboard.press('h')
    await expect(row(page, 5)).toBeHidden()
    await page.keyboard.press('l')
    await expect(row(page, 5)).toBeVisible()
  })

  test('a field edit is typed after the row name', async ({ page }) => {
    await openDir(page)
    await page.evaluate(() => window.__vault!.run('set-due', { id: 24 }))
    await expect(row(page, 24).getByTestId('field')).toHaveAttribute('placeholder', 'due')
    await field(page).fill('+3d')
    await page.keyboard.press('Enter')
    await expect(field(page)).toHaveCount(0)
    await expect(row(page, 24)).toContainText(`!${in3()}`)
  })

  test('a filter on the prompt line keeps only the paths to matches, marked', async ({ page }) => {
    await openDir(page)
    await page.evaluate(() => window.__vault!.send({ type: 'line', text: 'swap' }))
    await expect(row(page, 12).locator('mark')).toHaveText('swap')
    await expect(row(page, 29).locator('mark')).toHaveText('swap')
    await expect(row(page, 10)).toBeVisible()
    await expect(row(page, 14)).toHaveCount(0)
    await expect(row(page, 2)).toHaveCount(0)
    await expect(page.locator('[data-place="tonight"]')).toHaveCount(0)
  })
})

test.describe('the directory, tucked', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('subtasks fold away; a folder name focuses the board, a task name moves the cursor, neither swaps; r renames', async ({ page }) => {
    await page.goto('/')
    await expect(home(page)).toHaveAttribute('data-face', 'board')
    await expect(row(page, 5)).toBeHidden()
    await expect(row(page, 4)).toBeVisible()

    await nameOf(page, 1).click()
    await expect(page.getByTestId('prompt-path')).toHaveText('~/harbour $')
    await expect(home(page)).toHaveAttribute('data-face', 'board')

    await nameOf(page, 14).click()
    await expect(row(page, 14)).toHaveAttribute('data-cursor', '')
    await expect(home(page)).toHaveAttribute('data-face', 'board')

    await page.keyboard.press('r')
    await field(page).fill('NAV 2')
    await page.keyboard.press('Enter')
    await expect(nameOf(page, 14)).toHaveText('NAV 2_')

    // The heads of tonight/ and inbox/ are not live here: a click on them falls through too.
    await page.locator('[data-place="inbox"]').click({ force: true })
    await expect(home(page)).toHaveAttribute('data-face', 'tree')
    await page.keyboard.press('v')
    await expect(home(page)).toHaveAttribute('data-face', 'board')

    // Anything that is not a name falls through to the ground, which opens the directory.
    const box = (await page.getByTestId('dir').boundingBox())!
    await page.mouse.click(box.x + box.width - 12, box.y + box.height - 30)
    await expect(home(page)).toHaveAttribute('data-face', 'tree')
  })
})

test.describe('the directory, tucked, still edits', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('+ on a task opens the directory and types the new subtask there', async ({ page }) => {
    await page.goto('/')
    await expect(row(page, 4)).toBeVisible()
    await nameOf(page, 4).click()
    await expect(home(page)).toHaveAttribute('data-face', 'board')
    await page.keyboard.press('+')
    await expect(home(page)).toHaveAttribute('data-face', 'tree')
    await expect(field(page)).toBeVisible()
    await expect(field(page)).toBeFocused()
  })

  test('~/ is hidden at 0px and takes no focus', async ({ page }) => {
    await page.goto('/')
    await expect(row(page, 4)).toBeVisible()
    await expect(page.getByTestId('dir').getByText('~/', { exact: true })).toBeHidden()
  })

  test('with the board open, a lane add draws only the board\'s field', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('board')).toBeVisible()
    await page.evaluate(() => window.__vault!.exec('cd vault'))
    await page.getByTestId('ghost-rnd').click()
    await expect(page.getByTestId('lane-field')).toHaveCount(1)
    await expect(field(page)).toHaveCount(0)
    await expect(page.locator('input:focus')).toHaveCount(1)
  })
})

test.describe('a directory field left by a click', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('a rename, then a click on a card: the rename is kept and j moves the cursor', async ({ page }) => {
    await page.goto('/')
    await nameOf(page, 14).click()
    await page.keyboard.press('r')
    await field(page).fill('NAV 2')
    await page.getByTestId('card-20').click()
    await expect(field(page)).toHaveCount(0)
    await expect(nameOf(page, 14)).toHaveText('NAV 2')
    expect((await nodeOf(page, 14))!.title).toBe('NAV 2')
    await expect(page.getByTestId('drawer')).toBeVisible()
    // The keys are free: Esc closes the card, and j/k walk the lane.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(page.getByTestId('card-20')).toHaveAttribute('data-cursor', '1')
    await page.keyboard.press('k')
    await expect(page.getByTestId('card-4')).toHaveAttribute('data-cursor', '1')
    await page.keyboard.press('j')
    await expect(page.getByTestId('card-20')).toHaveAttribute('data-cursor', '1')
  })

  test('an empty new row left by a click closes; a bad date left by a click closes and says so', async ({ page }) => {
    await openDir(page)
    await nameOf(page, 24).click()
    await page.keyboard.press('o')
    await expect(field(page)).toBeFocused()
    await nameOf(page, 31).click()
    await expect(field(page)).toHaveCount(0)
    await expect(row(page, 31)).toHaveAttribute('data-cursor', '')
    await page.keyboard.press('!')
    await field(page).fill('blursday')
    await nameOf(page, 24).click()
    await expect(field(page)).toHaveCount(0)
    await expect(say(page)).toContainText('date')
    expect((await nodeOf(page, 31))!.due).toBeUndefined()
    await page.keyboard.press('j')
    await expect(row(page, 24)).not.toHaveAttribute('data-cursor', '')
  })
})

test('Review Focus 2: a 90-character name with no spaces cuts with an ellipsis and keeps the full name in title', async ({ context, page }) => {
  const doc = sample()
  const long = 'X'.repeat(90)
  doc.nodes.find((n) => n.id === 14)!.title = long
  await plant(context, doc)
  await openDir(page)
  const dir = page.getByTestId('dir')
  const h = async (id: number) => (await row(page, id).boundingBox())!.height
  expect(await h(14)).toBe(await h(24))
  const { scroll, client } = await dir.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
  expect(scroll).toBeLessThanOrEqual(client)
  await expect(row(page, 14)).toHaveAttribute('title', long)

  await page.keyboard.press('v')
  await expect(home(page)).toHaveAttribute('data-face', 'board')
  await expect.poll(() => dir.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(await h(14)).toBe(await h(24))

  // Tucked, the handles are pinned inside the 300px strip, over the end of the long name; x deletes it.
  await nameOf(page, 14).hover()
  const x = row(page, 14).getByRole('button', { name: `Delete ${long}`, exact: true })
  await expect(x).toBeVisible()
  const strip = (await dir.boundingBox())!
  const xb = (await x.boundingBox())!
  expect(xb.x + xb.width).toBeLessThanOrEqual(strip.x + strip.width)
  await x.click()
  await expect(row(page, 14)).toHaveCount(0)
  await expect(home(page)).toHaveAttribute('data-face', 'board')
})

test.describe('the directory, small fixes', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('a folder dragged onto a task does not go in; m on a folder offers nothing to go into', async ({ page }) => {
    await openDir(page)
    await row(page, 2).dragTo(row(page, 14))
    await page.waitForTimeout(200)
    expect((await nodeOf(page, 2))!.parent).toBeNull()
    await nameOf(page, 2).click()
    await page.keyboard.press('m')
    await expect(page.getByTestId('picker').getByRole('option')).toHaveCount(0)
  })

  test('a right-click on empty directory ground offers a new folder and the keys', async ({ page }) => {
    await openDir(page)
    const box = (await page.getByTestId('dir').boundingBox())!
    await page.mouse.click(box.x + box.width - 40, box.y + box.height - 40, { button: 'right' })
    const menu = page.getByTestId('menu')
    await expect(menu.locator('[data-action="new-folder"]')).toBeVisible()
    await expect(menu.locator('[data-action="help"]')).toBeVisible()
    await expect(menu.locator('[data-action="delete"]')).toHaveCount(0)
    await menu.locator('[data-action="new-folder"]').click()
    await expect(field(page)).toBeFocused()
  })
})

// A folder's branch is its own paint box (content-visibility) and its first row is flush with the top.
test('a focused name in the tree keeps its whole ring, in both faces', async ({ page, context }) => {
  await plant(context, sample())
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')
  for (const face of ['board', 'tree']) {
    if (face === 'tree') {
      await page.keyboard.press('v')
      await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
      await page.waitForTimeout(800)
    }
    const cut = await page.evaluate(() => {
      const bad: string[] = []
      document.querySelectorAll<HTMLElement>('[data-testid="dir"] button').forEach((el) => {
        const g = el.closest('.dr-c.g')
        if (!g || !el.offsetParent || el.closest('.dr-fold')) return
        el.focus()
        const s = getComputedStyle(el)
        const reach = Math.max(0, parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset))
        const b = el.getBoundingClientRect()
        const r = g.getBoundingClientRect()
        if (b.top - r.top < reach || b.left - r.left < reach || r.bottom - b.bottom < reach) bad.push((el.textContent ?? '').slice(0, 20))
      })
      return bad
    })
    expect(cut, face).toEqual([])
  }
})

/* Blue marks, it never paints: a board Claude wrote reads as calmly as one Jake typed (the owner's call, 22 Dec). */
test.describe('a board where every row is Claude\'s', () => {
  const INK = 'rgb(22, 24, 29)'
  const LATE = 'rgb(196, 41, 29)'
  const byClaude = (page: Page, id: number) => row(page, id).getByRole('img', { name: 'Claude wrote this', exact: true })
  const all = () => {
    const doc = sample()
    doc.nodes.forEach((n) => (n.by = 'claude'))
    Object.assign(doc.nodes.find((n) => n.id === 14)!, { urgent: true })
    return doc
  }

  test('names and stems are ink, late and urgent red, active green, r&d purple; the arrow alone is blue', async ({ context, page }) => {
    await plant(context, all())
    await openDir(page)
    for (const id of [1, 4, 14, 8]) await expect(nameOf(page, id)).toHaveCSS('color', INK)
    await expect(row(page, 14).getByText('2d late', { exact: true })).toHaveCSS('color', LATE)
    await expect(row(page, 14).getByText('^', { exact: true })).toHaveCSS('color', LATE)
    await expect(row(page, 4).getByText('active', { exact: true })).toHaveCSS('color', 'rgb(11, 99, 55)')
    await expect(row(page, 15).getByText('r&d', { exact: true })).toHaveCSS('color', 'rgb(107, 63, 212)')
    for (const id of [1, 4, 8]) await expect(byClaude(page, id)).toHaveCSS('color', 'rgb(11, 95, 224)')
    // The rule after a name, and the branch it leads to, are the tree's own grey.
    await expect(page.locator('[data-node="4"] > .dr-hd > i')).toHaveCSS('border-top-color', 'rgb(123, 128, 138)')
  })

  test('a renamed row is yours: its arrow goes, its folder keeps its own', async ({ context, page }) => {
    await plant(context, all())
    await openDir(page)
    await expect(byClaude(page, 14)).toBeVisible()
    await page.evaluate(() => window.__vault!.run('rename', { id: 14, text: 'NAV AGAIN' }))
    await expect(nameOf(page, 14)).toHaveText('NAV AGAIN')
    await expect(byClaude(page, 14)).toHaveCount(0)
    await expect(byClaude(page, 1)).toBeVisible()
  })

  test('the columns fit their longest name: no folder of 14 letters is cut, nor a task with its words, on the cursor too', async ({ context, page }) => {
    const doc = all()
    doc.nodes.find((n) => n.id === 2)!.title = 'fourteen-lette'
    doc.nodes.find((n) => n.id === 14)!.title = 'REAL DEVICE TEST PASS AGAIN'
    await plant(context, doc)
    await openDir(page)
    const cut = (id: number) => nameOf(page, id).evaluate((el) => el.scrollWidth > el.clientWidth)
    const width = (sel: string) => page.locator(sel).first().evaluate((el) => el.getBoundingClientRect().width)
    for (const id of [1, 2, 3, 4, 14, 20]) expect(await cut(id), String(id)).toBe(false)
    const [folder, task] = [await width('.dr-w1:not(.ns)'), await width('.dr-w2:not(.ns)')]
    expect(folder).toBeGreaterThanOrEqual(132)
    expect(folder).toBeLessThanOrEqual(240)
    expect(task).toBeGreaterThan(318)
    expect(task).toBeLessThanOrEqual(460)
    // The cursor's own `_` and wash have their room already: nothing is cut, and no column moves.
    for (const id of [2, 14]) {
      await nameOf(page, id).click()
      await expect(row(page, id)).toHaveAttribute('data-cursor', '')
      expect(await cut(id), `cursor ${id}`).toBe(false)
    }
    expect([await width('.dr-w1:not(.ns)'), await width('.dr-w2:not(.ns)')]).toEqual([folder, task])
  })

  test('typing on the prompt line moves no column', async ({ context, page }) => {
    await plant(context, all())
    await openDir(page)
    const at = () => page.locator('[data-node="4"] > .dr-hd').evaluate((el) => el.getBoundingClientRect().right)
    const before = await at()
    await page.evaluate(() => window.__vault!.send({ type: 'line', text: 'wire' }))
    await expect(row(page, 14)).toHaveCount(0)
    expect(await at()).toBe(before)
  })
})

test('tucked, a word is whole or ends in an ellipsis: nothing runs under the edge', async ({ context, page }) => {
  const doc = sample()
  doc.nodes.forEach((n) => delete n.tonight)
  doc.nodes.find((n) => n.id === 14)!.title = 'ADD REGISTERS AND SYNC AGAIN'
  doc.nodes.find((n) => n.id === 4)!.title = 'ADD REGISTERS AND SYNC ONCE MORE'
  await plant(context, doc)
  await page.goto('/')
  await expect(home(page)).toHaveAttribute('data-face', 'board')
  const over = await page.locator('.dr-tree').evaluate((tree) => {
    const edge = tree.getBoundingClientRect().left + tree.clientWidth
    return [...tree.querySelectorAll<HTMLElement>('.dr-name, .dr-quiet')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true }))
      .filter((el) => el.getBoundingClientRect().right > edge + 0.5 || (el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow !== 'ellipsis'))
      .map((el) => el.textContent)
  })
  expect(over).toEqual([])
})

test('a task off the screen is given exactly the height it has drawn, in both faces, so nothing jumps as it scrolls in', async ({ page }) => {
  const doc = sample()
  // A line in a line, twice, beside the ones there are.
  doc.nodes.push({ id: 40, title: 'deeper', status: 'pending', parent: 12 }, { id: 41, title: 'deeper too', status: 'pending', parent: 12 }, { id: 42, title: 'deepest', status: 'pending', parent: 41 })
  await plant(page.context(), doc)
  await page.goto('/')
  const heights = (visibility: 'visible' | 'hidden') =>
    page.evaluate((v) => {
      const tasks = [...document.querySelectorAll<HTMLElement>('.dr-t')]
      for (const el of tasks) el.style.contentVisibility = v
      const out = tasks.map((el) => [el.querySelector('[data-part="name"]')!.textContent, el.getBoundingClientRect().height])
      for (const el of tasks) el.style.contentVisibility = ''
      return out
    }, visibility)
  const same = async (slack = 0) => {
    const drawn = await heights('visible')
    expect(drawn).toHaveLength(8)
    // A line being typed in stands a pixel taller than its row; the rest are the same to the pixel.
    expect((await heights('hidden')).filter(([name, h], i) => name !== drawn[i][0] || Math.abs(Number(h) - Number(drawn[i][1])) > slack)).toEqual([])
  }
  await same()
  await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
  await same()
  // The cursor's task grows a `_`; a new line is typed in one; one is folded.
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 24, zone: 'tree' }))
  await expect(page.getByTestId('ghost-24')).toBeVisible()
  await same()
  await page.evaluate(() => window.__vault!.run('new-subtask', { id: 10 }))
  await expect(field(page)).toBeVisible()
  await same(1)
  await page.keyboard.press('Escape')
  await expect(field(page)).toHaveCount(0)
  await page.evaluate(() => window.__vault!.send({ type: 'fold', id: 10, folded: true }))
  await same()
})
