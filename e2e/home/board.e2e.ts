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
    // The folder's name is on each card's foot, not a label above the group.
    await expect(page.getByTestId('group-pending-1').getByTestId('card-14').locator('.bk-proj')).toHaveText('harbour')
    await expect(page.getByTestId('group-pending-1').getByTestId('card-14')).toBeVisible()
    await expect(page.getByTestId('group-pending-2').getByTestId('card-24')).toBeVisible()
    await expect(page.getByTestId('count-pending')).toHaveText('4')
    await expect(page.getByTestId('count-active')).toHaveText('2/3')
    await expect(lane(page, 'active').getByText('one slot free', { exact: true })).toHaveCount(1)
  })

  test('cd harbour shows only harbour and no group names; cd ~ brings everything back', async ({ page }) => {
    await page.goto('/')
    await expect(card(page, 24)).toBeVisible()
    await hook(page, (v) => v.exec('cd harbour'))
    await expect(page.getByTestId('prompt-path')).toHaveText('~/harbour $')
    await expect(card(page, 24)).toHaveCount(0)
    await expect(card(page, 31)).toHaveCount(0)
    await expect(card(page, 20)).toHaveCount(0)
    await expect(card(page, 14)).toBeVisible()
    await expect(page.locator('[data-testid="board"] [data-testid^="group-"]')).toHaveCount(0)
    await expect(page.getByTestId('board')).not.toContainText('harbour/')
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

  test('drag to active: 3/3, then a fourth reads 4/3 in red and says so; Ctrl+Z takes it back', async ({ page }) => {
    await page.goto('/')
    await drag(page, card(page, 24), page.getByTestId('tray-active'))
    await expect(lane(page, 'active').getByTestId('card-24')).toBeVisible()
    await expect(page.getByTestId('count-active')).toHaveText('3/3')
    await expect(page.getByTestId('count-active')).not.toHaveAttribute('data-over', '1')
    await expect(lane(page, 'active').locator('.bk-free')).toHaveCount(0)

    await drag(page, card(page, 14), page.getByTestId('tray-active'))
    await expect(lane(page, 'active').getByTestId('card-14')).toBeVisible()
    await expect(page.getByTestId('count-active')).toHaveText('4/3')
    await expect(page.getByTestId('count-active')).toHaveAttribute('data-over', '1')
    await expect(page.getByTestId('say')).toHaveText('no. finish something.')

    await page.keyboard.press('Control+z')
    await expect(lane(page, 'pending').getByTestId('card-14')).toBeVisible()
    await expect(page.getByTestId('count-active')).toHaveText('3/3')
  })

  test('dropped between cards, a card lands above the one under the pointer', async ({ page }) => {
    await page.goto('/')
    // PHONE APP (vault) dropped onto SALES DECK (harbour) in r&d: it joins r&d, still grouped under vault.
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

  test("the cursor's card is dark; Claude's untouched card is marked until it is dragged", async ({ page }) => {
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

  test('the + in a lane heading makes a card in that lane; its field opens at the top of the lane', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.exec('cd vault'))
    await expect(page.getByTestId('ghost-rnd')).toHaveAccessibleName('New task in R&D')
    await expect(page.getByTestId('lane-done').locator('.bk-add')).toHaveCount(0)
    await page.getByTestId('ghost-rnd').click()
    expect(await page.getByTestId('tray-rnd').evaluate((el) => el.firstElementChild?.getAttribute('data-testid'))).toBe('lane-field')
    await page.getByTestId('lane-field').fill('BRAND KIT')
    await page.getByTestId('lane-field').press('Enter')
    await expect(lane(page, 'rnd')).toContainText('Brand Kit')
  })

  test('with no folder in scope the + still opens a field; the task lands in unsorted/ in that lane, and undo takes both', async ({ page }) => {
    await page.goto('/')
    const field = page.getByTestId('lane-field')
    const unsorted = page.locator('[data-testid^="row-"]').filter({ hasText: 'unsorted' })
    await page.getByTestId('ghost-rnd').click()
    await expect(field).toHaveAttribute('placeholder', 'name it, or folder/ name it')
    await field.fill('CALL THE BANK')
    await field.press('Enter')
    await expect(field).toHaveCount(0)
    await expect(lane(page, 'rnd')).toContainText('Call The Bank')
    await expect(unsorted).toHaveCount(1)
    // Again: the same folder, and the field still says how to name another.
    await page.getByTestId('ghost-pending').click()
    await expect(field).toHaveAttribute('placeholder', 'name it, or folder/ name it')
    await field.fill('ledger/ PAY THE RATES')
    await field.press('Enter')
    await expect(lane(page, 'pending').getByTestId('group-pending-2')).toContainText('Pay The Rates')
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+z')
    await expect(unsorted).toHaveCount(0)
    await expect(lane(page, 'rnd')).not.toContainText('Call The Bank')
  })

  test('o with nothing under the cursor opens the field: in pending on the board, at the foot of the open directory', async ({ page }) => {
    await page.goto('/')
    await page.locator('body').press('o')
    await expect(page.getByTestId('tray-pending').getByTestId('lane-field')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('lane-field')).toHaveCount(0)
    await hook(page, (v) => v.send({ type: 'face', face: 'tree' }))
    await page.locator('body').press('o')
    const field = page.getByTestId('dir').getByTestId('field')
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('placeholder', 'name it, or folder/ name it')
    await field.fill('CALL THE BANK')
    await field.press('Enter')
    await expect(page.getByTestId('say')).toContainText('touch unsorted/CALL THE BANK')
  })

  test('the connector: one line from the cursor card to its loose subtask, none elsewhere', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.send({ type: 'cursor', id: 4 }))
    await expect(page.locator('[data-testid="wires"] path')).toHaveCount(1)
    await hook(page, (v) => v.send({ type: 'cursor', id: 10 }))
    await expect(page.locator('[data-testid="wires"] path')).toHaveCount(0)
  })
})

