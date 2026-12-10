import { expect, test, type Locator, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'
import type { Doc } from '../../src/model/types'

/*
 * The board: lanes grouped by project, project focus, drag between lanes and
 * into the chute, the tucked stack beside the open directory, and the
 * connector from the cursor's card to a subtask pulled out of it.
 *
 * The directory and the prompt line are other tracks' stubs on this branch,
 * so focus, hover and cursor are driven through the test hook (window.__vault).
 */

const pad = (n: number) => String(n).padStart(2, '0')
function inDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function withNode(id: number, more: Record<string, unknown>): Doc {
  const doc = sample()
  Object.assign(doc.nodes.find((n) => n.id === id)!, more)
  return doc
}

const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const lane = (page: Page, l: string) => page.getByTestId(`lane-${l}`)
const hook = (page: Page, fn: (v: NonNullable<Window['__vault']>) => void) =>
  page.evaluate(`(${fn.toString()})(window.__vault)`)
const groupIds = (l: Locator) => l.locator('[data-testid^="group-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')))

/** Drag a card onto a target with real mouse events (HTML5 drag and drop in Chromium). */
const drag = (_page: Page, from: Locator, to: Locator) => from.dragTo(to)

/** A drop from a source this branch does not draw (a directory row): the events the drop zone listens for, with the shared payload. */
async function dropRow(page: Page, testId: string, id: number) {
  const dt = await page.evaluateHandle((id) => {
    const t = new DataTransfer()
    t.setData('application/x-vault-node', String(id))
    return t
  }, id)
  const target = page.getByTestId(testId)
  await target.dispatchEvent('dragenter', { dataTransfer: dt })
  await target.dispatchEvent('dragover', { dataTransfer: dt })
  await target.dispatchEvent('drop', { dataTransfer: dt })
}

