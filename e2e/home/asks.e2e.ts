import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * What Claude asks in inbox/: a change to a field Jake filled, and a tree
 * nobody asked for. `y` and `n` answer, by key, mouse and command, each one
 * undo step. The notes are planted as src/model/verbs.ts writes them. Sample
 * ids: harbour 1, ledger 2 (TENANT PORTAL 20), vault 3.
 */

const say = (page: Page) => page.getByTestId('say')
const item = (page: Page, id: string) => page.getByTestId(`waits-${id}`)
type Saved = { id: number; title: string; parent: number | null; due?: string; next?: string; by?: string }
const node = (page: Page, title: string) => page.evaluate((t) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).find((n) => n.title === t), title)

test.beforeEach(async ({ context, page }) => {
  const doc = sample()
  const portal = doc.nodes.find((n) => n.id === 20)!
  portal.due = '2030-12-24'
  portal.next = 'call petra'
  doc.notes = [
    { id: 'ask-20-due', date: '12.22.26', node: 20, text: 'due: 2030-12-30' },
    { id: 'ask-20-next', date: '12.22.26', node: 20, text: 'next: email petra, then book the room for the whole of the last week' },
    { id: 'push-vault', date: '12.22.26', text: JSON.stringify({ at: 1, folder: 'vault', tasks: [{ title: 'Favicon', status: 'rnd', fields: {}, subtasks: [{ title: 'draw it', done: false }] }] }) },
  ]
  await plant(context, doc)
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
})

test('a change waits on its own line; y keeps it, Ctrl+Z asks again, n drops it', async ({ page }) => {
  await expect(page.getByRole('button', { name: 'Go to the inbox, 3 waiting', exact: true })).toBeVisible()
  await page.keyboard.press('i')
  await expect(item(page, 'ask-20-due')).toHaveText(/TENANT PORTAL_?· due 24 dec 2030 → 30 dec 2030/)
  await expect(item(page, 'ask-20-due')).toHaveAttribute('data-cursor', '')
  await page.keyboard.press('y')
  await expect(say(page)).toHaveText('took it: TENANT PORTAL · due 30 dec 2030 · undo')
  await expect.poll(async () => (await node(page, 'TENANT PORTAL'))!.due).toBe('2030-12-30')
  await expect(item(page, 'ask-20-due')).toHaveCount(0)

  // The keys are on the next one, and its whole text shows before he answers.
  await expect(item(page, 'ask-20-next')).toHaveAttribute('data-cursor', '')
  await expect(page.getByTestId('ask-text')).toHaveText('email petra, then book the room for the whole of the last week')
  await page.keyboard.press('n')
  await expect(say(page)).toHaveText('dropped. undo')
  await expect.poll(async () => (await node(page, 'TENANT PORTAL'))!.next).toBe('call petra')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  await expect(item(page, 'ask-20-due')).toBeVisible()
  await expect.poll(async () => (await node(page, 'TENANT PORTAL'))!.due).toBe('2030-12-24')
})

test('a tree nobody asked for: the mouse says yes, the line says no', async ({ page }) => {
  await page.keyboard.press('i')
  const tree = item(page, 'push-vault')
  await expect(tree).toContainText('vault/')
  await expect(tree).toContainText('2 rows')
  await expect(page.getByTestId('dir')).toContainText('Favicon · r&d')
  await tree.hover()
  await page.getByRole('button', { name: 'Yes to vault/' }).click()
  await expect(say(page)).toHaveText('took it: vault/ · 2 rows · undo')
  await expect.poll(async () => await node(page, 'Favicon')).toMatchObject({ parent: 3, by: 'claude' })
  await page.keyboard.press(':')
  await page.getByTestId('prompt-input').fill('drop all')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText('dropped 2. undo')
  await expect(page.getByTestId('dir')).toContainText('nothing waiting')
  await expect(page.locator('.spine-dot')).toHaveCount(0)
})

test('on a small screen the answers show without a hover, and a tap answers', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const yes = page.getByRole('button', { name: 'Yes to TENANT PORTAL due' })
  await expect(yes.locator('..')).toHaveCSS('opacity', '1')
  await yes.click()
  await expect(say(page)).toHaveText('took it: TENANT PORTAL · due 30 dec 2030 · undo')
})

test('it is no note of his: /classic/ does not show it', async ({ page }) => {
  await page.goto('/classic/')
  await expect(page.getByTestId('inbox-head')).toBeVisible()
  await expect(page.locator('[data-note-id]')).toHaveCount(0)
})

test('one inbox: changes for a yes, then reports, then drafts; the spine counts them; the keys walk down as each is answered', async ({ page, context }) => {
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('left')) localStorage.setItem('vault:inbox', JSON.stringify([{ taskId: 4, at: 1_700_000_000_000, text: '- [x] motion pass' }]))
    sessionStorage.setItem('left', '1')
    const env = JSON.parse(localStorage.getItem('vault:doc')!)
    if (env.doc.notes.length === 3) env.doc.notes.splice(1, 1, { id: 'draft-a', date: '12.22.26', text: 'site/\n  HERO\n    copy' })
    localStorage.setItem('vault:doc', JSON.stringify(env))
  })
  await page.reload()
  const inbox = page.locator('[data-inbox]')
  await expect(page.getByRole('button', { name: 'Go to the inbox, 4 waiting', exact: true })).toBeVisible()
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'board')
  // Tucked, a change cannot say what it is, so it takes no answer: a click opens the directory on it.
  await item(page, 'ask-20-due').hover()
  await expect(page.getByRole('button', { name: 'Yes to TENANT PORTAL due' })).toBeHidden()
  await item(page, 'ask-20-due').getByText('TENANT PORTAL').click()
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
  await expect(item(page, 'ask-20-due')).toHaveAttribute('data-cursor', '')
  expect(await inbox.evaluateAll((els) => els.map((el) => el.getAttribute('data-inbox')))).toEqual(['ask', 'proposal', 'report', 'draft'])
  const on = page.locator('[data-inbox]:has([data-cursor])')
  for (const [key, next] of [['y', 'proposal'], ['n', 'report'], ['x', 'draft']]) {
    await page.keyboard.press(key)
    await expect(on).toHaveAttribute('data-inbox', next)
  }
  await page.keyboard.press('x')
  await expect(page.getByRole('button', { name: 'Go to the inbox', exact: true })).toBeVisible()
})
