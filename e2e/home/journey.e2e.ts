import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * The join: the first five minutes on the sample board, mouse then keys,
 * across every piece at once (directory, board, prompt line, task card,
 * spine, undo, save). Nothing here goes through the test hook: every step is
 * a real pointer or key.
 */

const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)

/** The id of the directory line called `title` (under the line `under`, when given). */
async function rowId(page: Page, title: string, under?: number): Promise<number> {
  const el = page.locator(`${under ? `[data-node="${under}"] ` : ''}[data-testid^="row-"][title="${title}"]`)
  await expect(el).toHaveCount(1)
  return Number((await el.getAttribute('data-testid'))!.slice(4))
}

/** The ids of the cards the open board draws. */
const cardIds = (page: Page) => page.locator('.bk-lanes [data-card]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-card'))))

/** Clicks the empty foot of a tucked side (its ground), clear of any live name. */
async function clickGround(page: Page, testId: 'dir' | 'board') {
  const box = (await page.getByTestId(testId).boundingBox())!
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 12)
}

/** The task card's slide is over, and the lanes have stopped scrolling clear of it. */
async function settled(page: Page) {
  await page.getByTestId('drawer').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}))
  await page.locator('.bk-scroll').evaluate(async (el) => {
    for (let at = NaN, still = 0; still < 5; ) {
      await new Promise(requestAnimationFrame)
      still = el.scrollLeft === at ? still + 1 : 0
      at = el.scrollLeft
    }
  })
}

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('the first five minutes: mouse, keys, undo and reload', async ({ page }) => {
  await page.goto('/')
  const home = page.getByTestId('home')

  // 1. Opens on the board; a card and its row light each other.
  await expect(home).toHaveAttribute('data-face', 'board')
  await card(page, 4).hover()
  await expect(row(page, 4)).toHaveAttribute('data-hot', '')
  await row(page, 14).locator('[data-part="name"]').hover()
  await expect(card(page, 14)).toHaveClass(/bk-hot/)
  await expect(row(page, 4)).not.toHaveAttribute('data-hot', '')

  // 2. The tucked directory's ground opens it; a folder, a task with sigils, a subtask, all by keys.
  await clickGround(page, 'dir')
  await expect(home).toHaveAttribute('data-face', 'tree')
  await page.keyboard.press('Shift+N')
  await page.getByTestId('field').fill('acme')
  await page.keyboard.press('Enter')
  const acme = await rowId(page, 'acme')
  await page.keyboard.press('+')
  // Due two days out, whatever day this runs: the weekday's own word, never `tmrw`, `today` or a date a week away.
  const due = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][(new Date().getDay() + 2) % 7]
  await page.getByTestId('field').fill(`LANDING PAGE !${due} > draft the hero`)
  await page.keyboard.press('Enter')
  const landing = await rowId(page, 'LANDING PAGE')
  await expect(row(page, landing)).toContainText(`!${due}`)
  await page.keyboard.press('+')
  await page.getByTestId('field').fill('wireframes')
  await page.keyboard.press('Enter')
  const wire = await rowId(page, 'wireframes', landing)
  await expect(row(page, wire)).toBeVisible()

  // 3. Drag the task onto the tucked board's r&d pile; then open the board: it sits in r&d under acme/.
  await row(page, landing).locator('[data-part="name"]').dragTo(page.getByTestId('pile-rnd'))
  await expect(row(page, landing).locator('.dr-meta').first()).toHaveText('r&d')
  await clickGround(page, 'board')
  await expect(home).toHaveAttribute('data-face', 'board')
  await expect(page.getByTestId(`group-rnd-${acme}`).locator('.bk-proj')).toHaveText('acme')
  await expect(page.getByTestId(`group-rnd-${acme}`).getByTestId(`card-${landing}`)).toBeVisible()

  // 4. `start landing` on the prompt line; its card opens with the next action from the capture line.
  await page.keyboard.press(':')
  await expect(page.getByTestId('prompt-input')).toBeFocused()
  await page.keyboard.type('start landing')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('lane-active').getByTestId(`card-${landing}`)).toBeVisible()
  await expect(home).toHaveAttribute('data-face', 'board')
  await card(page, landing).click()
  await expect(page.getByTestId('drawer')).toBeVisible()
  await expect(page.getByTestId('drawer-next')).toHaveValue('draft the hero')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('drawer')).toHaveCount(0)

  // 5. Hover a folder: the others' cards dim. Click a folder: the board focuses on it. `_` in the spine: back to ~.
  await row(page, 1).locator('[data-part="name"]').hover()
  await expect(card(page, 20)).toHaveAttribute('data-dim', '1')
  await expect(card(page, landing)).toHaveAttribute('data-dim', '1')
  await expect(card(page, 4)).not.toHaveAttribute('data-dim', '1')
  const all = await cardIds(page)
  await row(page, acme).locator('[data-part="name"]').click()
  await expect(page.getByTestId('prompt-path')).toHaveText('~/acme $')
  await page.mouse.move(700, 5)
  expect(await cardIds(page)).toEqual([landing])
  await page.getByRole('button', { name: 'Go to the top of the vault' }).click()
  await expect(page.getByTestId('prompt-path')).toHaveText('~/ $')
  expect((await cardIds(page)).sort()).toEqual(all.sort())

  // 6. Ctrl+Z three times: start, then the drop, then the subtask — one step each, newest first.
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('lane-rnd').getByTestId(`card-${landing}`)).toBeVisible()
  await expect(row(page, wire)).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(page.getByTestId('lane-pending').getByTestId(`card-${landing}`)).toBeVisible()
  await expect(row(page, wire)).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(row(page, wire)).toHaveCount(0)
  await expect(page.getByTestId('lane-pending').getByTestId(`card-${landing}`)).toBeVisible()
  await expect(row(page, acme)).toHaveCount(1)

  // 7. A reload reads back what was left; the old board at /classic/ has it too.
  await page.reload()
  await expect(page.getByTestId('lane-pending').getByTestId(`card-${landing}`)).toBeVisible()
  await expect(row(page, wire)).toHaveCount(0)
  await page.goto('/classic/')
  await expect(page.getByText('LANDING PAGE').first()).toBeVisible()
})