test.describe('the board, fix wave', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('a loose card: a bright ring, its path above, the name as typed, pulled out of its task', async ({ page }) => {
    await page.goto('/')
    const loose = card(page, 7)
    await expect(loose).toHaveAttribute('data-card', '7')
    await expect(loose).toContainText('harbour/network map/')
    await expect(loose).toContainText('hi-fi mockups')
    await expect(loose).toContainText('pulled out of its task')
    const look = await loose.evaluate((el) => {
      const s = getComputedStyle(el)
      const name = getComputedStyle(el.querySelector('.bk-name')!)
      return { ring: s.boxShadow.startsWith('rgb(255, 255, 255) 0px 0px 0px 1.5px'), transform: name.textTransform }
    })
    // On the glass board a loose card wears a white ring.
    expect(look).toEqual({ ring: true, transform: 'none' })
  })

  test('the connector stays on the card edges while a card is lifted, and two level cards get an S-curve', async ({ page }) => {
    await page.goto('/')
    const path = page.locator('[data-testid="wires"] path')
    const read = async () => {
      await expect(path).toHaveCount(1)
      return (await path.getAttribute('d'))!.match(/-?[\d.]+/g)!.map(Number)
    }
    // NETWORK MAP (active) and hi-fi mockups (r&d) both sit first in their folder group: level, in neighbouring lanes.
    await hook(page, (v) => v.send({ type: 'cursor', id: 4 }))
    const rest = await read()
    const [ax, ay] = rest
    const [bx, by] = rest.slice(-2)
    expect(Math.abs(ax - bx)).toBeGreaterThan(20)
    // Not a flat dash: the ends sit at different heights, a gentle S.
    expect(Math.abs(ay - by)).toBeGreaterThan(10)

    // Measured while NETWORK MAP is lifted by hover, the line is the same.
    await hook(page, (v) => v.send({ type: 'cursor', id: null }))
    await expect(path).toHaveCount(0)
    await card(page, 4).hover()
    await expect(card(page, 4)).toHaveAttribute('data-hot', '1')
    await page.waitForTimeout(400)
    await hook(page, (v) => v.send({ type: 'cursor', id: 4 }))
    expect(await read()).toEqual(rest)
  })

  test('the lane field keeps what was typed on blur, and closes when empty', async ({ page }) => {
    await page.goto('/')
    await hook(page, (v) => v.exec('cd vault'))
    await page.getByTestId('ghost-rnd').click()
    await page.getByTestId('lane-field').fill('BRAND KIT')
    await page.getByTestId('board').locator('.bk-sh').click()
    await expect(page.getByTestId('lane-field')).toHaveCount(0)
    await expect(lane(page, 'rnd')).toContainText('Brand Kit')

    await page.getByTestId('ghost-pending').click()
    await expect(page.getByTestId('lane-field')).toBeVisible()
    await page.getByTestId('board').locator('.bk-sh').click()
    await expect(page.getByTestId('lane-field')).toHaveCount(0)
    await expect(page.getByTestId('ghost-pending')).toBeVisible()
  })

  test('the done chute runs the height of the tallest lane, at least 396px', async ({ page }) => {
    await page.goto('/')
    const h = async () => (await page.getByTestId('chute').boundingBox())!.height
    const tray = async (l: string) => (await page.getByTestId(`tray-${l}`).boundingBox())!.height
    expect(await h()).toBeGreaterThanOrEqual(396)
    const tallest = Math.max(await tray('pending'), await tray('rnd'), await tray('active'))
    expect(Math.abs((await h()) - Math.max(396, tallest))).toBeLessThan(2)
    // Make pending much taller: the chute follows.
    for (const name of ['A', 'B', 'C', 'D']) await hook(page, new Function('v', `v.exec('cd vault'); v.exec('touch ${name}')`) as never)
    await hook(page, (v) => v.exec('cd ~'))
    await expect.poll(async () => Math.round((await h()) - (await tray('pending')))).toBe(0)
  })

  test('one due word on both sides, lower-case: the card chip and the directory row agree', async ({ page }) => {
    await page.goto('/')
    // TENANT PORTAL 20 is due in 9 days: day and month (and the year only past new year).
    const chip = (await card(page, 20).locator('.bk-chip').textContent())!
    expect(chip).toMatch(/^\d{1,2} [a-z]{3}( \d{4})?$/)
    await expect(page.getByTestId('row-20')).toContainText(`!${chip}`)
    await expect(card(page, 14).locator('.bk-chip')).toHaveText('2d late')
    await expect(page.getByTestId('row-14')).toContainText('2d late')
  })

  test('a same-folder drop lands before the card under the pointer, and the target is outlined during the drag', async ({ page }) => {
    await page.goto('/')
    // harbour in pending: redraw the hero 10, NAV RESTRUCTURE 14. Drag 14 onto the top half of 10.
    const order = () => page.getByTestId('group-pending-1').locator('[data-card]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-card'))))
    expect(await order()).toEqual([10, 14])
    const from = (await card(page, 14).boundingBox())!
    const to = (await card(page, 10).boundingBox())!
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(to.x + to.width / 2, to.y + 12, { steps: 8 })
    await expect(page.getByTestId('tray-pending')).toHaveAttribute('data-over', '1')
    await page.mouse.up()
    await expect.poll(order).toEqual([14, 10])
    await expect(page.getByTestId('tray-pending')).not.toHaveAttribute('data-over', '1')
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