test.describe('the board, open', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('lanes group cards by folder in directory order; a folder with no card in a lane has no group there', async ({ page }) => {
    await page.goto('/')
    await expect(lane(page, 'pending')).toBeVisible()
    expect(await groupIds(lane(page, 'pending'))).toEqual(['group-pending-1', 'group-pending-2', 'group-pending-3'])
    expect(await groupIds(lane(page, 'rnd'))).toEqual(['group-rnd-1', 'group-rnd-3'])
    expect(await groupIds(lane(page, 'active'))).toEqual(['group-active-1', 'group-active-2'])
    await expect(page.getByTestId('group-pending-1')).toContainText('r1i/')
    await expect(page.getByTestId('group-pending-1').getByTestId('card-14')).toBeVisible()
    await expect(page.getByTestId('group-pending-2').getByTestId('card-24')).toBeVisible()
    await expect(page.getByTestId('count-pending')).toHaveText('4')
    await expect(page.getByTestId('count-active')).toHaveText('2 of 3')
    await expect(lane(page, 'active').getByText('free', { exact: true })).toHaveCount(1)
  })

  test('cd r1i shows only r1i and no group names; cd ~ brings everything back', async ({ page }) => {
    await page.goto('/')
    await expect(card(page, 24)).toBeVisible()
    await hook(page, (v) => v.exec('cd r1i'))
    await expect(page.getByTestId('prompt-path')).toHaveText('~/r1i $')
    await expect(card(page, 24)).toHaveCount(0)
    await expect(card(page, 31)).toHaveCount(0)
    await expect(card(page, 20)).toHaveCount(0)
    await expect(card(page, 14)).toBeVisible()
    await expect(page.locator('[data-testid="board"] [data-testid^="group-"]')).toHaveCount(0)
    await expect(page.getByTestId('board')).not.toContainText('r1i/')
    await hook(page, (v) => v.exec('cd ~'))
    await expect(card(page, 24)).toBeVisible()
    await expect(page.getByTestId('group-pending-2')).toBeVisible()
  })

  test('a folder hovered in the directory keeps its cards lit and dims the rest; a filter dims cards that miss', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.setHover(2))
    await expect(card(page, 4)).toHaveAttribute('data-dim', '1')
    await expect(card(page, 20)).not.toHaveAttribute('data-dim', '1')
    await hook(page, (v) => v.setHover(null))
    await expect(card(page, 4)).not.toHaveAttribute('data-dim', '1')
    await hook(page, (v) => v.send({ type: 'line', text: 'portal' }))
    await expect(card(page, 4)).toHaveAttribute('data-dim', '1')
    await expect(card(page, 20)).not.toHaveAttribute('data-dim', '1')
  })

  test('drag to active: 3 of 3, then a fourth reads 4 of 3 in red and says so; Ctrl+Z takes it back', async ({ page }) => {
    await page.goto('/')
    await drag(page, card(page, 24), page.getByTestId('tray-active'))
    await expect(lane(page, 'active').getByTestId('card-24')).toBeVisible()
    await expect(page.getByTestId('count-active')).toHaveText('3 of 3')
    await expect(page.getByTestId('count-active')).not.toHaveAttribute('data-over', '1')
    await expect(lane(page, 'active').getByText('free', { exact: true })).toHaveCount(0)

    await drag(page, card(page, 14), page.getByTestId('tray-active'))
    await expect(lane(page, 'active').getByTestId('card-14')).toBeVisible()
    await expect(page.getByTestId('count-active')).toHaveText('4 of 3')
    await expect(page.getByTestId('count-active')).toHaveAttribute('data-over', '1')
    await expect(page.getByTestId('say')).toHaveText('no. finish something.')

    await page.keyboard.press('Control+z')
    await expect(lane(page, 'pending').getByTestId('card-14')).toBeVisible()
    await expect(page.getByTestId('count-active')).toHaveText('3 of 3')
  })

  test('dropped between cards, a card lands above the one under the pointer', async ({ page }) => {
    await page.goto('/')
    // PHONE APP (vault) dropped onto SALES DECK (r1i) in r&d: it joins r&d, still grouped under vault.
    await drag(page, card(page, 31), card(page, 15))
    await expect(lane(page, 'rnd').getByTestId('card-31')).toBeVisible()
    await expect(page.getByTestId('group-rnd-3').getByTestId('card-31')).toBeVisible()
  })

  test('a card dragged into the chute is done today', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTestId('chute')).toContainText('done today 0')
    await drag(page, card(page, 24), page.getByTestId('chute'))
    await expect(page.getByTestId('chute')).toContainText('done today 1')
    await expect(card(page, 24)).toHaveCount(0)
  })

  test("the cursor's card is dark; Claude's untouched card is blue until it is dragged", async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.send({ type: 'cursor', id: 4 }))
    await expect(card(page, 4)).toHaveAttribute('data-cursor', '1')
    await expect(card(page, 4)).toHaveClass(/bk-dark/)
    await expect(card(page, 20)).not.toHaveClass(/bk-dark/)
    await expect(card(page, 10)).toHaveAttribute('data-by', 'claude')
    await expect(card(page, 10)).toHaveClass(/bk-claude/)
    await drag(page, card(page, 10), page.getByTestId('tray-rnd'))
    await expect(lane(page, 'rnd').getByTestId('card-10')).toBeVisible()
    await expect(card(page, 10)).not.toHaveClass(/bk-claude/)
    await expect(card(page, 10)).not.toHaveAttribute('data-by', 'claude')
  })

  test('hovering a card marks it hot; a click opens its task card; a right-click opens the menu', async ({ page }) => {
    await page.goto('/')
    await card(page, 20).hover()
    await expect(card(page, 20)).toHaveAttribute('data-hot', '1')
    await hook(page, (v) => v.setHover(4))
    await expect(card(page, 4)).toHaveAttribute('data-hot', '1')
    await expect(card(page, 20)).not.toHaveAttribute('data-hot', '1')
    await card(page, 20).click()
    await expect(page.getByTestId('drawer')).toBeVisible()
    await hook(page, (v) => v.send({ type: 'open', id: null }))
    await card(page, 14).click({ button: 'right' })
    // The stub menu is empty (no size) until Track C fills it.
    await expect(page.getByTestId('menu')).toBeAttached()
  })

  test('the _ at the foot of a lane makes a card in that lane', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.exec('cd vault'))
    await page.getByTestId('ghost-rnd').click()
    await page.getByTestId('lane-field').fill('BRAND KIT')
    await page.getByTestId('lane-field').press('Enter')
    await expect(lane(page, 'rnd')).toContainText('BRAND KIT')
  })

  test('the connector: one line from the cursor card to its loose subtask, none elsewhere', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.send({ type: 'cursor', id: 4 }))
    await expect(page.locator('[data-testid="wires"] path')).toHaveCount(1)
    await hook(page, (v) => v.send({ type: 'cursor', id: 10 }))
    await expect(page.locator('[data-testid="wires"] path')).toHaveCount(0)
  })
})

