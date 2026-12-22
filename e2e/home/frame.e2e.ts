import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * The frame: the home at /, the old board at /classic/, the spine, and the
 * click-to-swap between the directory and the board.
 */

const width = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!.width
const face = (page: Page) => page.getByTestId('home')

test.describe('the frame', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('opens on the board: the directory tucked at 300px, the spine 52px', async ({ page }) => {
    await page.goto('/')
    await expect(face(page)).toHaveAttribute('data-face', 'board')
    await expect(face(page)).toHaveAttribute('data-drag', '0')
    await expect.poll(() => width(page, 'dir')).toBeCloseTo(300, 0)
    expect(await width(page, 'spine')).toBeCloseTo(52, 0)
  })

  test('a click on the tucked side swaps, and so does v', async ({ page }) => {
    await page.goto('/')
    const dir = (await page.getByTestId('dir').boundingBox())!
    await page.mouse.click(dir.x + dir.width / 2, dir.y + dir.height - 40)
    await expect(face(page)).toHaveAttribute('data-face', 'tree')
    await expect.poll(() => width(page, 'board')).toBeCloseTo(292, 0)

    const board = (await page.getByTestId('board').boundingBox())!
    await page.mouse.click(board.x + board.width / 2, board.y + board.height - 40)
    await expect(face(page)).toHaveAttribute('data-face', 'board')
    await expect.poll(() => width(page, 'dir')).toBeCloseTo(300, 0)

    await page.keyboard.press('v')
    await expect(face(page)).toHaveAttribute('data-face', 'tree')
    await page.keyboard.press('v')
    await expect(face(page)).toHaveAttribute('data-face', 'board')
  })

  test('the tucked grounds are named in sentence case (VOICE 4.1)', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Open the directory', exact: true }).click()
    await expect(face(page)).toHaveAttribute('data-face', 'tree')
    // At its corner: a tucked card may sit over the ground's middle, and it is live.
    await page.getByRole('button', { name: 'Open the board', exact: true }).click({ position: { x: 8, y: 8 } })
    await expect(face(page)).toHaveAttribute('data-face', 'board')
  })

  test('with reduced motion the width is final on the next frame', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await expect(face(page)).toBeVisible()
    await page.keyboard.press('v')
    const w = await page.evaluate(
      () =>
        new Promise<number>((done) =>
          requestAnimationFrame(() => done(document.querySelector('[data-testid="board"]')!.getBoundingClientRect().width)),
        ),
    )
    expect(w).toBeCloseTo(292, 0)
  })

  test('/classic/ still shows the old board with the same task titles', async ({ page }) => {
    await page.goto('/classic/')
    await expect(page.getByTestId('board')).toBeVisible()
    for (const [id, title] of [
      [4, 'NETWORK MAP'],
      [14, 'NAV RESTRUCTURE'],
      [20, 'TENANT PORTAL'],
      [31, 'PHONE APP'],
    ] as const) {
      await expect(page.getByTestId(`card-${id}`)).toContainText(title)
    }
  })

  test('the session: exec moves the folder, a change saves and says so with an undo, folds survive a reload', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('prompt-path')).toHaveText('~/ $')
    await page.evaluate(() => window.__vault!.exec('cd harbour'))
    await expect(page.getByTestId('prompt-path')).toHaveText('~/harbour $')

    await page.evaluate(() => window.__vault!.exec('mkdir later'))
    await expect(page.getByTestId('say')).toContainText('later')
    const titles = () => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Array<{ title: string }>).map((n) => n.title))
    await expect.poll(titles).toContain('later')
    await page.getByTestId('undo').click()
    await expect.poll(titles).not.toContain('later')

    await page.evaluate(() => window.__vault!.send({ type: 'fold', id: 4, folded: true }))
    const folded = () => page.evaluate(() => JSON.parse(localStorage.getItem('vault:home') ?? '{}').folded)
    // The fold is saved before the reload, and the reload keeps it.
    await expect.poll(folded).toEqual([4])
    await page.reload()
    await expect(page.getByTestId('home')).toBeVisible()
    expect(await folded()).toEqual([4])
  })

  test('the one confirm: x on a folder with things in it asks, n keeps it, y takes it', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('home')).toBeVisible()
    await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 3 }))
    await page.keyboard.press('x')
    await expect(page.getByTestId('say')).toHaveText('this takes 7 things with it. sure?')
    await page.keyboard.press('n')
    await expect(page.getByTestId('say')).not.toContainText('sure?')
    await page.keyboard.press('x')
    // A modified y or n is no answer: Ctrl+Y is redo, and the question waits.
    await page.keyboard.press('Control+y')
    await page.keyboard.press('Control+n')
    await expect(page.getByTestId('say')).toHaveText('this takes 7 things with it. sure?')
    await page.keyboard.press('y')
    await expect(page.getByTestId('say')).toContainText('rm -r vault')
    await expect(page.getByTestId('undo')).toBeVisible()
  })

  test('the spine has no text, only labelled icons, and links to the old board', async ({ page }) => {
    await page.goto('/')
    const spine = page.getByTestId('spine')
    await expect(spine).toHaveText('')
    await expect(spine.getByRole('link')).toHaveAttribute('href', '/classic/')
    for (const b of await spine.locator('button, a').all()) {
      expect(await b.getAttribute('aria-label')).toBeTruthy()
    }
  })
})