test('clicks on the tucked directory: a folder name focuses, a task name moves the cursor, anything else opens it', async ({ page }) => {
  await page.goto('/')
  const home = page.getByTestId('home')
  await row(page, 1).locator('[data-part="name"]').click()
  await expect(page.getByTestId('prompt-path')).toHaveText('~/harbour $')
  await expect(home).toHaveAttribute('data-face', 'board')
  await row(page, 14).locator('[data-part="name"]').click()
  await expect(row(page, 14)).toHaveAttribute('data-cursor', '')
  await expect(home).toHaveAttribute('data-face', 'board')
  await clickGround(page, 'dir')
  await expect(home).toHaveAttribute('data-face', 'tree')
})

test.describe('the task card over the open board', () => {
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
  ] as const) {
    test(`a card opened in ACTIVE is scrolled clear of the sheet, and closing puts the lanes back (${width}×${height})`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      const scroll = page.locator('.bk-scroll')
      await card(page, 20).click()
      const drawer = page.getByTestId('drawer')
      await expect(drawer).toBeVisible()
      const right = async () => {
        const b = (await card(page, 20).boundingBox())!
        return b.x + b.width
      }
      const left = async () => (await drawer.boundingBox())!.x
      // 420 wide and 10 clear of the edge (DESIGN.md), once its slide is over.
      await settled(page)
      expect(await left()).toBe(width - 430)
      await expect.poll(async () => (await left()) - (await right())).toBeGreaterThan(0)
      await page.keyboard.press('Escape')
      await expect(drawer).toHaveCount(0)
      await expect.poll(() => scroll.evaluate((e) => e.scrollLeft)).toBe(0)
    })
  }

  test('with the card open, a click on a directory row closes it first and the keys follow the click', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    await expect(page.getByTestId('drawer')).toBeVisible()
    await row(page, 14).locator('[data-part="name"]').click()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(row(page, 14)).toHaveAttribute('data-cursor', '')
    // The keys work at once, without an Esc: j moves the cursor off the row that was clicked.
    await page.keyboard.press('j')
    await expect(row(page, 14)).not.toHaveAttribute('data-cursor', '')
    await expect(page.getByTestId('drawer')).toHaveCount(0)
  })

  test('with the card open, a click on another card opens that one', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    await expect(page.getByTestId('drawer')).toContainText('NETWORK MAP')
    await card(page, 14).click()
    await expect(page.getByTestId('drawer')).toContainText('NAV RESTRUCTURE')
  })
})