test('Review Focus 2: a 90-character name keeps the card 96px tall and carries the full name in title', async ({ context, page }) => {
  const long = 'X'.repeat(90)
  await plant(context, withNode(31, { title: long }))
  await page.goto('/')
  await expect(card(page, 31)).toHaveAttribute('title', long)
  expect((await card(page, 31).boundingBox())!.height).toBeCloseTo(96, 0)
  // Never wider than its neighbours.
  expect((await card(page, 31).boundingBox())!.width).toBeCloseTo((await card(page, 24).boundingBox())!.width, 0)
})

test.describe('nothing on the open board is clipped by the lanes', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  test('the first tray edge, a focused first-lane card ring and a lifted card shadow stay inside the lanes paint box', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    const lanes = (await page.locator('.bk-lanes').boundingBox())!
    const tray = (await page.getByTestId('tray-pending').boundingBox())!
    expect(tray.x).toBeGreaterThanOrEqual(lanes.x)
    // A focused card's ring: 2px wide, 2px off the card, on every side.
    const first = card(page, 10)
    await first.focus()
    const ring = await first.evaluate((e) => {
      const s = getComputedStyle(e)
      return parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset)
    })
    expect(ring).toBe(4)
    const box = (await first.boundingBox())!
    expect(box.x - ring).toBeGreaterThanOrEqual(lanes.x)
    expect(box.y - ring).toBeGreaterThanOrEqual(lanes.y)
    // The last card of the longest lane, lifted by hover: its shadow (0 18px 24px -16px) reaches 26px below it.
    const last = card(page, 31)
    await last.hover()
    await expect(last).toHaveClass(/bk-hot/)
    const low = (await last.boundingBox())!
    expect(low.y + low.height + 26).toBeLessThanOrEqual(lanes.y + lanes.height)
    // The rightmost lane (the chute) keeps its own right edge too.
    const chute = (await page.getByTestId('chute').boundingBox())!
    expect(chute.x + chute.width).toBeLessThanOrEqual(lanes.x + lanes.width)
  })

  // A folder's group is its own paint box (content-visibility), so a ring or shadow that leaves it is cut off.
  test('a selected card keeps its whole ring: the folder group paints past the card on every side', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/')
    for (const id of [10, 31]) {
      const c = card(page, id)
      await c.focus()
      const m = await c.evaluate((e) => {
        const s = getComputedStyle(e)
        const ring = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset)
        const g = e.closest('.bk-group')!.getBoundingClientRect()
        const b = e.getBoundingClientRect()
        return { ring, left: b.left - g.left, right: g.right - b.right, top: b.top - g.top, bottom: g.bottom - b.bottom }
      })
      expect(m.ring).toBe(4)
      expect(m.left).toBeGreaterThanOrEqual(m.ring)
      expect(m.right).toBeGreaterThanOrEqual(m.ring)
      expect(m.top).toBeGreaterThanOrEqual(m.ring)
      // below, the lifted shadow needs 26px as well
      expect(m.bottom).toBeGreaterThanOrEqual(26)
    }
  })
})