test.describe('the spine reads on the dark', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  const look = (page: Page, name: string) =>
    page
      .getByTestId('spine')
      .getByLabel(name, { exact: true })
      .evaluate((el) => {
        const s = getComputedStyle(el)
        const r = el.getBoundingClientRect()
        return { color: s.color, radius: s.borderRadius, w: Math.round(r.width), h: Math.round(r.height) }
      })

  test('icons are #aeb3bc at rest in 36px boxes, white on hover and when their place is active', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('home')).toBeVisible()
    for (const name of ['Find', 'Go to the inbox', 'Go to tonight', 'Show or hide what was dusted', 'Keys and man pages']) {
      expect(await look(page, name)).toEqual({ color: 'rgb(174, 179, 188)', radius: '10px', w: 36, h: 36 })
    }
    await page.getByTestId('spine').getByLabel('Find', { exact: true }).hover()
    await expect.poll(async () => (await look(page, 'Find')).color).toBe('rgb(255, 255, 255)')
    // The top mark is its own tile, in blue.
    const top = await look(page, 'Go to the top of the vault')
    expect(top.color).toBe('rgb(91, 155, 255)')
    expect(top.w).toBe(30)

    await page.getByTestId('spine').getByLabel('Go to tonight', { exact: true }).click()
    await page.mouse.move(700, 700)
    await expect.poll(async () => (await look(page, 'Go to tonight')).color).toBe('rgb(255, 255, 255)')
    await page.mouse.move(700, 700)
    await page.getByTestId('spine').getByLabel('Show or hide what was dusted', { exact: true }).click()
    await page.mouse.move(700, 700)
    await expect.poll(async () => (await look(page, 'Show or hide what was dusted')).color).toBe('rgb(255, 255, 255)')
    await expect.poll(async () => (await look(page, 'Find')).color).toBe('rgb(174, 179, 188)')
  })
})

test('Review Focus 1: an empty board draws, offers a new folder, and logs no error', async ({ context, page }) => {
  await plant(context, { nodes: [], notes: [], events: [] })
  const errors: string[] = []
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await expect(page.getByTestId('new-folder')).toBeVisible()
  expect(errors).toEqual([])
})

test('an edit made 10 ms before the page is reloaded, or its tab closed, is saved', async ({ context }) => {
  // Planted by hand, once: `plant` would clear the second tab's first load.
  const page = await context.newPage()
  await page.goto('/')
  await page.evaluate((body) => (localStorage.setItem('vault:doc', body), localStorage.setItem('vault:test', '1')), JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc: sample() }))
  await page.reload()
  const folder = (p: Page, name: string) => p.locator('[data-kind="folder"]', { hasText: `${name}/` })
  /** Makes a folder, waits 10 ms, and says whether it was on disk by then: it was not, so the way out is what saves it. */
  const make = (name: string, then: 'reload' | 'stay') =>
    page.evaluate(
      async ([name, then]) => {
        window.__vault!.exec(`mkdir ${name}`)
        await new Promise((r) => setTimeout(r, 10))
        const early = localStorage.getItem('vault:doc')!.includes(name)
        if (then === 'reload') location.reload()
        return early
      },
      [name, then],
    )
  await expect(folder(page, 'harbour')).toBeVisible()
  expect(await make('reloaded', 'reload')).toBe(false)
  await expect(folder(page, 'reloaded')).toBeVisible()
  await make('closed', 'stay')
  await page.close()
  const next = await context.newPage()
  await next.goto('/')
  await expect(folder(next, 'closed')).toBeVisible()
})

test("hiding one tab leaves the other tab's undo alone", async ({ context, page: a }) => {
  // Planted from the first tab only: the second opens on what is saved.
  await a.goto('/')
  await a.evaluate((body) => {
    localStorage.setItem('vault:doc', body)
    localStorage.setItem('vault:test', '1')
  }, JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc: sample() }))
  await a.reload()
  await expect(a.getByTestId('card-24')).toHaveAttribute('title', 'LEDGER IMPORT')
  const b = await context.newPage()
  await b.goto('/')
  await expect(b.getByTestId('card-24')).toHaveAttribute('title', 'LEDGER IMPORT')

  await b.evaluate(() => window.__vault!.exec('rename ledger/ledger "KILN IMPORT"'))
  await expect(b.getByTestId('card-24')).toHaveAttribute('title', 'KILN IMPORT')
  await expect(a.getByTestId('card-24')).toHaveAttribute('title', 'KILN IMPORT')
  const saved = () => a.evaluate(() => localStorage.getItem('vault:doc'))
  const before = await saved()
  await a.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => a.evaluate(() => Number(localStorage.getItem('vault:seen')))).toBeGreaterThan(0)
  expect(await saved()).toBe(before)
  // The same board written again by the other tab is no change here either.
  await a.evaluate(() => localStorage.setItem('vault:doc', localStorage.getItem('vault:doc')! + ' '))
  await b.waitForTimeout(200)

  await b.bringToFront()
  await b.keyboard.press('Control+z')
  await expect(b.getByTestId('card-24')).toHaveAttribute('title', 'LEDGER IMPORT')
  await expect(a.getByTestId('card-24')).toHaveAttribute('title', 'LEDGER IMPORT')
})