test.describe('nothing moves under the pointer while a card is pressed', () => {
  test('the task card sliding in never pushes the page sideways', async ({ page }) => {
    await page.goto('/')
    await expect(card(page, 14)).toBeVisible()
    const at = (await card(page, 14).boundingBox())!.x
    // Every frame of the slide: focus goes into a card that is still off the right edge, and the page stays put.
    const seen = page.evaluate(async () => {
      const xs = new Set<number>()
      let left = 0
      for (const end = performance.now() + 10_000; performance.now() < end; ) {
        await new Promise(requestAnimationFrame)
        xs.add(document.querySelector('[data-testid="card-14"]')!.getBoundingClientRect().x)
        if (document.querySelector('[data-testid="drawer"]') && ++left > 30) break
      }
      return [...xs]
    })
    await card(page, 10).click()
    expect(await seen).toEqual([at])
    await expect(page.getByTestId('drawer')).toContainText('redraw the hero')
  })

  for (const motion of ['reduce', 'no-preference'] as const) {
    test(`with the lanes scrolled for one card, a slow click on another opens it (motion: ${motion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: motion })
      await page.setViewportSize({ width: 1280, height: 720 })
      await page.goto('/')
      const scroll = page.locator('.bk-scroll')
      const left = () => scroll.evaluate((e) => e.scrollLeft)
      await card(page, 20).click()
      await expect.poll(left).toBeGreaterThan(100)
      await settled(page)
      const from = await left()
      const box = (await card(page, 15).boundingBox())!
      // Near its right edge: the end that goes out from under the pointer when the lanes move back.
      await page.mouse.move(box.x + box.width - 20, box.y + 40)
      await page.mouse.down()
      await expect(page.getByTestId('drawer')).toHaveCount(0)
      await page.waitForTimeout(300)
      expect(await left()).toBe(from)
      await page.mouse.up()
      await expect(page.getByTestId('drawer')).toContainText('SALES DECK')
      // Closed for good, the lanes go back to where they were before the first card.
      await page.keyboard.press('Escape')
      await expect.poll(left).toBe(0)
      await expect(scroll).not.toHaveAttribute('data-room', '1')
    })
  }

  test('scrolled on down the lanes, a slow click opens the card under it, not the one the page scrolled to', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 420 })
    await page.goto('/')
    const scroll = page.locator('.bk-scroll')
    await card(page, 10).click()
    await settled(page)
    await scroll.evaluate((e) => e.scrollTo({ top: e.scrollHeight, behavior: 'instant' }))
    const from = await scroll.evaluate((e) => e.scrollTop)
    expect(from).toBeGreaterThan(100)
    const box = (await card(page, 31).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 20)
    await page.mouse.down()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await page.waitForTimeout(200)
    expect(await scroll.evaluate((e) => e.scrollTop)).toBe(from)
    await page.mouse.up()
    await expect(page.getByTestId('drawer')).toContainText('PHONE APP')
  })

  test('a card pressed while the lanes are still moving is the card that opens', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const box = (await card(page, 15).boundingBox())!
    // Near the edge that leaves the pointer first; the lanes set off for TENANT PORTAL with the button down.
    await page.mouse.move(box.x + box.width - 20, box.y + 40)
    await page.mouse.down()
    await page.evaluate(() => window.__vault!.send({ type: 'open', id: 20 }))
    await expect.poll(async () => (await card(page, 15).boundingBox())!.x).toBeLessThan(box.x - 100)
    await page.mouse.up()
    await expect(page.getByTestId('drawer')).toContainText('SALES DECK')
  })

  test('with a card open, another can still be dragged to a lane', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    await settled(page)
    const box = (await card(page, 15).boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 40)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + 60, { steps: 4 })
    await expect(page.getByTestId('home')).toHaveAttribute('data-drag', '1')
    // The lanes go back while it is held: aim at pending where it is now.
    await expect.poll(() => page.locator('.bk-scroll').evaluate((e) => e.scrollLeft)).toBe(0)
    const tray = (await page.getByTestId('tray-pending').boundingBox())!
    await page.mouse.move(tray.x + tray.width / 2, tray.y + tray.height - 10, { steps: 6 })
    await page.mouse.up()
    await expect(page.getByTestId('lane-pending').getByTestId('card-15')).toBeVisible()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
  })

  test('a Ctrl+click on another card marks it: the open card closes and the lanes go back', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    const scroll = page.locator('.bk-scroll')
    await card(page, 20).click()
    await settled(page)
    await expect.poll(() => scroll.evaluate((e) => e.scrollLeft)).toBeGreaterThan(100)
    await card(page, 15).click({ modifiers: ['Control'] })
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(card(page, 15)).toHaveAttribute('data-marked', '')
    await expect.poll(() => scroll.evaluate((e) => e.scrollLeft)).toBe(0)
    await expect(scroll).not.toHaveAttribute('data-room', '1')
  })
})

test('a filter marks its matches in the search yellow (#ffe27a)', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('row-10')).toBeVisible()
  await page.locator('body').press('/')
  await expect(page.getByTestId('prompt-input')).toBeFocused()
  await page.keyboard.type('hero')
  const mark = page.getByTestId('row-10').locator('mark')
  await expect(mark).toHaveText('hero')
  expect(await mark.evaluate((m) => getComputedStyle(m).backgroundColor)).toBe('rgb(255, 226, 122)')
})

test.describe('an outside click on an open task card keeps what was typed', () => {
  test('typed NEXT, then a click on a row: NEXT is kept', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    await page.getByTestId('drawer-next').fill('call petra')
    await row(page, 14).locator('[data-part="name"]').click()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(card(page, 4)).toContainText('call petra')
  })

  test('typed NEXT, then a click on another card: kept on the first task, and the second card opens', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    await page.getByTestId('drawer-next').fill('call petra')
    await card(page, 14).click()
    await expect(page.getByTestId('drawer')).toContainText('NAV RESTRUCTURE')
    await expect(page.getByTestId('drawer-next')).toHaveValue('')
    await expect(card(page, 4)).toContainText('call petra')
  })

  test('a rename typed in the head, then a click outside: the new name is kept', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    await page.getByTestId('drawer').getByRole('button', { name: 'NETWORK MAP' }).click()
    await page.getByRole('textbox', { name: 'Rename' }).fill('NETWORK MAPS')
    await row(page, 14).locator('[data-part="name"]').click()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(card(page, 4)).toContainText('Network Maps')
  })

  test('a bad date typed, then a click outside: the card closes, nothing is written, the keys work', async ({ page }) => {
    await page.goto('/')
    await card(page, 4).click()
    const due = await page.getByTestId('drawer-due').inputValue()
    await page.getByTestId('drawer-due').fill('soonish')
    await row(page, 14).locator('[data-part="name"]').click()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
    await expect(card(page, 4).locator('.bk-chip')).toHaveText(due)
    await page.keyboard.press('j')
    await expect(row(page, 14)).not.toHaveAttribute('data-cursor', '')
  })
})

test('closing the task card puts the lanes back where they were, across and down', async ({ page }) => {
  // Short enough that PHONE APP (the foot of pending) is below the lanes' view; opened by Enter on its row, so no click scrolls first.
  await page.setViewportSize({ width: 1280, height: 420 })
  await page.goto('/')
  const scroll = page.locator('.bk-scroll')
  await expect(card(page, 31)).toBeAttached()
  const below = async () => (await card(page, 31).boundingBox())!.y > (await scroll.boundingBox())!.y + (await scroll.boundingBox())!.height
  expect(await below()).toBe(true)
  await row(page, 31).locator('[data-part="name"]').click()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('drawer')).toBeVisible()
  await expect.poll(() => scroll.evaluate((e) => e.scrollTop)).toBeGreaterThan(0)
  await expect.poll(below).toBe(false)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('drawer')).toHaveCount(0)
  await expect.poll(() => scroll.evaluate((e) => [e.scrollLeft, e.scrollTop])).toEqual([0, 0])
})

test('start, prompt and by survive a real edit at /classic/', async ({ context, page }) => {
  // Its own board (the file's beforeEach planted the plain sample first; this tab has not loaded yet).
  await context.addInitScript(() => {
    const raw = localStorage.getItem('vault:doc')
    if (!raw || sessionStorage.getItem('e2e:fields')) return
    sessionStorage.setItem('e2e:fields', '1')
    const env = JSON.parse(raw)
    const four = env.doc.nodes.find((n: { id: number }) => n.id === 4)
    Object.assign(four, { start: '2026-01-01', prompt: 'build the network map' })
    localStorage.setItem('vault:doc', JSON.stringify(env))
  })
  await page.goto('/classic/')
  await page.getByTestId('shell-input').fill('rename ledger/ledger "LEDGER EXPORT"')
  await page.getByTestId('shell-input').press('Enter')
  const nodes = () => page.evaluate(() => JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Array<{ id: number; title: string; start?: string; prompt?: string; by?: string }>)
  await expect.poll(async () => (await nodes()).find((n) => n.id === 24)?.title).toBe('LEDGER EXPORT')
  const after = await nodes()
  expect(after.find((n) => n.id === 4)).toMatchObject({ start: '2026-01-01', prompt: 'build the network map' })
  expect(after.find((n) => n.id === 10)?.by).toBe('claude')

  await page.goto('/')
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-prompt')).toHaveValue('build the network map')
  await expect(card(page, 10)).toHaveAttribute('data-by', 'claude')
})

test('create, undo, create: the second row has a new id, and so has the next one after a reload', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  const rows = () => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Array<{ id: number; title: string }>).map((n) => ({ id: n.id, title: n.title })))
  const idOf = async (title: string) => (await rows()).find((n) => n.title === title)?.id
  const make = (title: string) => page.evaluate((t) => window.__vault!.exec(`touch vault/${t}`), title)
  await make('first')
  await expect.poll(() => idOf('first')).toBe(32)
  await page.keyboard.press('Control+z')
  await expect.poll(() => idOf('first')).toBeUndefined()
  await make('second')
  await expect.poll(() => idOf('second')).toBe(33)
  // Still one step per action.
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await rows()).length).toBe(31)
  await page.reload()
  await expect(page.getByTestId('home')).toBeVisible()
  await make('third')
  await expect.poll(() => idOf('third')).toBe(34)
})