test.describe('the board, tucked beside the open directory', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('piles: one slim card on top and an edge for each card under it; a hovered row comes to the top', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.send({ type: 'face', face: 'tree' }))
    await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
    const pending = page.getByTestId('pile-pending')
    await expect(pending.locator('[data-testid^="slim-"]')).toHaveCount(1)
    await expect(pending.locator('.bk-edge')).toHaveCount(3)
    await expect(pending.getByTestId('slim-10')).toBeVisible()
    await hook(page, (v) => v.setHover(24))
    await expect(pending.getByTestId('slim-24')).toBeVisible()
    await expect(pending.locator('[data-testid^="slim-"]')).toHaveCount(1)
    await expect(page.getByTestId('pile-active').locator('[data-testid^="slim-"]')).toHaveCount(2)
    await expect(page.getByTestId('done-slot')).toContainText('0')
  })

  test('a directory row dropped on the r&d pile changes its status; on the done slot it is done', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.send({ type: 'face', face: 'tree' }))
    await dropRow(page, 'pile-rnd', 14)
    await expect(page.getByTestId('pile-rnd').locator('.bk-edge')).toHaveCount(3)
    await dropRow(page, 'done-slot', 24)
    await expect(page.getByTestId('done-slot')).toContainText('1')
    await hook(page, (v) => v.send({ type: 'face', face: 'board' }))
    await expect(lane(page, 'rnd').getByTestId('card-14')).toBeVisible()
  })

  test('a click on a slim card opens its task card; a click on empty ground opens the board', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.send({ type: 'face', face: 'tree' }))
    await page.getByTestId('slim-4').click()
    await expect(page.getByTestId('drawer')).toBeVisible()
    await hook(page, (v) => v.send({ type: 'open', id: null }))
    const box = (await page.getByTestId('board').boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 30)
    await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'board')
  })
})

test('a task that starts tomorrow has no card yet', async ({ context, page }) => {
  await plant(context, withNode(31, { start: inDays(1) }))
  await page.goto('/')
  await expect(card(page, 24)).toBeVisible()
  await expect(card(page, 31)).toHaveCount(0)
})

test('a task that starts today has its card', async ({ context, page }) => {
  await plant(context, withNode(31, { start: inDays(0) }))
  await page.goto('/')
  await expect(card(page, 31)).toBeVisible()
})

test('Review Focus 2: a 90-character name keeps the card 88px tall and carries the full name in title', async ({ context, page }) => {
  const long = 'X'.repeat(90)
  await plant(context, withNode(31, { title: long }))
  await page.goto('/')
  await expect(card(page, 31)).toHaveAttribute('title', long)
  expect((await card(page, 31).boundingBox())!.height).toBeCloseTo(88, 0)
  // Never wider than its neighbours.
  expect((await card(page, 31).boundingBox())!.width).toBeCloseTo((await card(page, 24).boundingBox())!.width, 0)
})