/* Below 900px there is one pane, the directory, and the task card is the screen's width: a stopgap until the phone has its own build. */
test.describe('on a phone, 390 by 844', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  const NAME = 'REAL DEVICE TEST PASS AGAINX' // 28 letters
  const name = (page: Page, id: number) => page.getByTestId(`row-${id}`).locator('[data-part="name"]')
  const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!

  test.beforeEach(async ({ context }) => {
    const doc = sample()
    doc.nodes.forEach((n) => (n.by = 'claude'))
    doc.nodes.find((n) => n.id === 14)!.title = NAME
    await plant(context, doc)
  })

  test('the directory takes the width beside the spine, no board is drawn, and v does nothing', async ({ page }) => {
    await page.goto('/')
    await expect(face(page)).toHaveAttribute('data-face', 'tree')
    await expect(page.getByTestId('board')).toHaveCount(0)
    expect(await width(page, 'dir')).toBeCloseTo(390 - 52, 0)
    await name(page, 14).click()
    await page.keyboard.press('v')
    await expect(face(page)).toHaveAttribute('data-face', 'tree')
    await expect(page.getByTestId('row-14')).toHaveAttribute('data-cursor', '')
    expect(await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth)).toBe(true)
  })

  test('a name of 28 letters is read whole; its words wrap under it; subtasks sit under their task', async ({ page }) => {
    await page.goto('/')
    const dir = await box(page, 'dir')
    const long = name(page, 14)
    await expect(long).toHaveText(new RegExp(`^${NAME}`))
    expect(await long.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    // Nothing in the tree runs under the pane's edge.
    const over = await page.locator('.dr-tree').evaluate((tree) => {
      const edge = tree.getBoundingClientRect().left + tree.clientWidth
      return [...tree.querySelectorAll<HTMLElement>('.dr-row > *, .dr-quiet')].filter((el) => el.getBoundingClientRect().right > edge + 0.5).map((el) => el.textContent)
    })
    expect(over).toEqual([])
    const task = (await name(page, 4).boundingBox())!
    const sub = (await page.getByTestId('row-5').boundingBox())!
    expect(sub.y).toBeGreaterThanOrEqual(task.y + task.height - 1)
    expect(sub.x - task.x).toBeLessThan(40)
    expect(sub.x).toBeGreaterThan(dir.x)
  })

  test('a tap on a name, then Enter, opens its card; so does the menu. The card and the sheet keep 8px clear', async ({ page }) => {
    await page.goto('/')
    await name(page, 14).click()
    await page.keyboard.press('Enter')
    const card = page.getByTestId('drawer')
    await expect(card).toBeVisible()
    await expect.poll(async () => (await box(page, 'drawer')).x).toBeCloseTo(8, 0)
    expect((await box(page, 'drawer')).width).toBeCloseTo(390 - 16, 0)
    const out = await card.evaluate((el) =>
      [el, ...el.querySelectorAll<HTMLElement>('*')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < 0 || r.right > innerWidth) }).map((x) => x.className),
    )
    expect(out).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth)).toBe(true)
    await page.getByTestId('drawer-close').click()
    await expect(card).toHaveCount(0)

    await name(page, 14).click({ button: 'right' })
    await page.getByTestId('menu').locator('[data-action="drawer-open"]').click()
    await expect(card).toBeVisible()
    await page.keyboard.press('Escape')

    await page.getByTestId('spine').getByLabel('Settings', { exact: true }).click()
    await expect.poll(async () => (await box(page, 'sheet')).x).toBeCloseTo(8, 0)
    expect((await box(page, 'sheet')).width).toBeCloseTo(390 - 16, 0)
  })

  test('widened again, the board comes back as it was', async ({ page }) => {
    await page.goto('/')
    await expect(face(page)).toHaveAttribute('data-face', 'tree')
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(face(page)).toHaveAttribute('data-face', 'board')
    await expect(page.getByTestId('board')).toBeVisible()
    await page.setViewportSize({ width: 899, height: 900 })
    await expect(page.getByTestId('board')).toHaveCount(0)
    await page.setViewportSize({ width: 900, height: 900 })
    await expect(page.getByTestId('board')).toBeVisible()
  })
})
