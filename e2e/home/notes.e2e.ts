import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * Notes written before there was an inbox/: a line each, below drafts. Enter
 * (or a click) reads one in full, `m` (or a drag) files it as a task or a
 * subtask, `x` removes it, each one undo step; five show until the rest are
 * asked for. Sample ids: NETWORK MAP 4, NAV RESTRUCTURE 14, ledger 2, LEDGER IMPORT 24.
 */

const LONG = 'call the printer about proofs\nthe matt stock, not the gloss\n\n:rm -r harbour'
const board = (more = 0) => ({
  ...sample(),
  notes: [
    { id: 'n1', date: '09.09.26', text: LONG },
    { id: 'n2', date: '09.10.26', text: 'ask petra about the legend', node: 14 },
    ...Array.from({ length: more }, (_, i) => ({ id: `m${i}`, date: '', text: `old thought ${i + 1}` })),
  ],
})

const say = (page: Page) => page.getByTestId('say')
const sheet = (page: Page) => page.getByTestId('sheet')
const picker = (page: Page) => page.getByTestId('picker')
const lines = (page: Page) => page.locator('[data-inbox="note"]')
const name = (page: Page, id: string) => page.getByTestId(`note-${id}`).locator('[data-part="name"]')
type Saved = { nodes: Array<{ id: number; title: string; body?: string; parent: number | null; by?: string }>; notes: Array<{ id: string }> }
const saved = async (page: Page) => (await settled(page), page.evaluate(() => JSON.parse(localStorage.getItem('vault:doc')!).doc as Saved))
const noteIds = async (page: Page) => (await saved(page)).notes.map((n) => n.id)
const exec = (page: Page, line: string) => page.evaluate((l) => window.__vault!.exec(l), line)

async function open(page: Page) {
  await page.goto('/')
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)
}

test('by key: i, Enter reads it all, m files it onto a folder, undo brings it back, x removes it', async ({ page, context }) => {
  await plant(context, board())
  await open(page)
  await page.keyboard.press('i')
  await expect(lines(page)).toHaveCount(2)
  await expect(name(page, 'n1')).toHaveText('note · call the printer about proofs_')
  await expect(page.getByTestId('note-n2')).toContainText('· NAV RESTRUCTURE')
  await expect(page.getByRole('button', { name: 'Go to the inbox, 2 waiting', exact: true })).toBeVisible()

  await page.keyboard.press('Enter')
  await expect(sheet(page)).toContainText('note · 09.09.26')
  await expect(page.getByTestId('note-words')).toHaveText(LONG)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)

  await page.keyboard.press('m')
  await expect(picker(page)).toContainText('mv inbox/call the printer about proofs →')
  await picker(page).locator('input').fill('ledg')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText('filed 1 row → ledger/ · undo')
  await expect.poll(() => noteIds(page)).toEqual(['n2'])
  const made = (await saved(page)).nodes.find((n) => n.title === 'call the printer about proofs')!
  expect(made).toMatchObject({ parent: 2, body: LONG.split('\n').slice(1).join('\n') })
  expect(made.by).toBeUndefined()

  await page.keyboard.press('Control+z')
  await expect(lines(page)).toHaveCount(2)
  await expect.poll(() => noteIds(page)).toEqual(['n1', 'n2'])

  await page.keyboard.press('i')
  await page.keyboard.press('x')
  await expect(say(page)).toHaveText('rm note · gone. undo')
  await expect(name(page, 'n2')).toHaveClass(/dr-cur/)
  await expect.poll(() => noteIds(page)).toEqual(['n2'])
  await page.keyboard.press('Control+z')
  await expect.poll(() => noteIds(page)).toEqual(['n1', 'n2'])
})

test('by mouse: a click reads it from the tucked directory; file in the sheet puts it on its own task, where its words show; a drag files another', async ({ page, context }) => {
  await page.setViewportSize({ width: 1440, height: 1600 })
  await plant(context, board(1))
  await open(page)
  await name(page, 'n2').click()
  await expect(page.getByTestId('note-words')).toHaveText('ask petra about the legend')
  await sheet(page).getByRole('button', { name: 'file' }).click()
  // The task it was about is the first offered.
  await expect(picker(page).getByRole('option').first()).toHaveText('harbour/NAV RESTRUCTURE/')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText('filed 1 row → NAV RESTRUCTURE/ · undo')
  await expect.poll(async () => (await saved(page)).nodes.find((n) => n.title === 'ask petra about the legend')?.parent).toBe(14)

  await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
  await expect.poll(async () => (await page.getByTestId('dir').boundingBox())!.width).toBeCloseTo(1440 - 52 - 292, 0)
  await page.getByTestId('note-n1').dragTo(page.getByTestId('row-24'))
  await expect(say(page)).toHaveText('filed 1 row → LEDGER IMPORT/ · undo')
  await exec(page, 'open ledger/ledger')
  await expect(page.getByTestId('drawer')).toContainText('the matt stock, not the gloss')
  await page.keyboard.press('Escape')

  await page.getByTestId('note-m0').hover()
  await page.getByRole('button', { name: 'Remove the note old thought 1' }).click()
  await expect(lines(page)).toHaveCount(0)
  await expect(page.getByTestId('dir')).toContainText('nothing waiting')
})

test('many notes: five show, + 12 more opens the rest, by mouse, key and command; every one is named on the prompt line', async ({ page, context }) => {
  await plant(context, board(15))
  await open(page)
  await expect(lines(page)).toHaveCount(5)
  await page.getByRole('button', { name: '+ 12 more' }).click()
  await expect(lines(page)).toHaveCount(17)
  await expect(name(page, 'm3')).toHaveClass(/dr-cur/)
  await expect(page.getByTestId('notes-more')).toHaveCount(0)

  for (const how of ['key', 'command']) {
    await page.reload()
    await expect(lines(page)).toHaveCount(5)
    if (how === 'key') {
      await page.keyboard.press('i')
      await page.keyboard.press('+')
    } else await exec(page, 'open inbox/')
    await expect(lines(page)).toHaveCount(17)
  }
  await exec(page, 'mv "inbox/old thought 15" ledger/')
  await expect(say(page)).toHaveText('filed 1 row → ledger/ · undo')
  await exec(page, 'rm inbox/ask')
  await expect(say(page)).toHaveText('rm note · gone. undo')
  await exec(page, 'open inbox/call')
  await expect(page.getByTestId('note-words')).toHaveText(LONG)
})
