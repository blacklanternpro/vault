import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * What is saved in this browser, and what must never be lost: words exactly
 * as typed, a board the old app wrote, an older save still, one that cannot be
 * read, two tabs at once, and a browser with no room left.
 */

type Saved = { nodes: Array<Record<string, unknown> & { id: number; title: string }>; notes: Array<{ id: string; text: string }>; events: unknown[] }
const saved = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc') ?? 'null')?.doc ?? null) as Saved | null))
const exec = (page: Page, line: string) => page.evaluate((l) => window.__vault!.exec(l), line)
const say = (page: Page) => page.getByTestId('say')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)

async function open(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)
}
/** This browser's storage as given, once, before the app first runs. */
const storage = (page: Page, items: Record<string, string>) =>
  page.addInitScript((all) => {
    if (sessionStorage.getItem('e2e:planted')) return
    sessionStorage.setItem('e2e:planted', '1')
    localStorage.clear()
    localStorage.setItem('vault:test', '1')
    for (const [k, v] of Object.entries(all)) localStorage.setItem(k, v)
  }, items)

test('quotes, line breaks and signs in a name and a description come back exactly after a reload', async ({ page, context }) => {
  await plant(context, sample())
  await open(page)
  const words = 'Say "hello"\n\n  then <b>a second</b> paragraph \\ `x`'
  await card(page, 4).click()
  await page.getByTestId('drawer-body').fill(words)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await exec(page, `touch vault/'Ship "v2" — ünïcode 🔥'`)
  await expect.poll(async () => (await saved(page))!.nodes.length).toBe(32)
  await page.reload()
  await expect(page.locator(`[data-testid^="card-"][title='Ship "v2" — ünïcode 🔥']`)).toBeVisible()
  await card(page, 4).click()
  await expect(page.getByTestId('drawer-body')).toHaveValue(words)
  expect((await saved(page))!.nodes.find((n) => n.id === 4)?.body).toBe(words)
})

test('a board last saved by the old app opens, and an edit here keeps what only the old app showed', async ({ page }) => {
  // As the old board wrote it: no id counter, a last-visit stamp in the doc, a loose note, one hitched to a task, a shelf, a left-off line.
  const doc = {
    ...sample(),
    seen: 1_760_000_000_000,
    notes: [
      { id: 'n1', text: 'line one\nline "two"', at: 1_760_000_000_000 },
      { id: 'n2', text: 'ask about the kiln', at: 1_760_000_000_000, node: 14 },
    ],
  }
  Object.assign(doc.nodes.find((n) => n.id === 14)!, { leftOff: 'legend reads wrong', touched: 1_760_000_000_000, spent: 95 })
  await storage(page, {
    'vault:doc': JSON.stringify({ app: 'vault', version: 1, savedAt: 1_760_000_000_000, doc }),
    'vault:theme': 'night',
    'vault:session': JSON.stringify({ id: 14, startedAt: Date.now() - 60_000 }),
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await open(page)
  await expect(card(page, 14)).toHaveAttribute('title', 'NAV RESTRUCTURE')
  await exec(page, 'rename IMPORT "LEDGER EXPORT"')
  await expect.poll(async () => (await saved(page))!.nodes.find((n) => n.id === 24)?.title).toBe('LEDGER EXPORT')
  const after = (await saved(page))!
  expect(after.nodes).toHaveLength(31)
  expect(after.nodes.find((n) => n.id === 14)).toMatchObject({ leftOff: 'legend reads wrong', spent: 95 })
  expect(after.notes.map((n) => n.text)).toEqual(['line one\nline "two"', 'ask about the kiln'])
  await card(page, 14).click()
  await expect(page.getByTestId('drawer')).toContainText('legend reads wrong')
  expect(errors).toEqual([])
})

test('the SPECK save from before that is brought across, said so, and left as it was', async ({ page }) => {
  const speck = 'PIPE vault\nNEST\n  NODE 1 "client" status none\n    NODE 10 "MY REAL TASK" status rnd\n      NODE 11 "line" status done\nDUMP\n  NOTE 01.02.26 "kept"'
  await storage(page, { 'speck-os-v2': speck })
  await open(page)
  await expect(say(page)).toContainText('Brought across 3 items and 1 notes')
  await expect(page.getByTestId('lane-rnd').getByTestId('card-10')).toHaveAttribute('title', 'MY REAL TASK')
  await expect.poll(async () => (await saved(page))?.notes[0]?.text).toBe('kept')
  expect(await page.evaluate(() => localStorage.getItem('speck-os-v2'))).toBe(speck)
})

test('a save that cannot be read is set aside, never written over, and the newest snapshot opens', async ({ page }) => {
  const broken = '{"app":"vault","doc":{"nodes":[{"id":1,'
  await storage(page, {
    'vault:backups': JSON.stringify([{ at: Date.now() - 60_000, doc: { nodes: [{ id: 1, title: 'p', status: 'none', parent: null }, { id: 2, title: 'FROM SNAPSHOT', status: 'active', parent: 1 }], notes: [] } }]),
    'vault:doc': broken,
  })
  await open(page)
  await expect(say(page)).toContainText("couldn't be read")
  await expect(card(page, 2)).toHaveAttribute('title', 'FROM SNAPSHOT')
  await exec(page, 'mkdir kiln')
  await expect.poll(async () => (await saved(page))?.nodes.length).toBe(3)
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('vault:unreadable:')).map((k) => localStorage.getItem(k)))).toEqual([broken])
})