/* The glass board: the card's foot and seam, the done stack, the done card's receipt, the glass budget. */
test.describe('the glass board', () => {
  test('a card: its folder underlined in the foot, its subtasks in words, the seam a segment each', async ({ context, page }) => {
    await plant(context, sample())
    await page.goto('/')
    // NETWORK MAP: four lines left in it (one was pulled loose), two ticked.
    const c = card(page, 4)
    await expect(c.locator('.bk-name')).toHaveText('Network Map')
    await expect(c.locator('.bk-prog')).toHaveText('2 of 4')
    await expect(c.locator('.bk-seam i')).toHaveCount(4)
    await expect(c.locator('.bk-seam i[data-on]')).toHaveCount(2)
    await expect(c.locator('.bk-proj')).toHaveText('harbour')
    expect(await c.locator('.bk-proj').evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe('underline')
    // No subtasks: said so, and no seam. Claude's card carries its arrow in the foot, and no word; nothing on a card is a pill.
    await expect(card(page, 24).locator('.bk-prog')).toHaveText('no subtasks')
    await expect(card(page, 24).locator('.bk-seam')).toHaveCount(0)
    await expect(card(page, 10).getByRole('img', { name: 'Claude wrote this', exact: true })).toHaveText('←')
    await expect(card(page, 10)).not.toContainText('claude')
    await expect(card(page, 24).getByRole('img')).toHaveCount(0)
    await expect(card(page, 14).locator('.bk-chip')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    // Nothing scales when pressed.
    await card(page, 24).hover()
    await page.mouse.down()
    expect(await card(page, 24).evaluate((el) => getComputedStyle(el).scale)).toBe('none')
    await page.mouse.up()
  })

  test('the headings: a figure, the name in bold caps, the count after a dash; one rule under all four and a line between columns', async ({ context, page }) => {
    await plant(context, sample())
    await page.goto('/')
    const heads = page.locator('.bk-lanes .bk-lh')
    await expect(heads.locator('.bk-ix')).toHaveText(['01', '02', '03', '04'])
    await expect(heads.locator('.bk-lname')).toHaveText(['Pending', 'R&D', 'Active', 'Done'])
    const name = await heads.locator('.bk-lname').first().evaluate((el) => ({ caps: getComputedStyle(el).textTransform, weight: getComputedStyle(el).fontWeight }))
    expect(name).toEqual({ caps: 'uppercase', weight: '800' })
    expect(await page.getByTestId('count-active').evaluate((el) => getComputedStyle(el, '::before').content)).toContain('—')
    // No heading is cut off, the narrow Done one included.
    for (const fits of await heads.evaluateAll((els) => els.map((h) => h.querySelector('.bk-count')!.getBoundingClientRect().right <= h.getBoundingClientRect().right + 0.5))) expect(fits).toBe(true)
    // One rule, the width of the four columns, under the headings; a line in each of the three gaps, to the foot of the board.
    const lanes = page.locator('.bk-lanes')
    const rule = await lanes.evaluate((el) => {
      const r = getComputedStyle(el, '::before')
      const first = el.querySelector('.bk-lane')!.getBoundingClientRect()
      const last = el.querySelector('.bk-lane.bk-done')!.getBoundingClientRect()
      return { height: r.height, width: Math.round(parseFloat(r.width)), span: Math.round(last.right - first.left) }
    })
    expect(rule.height).toBe('1px')
    expect(rule.width).toBe(rule.span)
    const lines = await page.locator('.bk-lanes .bk-lane').evaluateAll((els) => els.map((el) => ({ w: getComputedStyle(el, '::before').width, tall: parseFloat(getComputedStyle(el, '::before').height) > 400 })))
    expect(lines.slice(1)).toEqual([{ w: '1px', tall: true }, { w: '1px', tall: true }, { w: '1px', tall: true }])
    expect(lines[0].w).not.toBe('1px')
  })

  test('a selected project is named top left of the board, in the headings\' face at the directory label\'s size, white; it moves nothing', async ({ context, page }) => {
    await plant(context, sample())
    await page.goto('/')
    const top = async () => (await page.locator('.bk-lanes .bk-lh').first().boundingBox())!.y
    const before = await top()
    await expect(page.getByTestId('board-project')).toHaveCount(0)
    await hook(page, (v) => v.exec('cd harbour'))
    const name = page.getByTestId('board-project')
    await expect(name).toHaveText('harbour')
    await expect(name).toBeVisible()
    const drawn = await name.evaluate((el) => {
      const s = getComputedStyle(el)
      const head = getComputedStyle(document.querySelector('.bk-lname')!)
      return { caps: s.textTransform, size: s.fontSize, weight: s.fontWeight, colour: s.color, sameFace: s.fontFamily === head.fontFamily, sameWeight: s.fontWeight === head.fontWeight }
    })
    expect(drawn).toEqual({ caps: 'uppercase', size: '12.5px', weight: '800', colour: 'rgb(255, 255, 255)', sameFace: true, sameWeight: true })
    // Top left of the board, above the headings, and the headings have not moved.
    const box = (await name.boundingBox())!
    const brd = (await page.getByTestId('board').boundingBox())!
    expect(box.x - brd.x).toBeLessThan(40)
    expect(box.y + box.height).toBeLessThanOrEqual((await top()) + 12)
    expect(await top()).toBe(before)
    await hook(page, (v) => v.exec('cd ..'))
    await expect(page.getByTestId('board-project')).toHaveCount(0)
  })

  test('the done stack: a finished card is a tile named for its folder; its task card says what was done and sends it back', async ({ context, page }) => {
    await plant(context, sample())
    await page.goto('/')
    await expect(page.getByTestId('count-done')).toHaveText('0')
    await expect(page.getByTestId('chute')).toContainText('nothing yet this week')
    await drag(page, card(page, 20), page.getByTestId('chute'))
    await drag(page, card(page, 24), page.getByTestId('chute'))
    await expect(page.getByTestId('count-done')).toHaveText('2')
    const today = page.getByTestId('done-day-0')
    await expect(today).toContainText('Today')
    // The newest on top; each tile says its folder, and its name to a screen reader.
    await expect(today.locator('.bk-tile')).toHaveText(['ledger', 'ledger'])
    expect(await today.locator('.bk-tile').evaluateAll((els) => els.map((e) => e.getAttribute('data-tile')))).toEqual(['24', '20'])
    await expect(page.getByTestId('tile-20')).toHaveAttribute('aria-label', /^Tenant Portal, ledger, done today \d+:\d\d$/)
    // Tucked: the second tile sits a little under the first.
    const [a, b] = await today.locator('.bk-tile').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))
    expect(b - a).toBeLessThan(24)

    await page.getByTestId('tile-20').click()
    const done = page.getByTestId('drawer-done')
    await expect(done).toBeVisible()
    await expect(done).toContainText('finished')
    await expect(done).toContainText('1 of 3 ticked')
    await expect(done.locator('dd').nth(1)).toHaveText(/^\d+ [a-z]{3}, 9d early$/)
    // The same card as any other: a section called done, then the rest; the way back is one of the outlined buttons.
    await expect(page.getByTestId('drawer').locator('.dw-label').first()).toHaveText('done')
    await expect(page.getByTestId('drawer').locator('.dw-lane')).toHaveText('Done')
    await expect(page.getByTestId('drawer-undone')).toHaveClass(/dw-btn/)
    await expect(page.getByTestId('tile-20')).toHaveAttribute('data-on', '')
    await page.getByTestId('drawer-undone').click()
    await expect(page.getByTestId('tile-20')).toHaveCount(0)
    await expect(lane(page, 'pending').getByTestId('card-20')).toBeVisible()
    await expect(page.getByTestId('drawer-done')).toHaveCount(0)
    await expect(page.getByTestId('count-done')).toHaveText('1')
    // One Ctrl+Z puts it back in the stack.
    await page.keyboard.press('Escape')
    await page.keyboard.press('Control+z')
    await expect(page.getByTestId('tile-20')).toBeVisible()
  })

  test('a search dims the done tiles that miss, as it dims cards; so does a folder under the pointer', async ({ context, page }) => {
    const now = Date.now()
    const doc = sample()
    for (const id of [24, 14]) {
      doc.nodes.find((n) => n.id === id)!.status = 'done'
      doc.events.push({ at: now, kind: 'moved', node: id, text: 'moved to DONE' })
    }
    await plant(context, doc)
    await page.goto('/')
    const tile = (id: number) => page.getByTestId(`tile-${id}`)
    await expect(tile(24)).not.toHaveAttribute('data-dim', '1')
    await hook(page, (v) => v.send({ type: 'line', text: 'ledger' }))
    await expect(tile(14)).toHaveAttribute('data-dim', '1')
    await expect(tile(14)).toHaveCSS('opacity', '0.25')
    await expect(tile(24)).not.toHaveAttribute('data-dim', '1')
    await hook(page, (v) => v.send({ type: 'line', text: '' }))
    await expect(tile(14)).not.toHaveAttribute('data-dim', '1')
    await hook(page, (v) => v.setHover(1))
    await expect(tile(24)).toHaveAttribute('data-dim', '1')
    await expect(tile(14)).not.toHaveAttribute('data-dim', '1')
  })

  test('a tile drags back out to a lane; a card done before this week is not in the stack', async ({ context, page }) => {
    const doc = sample()
    const lastWeek = Date.now() - 8 * 86_400_000
    Object.assign(doc.nodes.find((n) => n.id === 31)!, { status: 'done', touched: lastWeek })
    Object.assign(doc.nodes.find((n) => n.id === 24)!, { status: 'done', touched: Date.now() })
    await plant(context, doc)
    await page.goto('/')
    await expect(page.getByTestId('tile-24')).toBeVisible()
    await expect(page.getByTestId('tile-31')).toHaveCount(0)
    await drag(page, page.getByTestId('tile-24'), page.getByTestId('tray-rnd'))
    await expect(lane(page, 'rnd').getByTestId('card-24')).toBeVisible()
    await expect(page.getByTestId('tile-24')).toHaveCount(0)
  })

  test('the glass budget: full glass on a small board, plain past 90 cards', async ({ context, page }) => {
    const doc = sample()
    for (let i = 0; i < 90; i++) doc.nodes.push({ id: 100 + i, title: `task ${i}`, status: 'pending', parent: 3 })
    await plant(context, doc)
    await page.goto('/')
    await expect(page.getByTestId('board')).toHaveAttribute('data-glass', 'lite')
    expect(await card(page, 100).locator('.bk-pane').evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('none')
    await hook(page, (v) => v.exec('cd harbour'))
    await expect(page.getByTestId('board')).toHaveAttribute('data-glass', 'full')
    expect(await card(page, 14).locator('.bk-pane').evaluate((el) => getComputedStyle(el).backdropFilter)).toContain('blur(2px)')
  })
})

test('the lanes behind the open directory catch up when the keys rest, and a swap at once shows them as they are', async ({ context, page }) => {
  await plant(context, sample())
  await page.goto('/')
  await expect(page.getByTestId('card-24')).toBeVisible()
  await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
  const lane = (name: string, id: number) => page.locator(`[data-testid="lane-${name}"] [data-testid="card-${id}"]`)
  await page.evaluate(() => window.__vault!.run('set-active', { id: 24 }))
  // The tucked side is on screen: it shows the change with the row.
  await expect(page.getByTestId('slim-24')).toBeVisible()
  await expect(lane('active', 24)).toHaveCount(1)
  // Changed and swapped in one breath: the first frame of the open board has the card where it is now.
  const at = await page.evaluate(async () => {
    window.__vault!.run('set-rnd', { id: 24 })
    window.__vault!.send({ type: 'face', face: 'board' })
    const home = document.querySelector('[data-testid="home"]')!
    while (home.getAttribute('data-face') !== 'board') await new Promise((r) => setTimeout(r))
    return document.querySelector('[data-testid="card-24"]')?.closest('[data-testid^="lane-"]')?.getAttribute('data-testid')
  })
  expect(at).toBe('lane-rnd')
})
