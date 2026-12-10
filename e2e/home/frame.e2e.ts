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
    await expect(page.getByTestId('prompt-path')).toHaveText('~ $')
    await page.evaluate(() => window.__vault!.exec('cd r1i'))
    await expect(page.getByTestId('prompt-path')).toHaveText('~/r1i $')

    await page.evaluate(() => window.__vault!.exec('mkdir later'))
    await expect(page.getByTestId('say')).toContainText('later')
    const titles = () => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Array<{ title: string }>).map((n) => n.title))
    await expect.poll(titles).toContain('later')
    await page.getByTestId('undo').click()
    await expect.poll(titles).not.toContain('later')

    await page.evaluate(() => window.__vault!.send({ type: 'fold', id: 4, folded: true }))
    await page.reload()
    await expect(page.getByTestId('home')).toBeVisible()
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('vault:home')!).folded)).toEqual([4])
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