test('two tabs stay in step, and Ctrl+Z in one never undoes the other’s work', async ({ page: a, context }) => {
  await a.goto('/')
  await a.evaluate((body) => {
    localStorage.setItem('vault:doc', body)
    localStorage.setItem('vault:test', '1')
  }, JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc: sample() }))
  await open(a)
  const b = await context.newPage()
  await open(b)
  await exec(a, 'rename IMPORT "LEDGER EXPORT"')
  await expect(card(b, 24)).toHaveAttribute('title', 'LEDGER EXPORT')
  await exec(b, 'rm PHONE')
  await expect(card(a, 31)).toHaveCount(0)
  await a.bringToFront()
  await a.keyboard.press('Control+z')
  await expect(say(a)).toHaveText('nothing to undo.')
  await expect(card(a, 31)).toHaveCount(0)
  await expect(card(b, 31)).toHaveCount(0)
  await expect(card(b, 24)).toHaveAttribute('title', 'LEDGER EXPORT')
})

test('no room left: it says the edit is not saved, keeps it on screen and in the export, and leaves the last good save whole', async ({ page, context }, info) => {
  await plant(context, sample())
  await open(page)
  await exec(page, 'rename IMPORT "LEDGER EXPORT"')
  await expect.poll(async () => (await saved(page))!.nodes.find((n) => n.id === 24)?.title).toBe('LEDGER EXPORT')
  const good = await page.evaluate(() => {
    localStorage.removeItem('vault:backups')
    localStorage.removeItem('vault:backups:at')
    let fill = ''
    for (let size = 1 << 22; size >= 1; ) {
      try {
        localStorage.setItem('ballast', fill + 'x'.repeat(size))
        fill += 'x'.repeat(size)
      } catch {
        size >>= 1
      }
    }
    return localStorage.getItem('vault:doc')
  })
  const name = 'KILN ' + 'k'.repeat(3000)
  await exec(page, `touch vault/${name.replace(' ', '-')}`)
  await expect(say(page)).toHaveText('not saved: this browser refused the write. export now')
  await expect(page.locator('[data-testid^="card-"][title^="KILN-kkk"]')).toBeVisible()
  await settled(page)
  expect(await page.evaluate(() => localStorage.getItem('vault:doc'))).toBe(good)

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  const file = info.outputPath('full.json')
  await download.saveAs(file)
  const { doc } = JSON.parse((await import('node:fs')).readFileSync(file, 'utf8')) as { doc: Saved }
  expect(doc.nodes.some((n) => n.title.startsWith('KILN-kkk'))).toBe(true)

  // Room again: the next change saves both.
  await page.evaluate(() => localStorage.removeItem('ballast'))
  await exec(page, 'mkdir kiln')
  await expect.poll(async () => (await saved(page))!.nodes.filter((n) => /^(KILN-kkk|kiln$)/.test(n.title)).length).toBe(2)
})
