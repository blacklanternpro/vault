import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * Export and import a file: Ctrl+S writes the board to vault-YYYY-MM-DD-HHMM.json
 * from anywhere, a text field included; import reads a file back in place of
 * the board as one undo step, with yours in snapshots first; a file that is
 * neither a VAULT export nor a SPECK save changes nothing.
 */

const home = (page: Page) => page.getByTestId('home')
const input = (page: Page) => page.getByTestId('prompt-input')
const say = (page: Page) => page.getByTestId('say')
const row = (page: Page, id: number) => page.getByTestId(`row-${id}`)
const sheet = (page: Page) => page.getByTestId('sheet')

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('Ctrl+S writes the file, from a text field too; import reads it back as one undo step', async ({ page }) => {
  // Listening from the start: Playwright only begins to catch file pickers some time after the first listener is on.
  page.on('filechooser', () => {})
  await page.goto('/')
  await expect(home(page)).toBeVisible()

  // From the prompt line, a text field.
  await page.keyboard.press(':')
  await expect(input(page)).toBeFocused()
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  expect(download.suggestedFilename()).toMatch(/^vault-\d{4}-\d{2}-\d{2}-\d{4}\.json$/)
  await expect(say(page)).toHaveText(/^wrote vault-.+\.json · \d+ KB$/)

  await page.evaluate(() => window.__vault!.exec('rm -r ledger'))
  await expect(row(page, 2)).toHaveCount(0)
  await page.getByTestId('cog').click()
  await expect(page.getByTestId('sheet-export-file')).toContainText(/\d+ KB · exported today$/)

  // download.path() is a bare GUID; the file goes back in under the name it was written with.
  const file = test.info().outputPath(download.suggestedFilename())
  await download.saveAs(file)
  await page.getByTestId('import-file').setInputFiles(file)
  await expect(say(page)).toHaveText(/^read .+\.json · 31 rows · undo puts yours back$/)
  await expect(row(page, 2)).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)
  // Yours (31 rows less ledger and its 5) went to snapshots first.
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('vault:backups')!)[0].doc.nodes.length)).toBe(25)
  await page.keyboard.press('Control+z')
  await expect(row(page, 2)).toHaveCount(0)

  // Ctrl+O asks for the file itself.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')])
  await chooser.setFiles(file)
  await expect(row(page, 2)).toBeVisible()

  await page.getByTestId('import-file').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(say(page)).toHaveText("notes.txt isn't a VAULT export or a SPECK save. nothing changed.")
})

test('while the delete confirm is up, Ctrl+S, Ctrl+O and Ctrl+K wait: neither they nor the browser’s own act', async ({ page }) => {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await page.evaluate(() => window.__vault!.run('delete', { id: 2 }))
  await expect(say(page)).toHaveText('this takes 5 things with it. sure?')
  let asked = 0
  page.on('download', () => (asked += 1))
  page.on('filechooser', () => (asked += 1))
  // A dispatched keydown reports whether a handler called preventDefault (false when one did).
  const allowed = await page.evaluate(() =>
    ['s', 'o', 'k'].map((key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }))),
  )
  expect(allowed).toEqual([false, false, false])
  await expect(say(page)).toHaveText('this takes 5 things with it. sure?')
  await expect(input(page)).not.toBeFocused()
  expect(asked).toBe(0)
  await expect(row(page, 2)).toBeVisible()
})

test('S lists the snapshots; Enter restores one as one undo step', async ({ page, context }) => {
  // A snapshot an hour old, without PHONE APP (31), planted once per tab after the board is.
  const old = sample()
  old.nodes = old.nodes.filter((n) => n.id !== 31)
  await context.addInitScript(
    ({ list }) => {
      if (sessionStorage.getItem('e2e:snaps')) return
      sessionStorage.setItem('e2e:snaps', '1')
      localStorage.setItem('vault:backups', JSON.stringify(list))
    },
    { list: [{ at: Date.now() - 3_600_000, doc: old }] },
  )
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await expect(row(page, 31)).toBeVisible()

  // Loading snapshotted the board as it is: that is row 1, the planted one row 2.
  await page.keyboard.press('Shift+S')
  await expect(sheet(page)).toContainText('snapshots · last 10 · daily · weekly')
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'snapshots')
  await expect(page.getByTestId('sheet-snap-1')).toContainText('31 rows')
  await expect(page.getByTestId('sheet-snap-2')).toContainText('30 rows')

  await page.keyboard.press('j')
  await page.keyboard.press('Enter')
  await expect(say(page)).toHaveText(/^restored the \d\d:\d\d \d{1,2} [A-Z][a-z]{2} snapshot · undo puts the newer one back$/)
  await expect(row(page, 31)).toHaveCount(0)
  await expect(sheet(page)).toHaveCount(0)

  await page.keyboard.press('Control+z')
  await expect(row(page, 31)).toBeVisible()

  await page.evaluate(() => window.__vault!.exec('restore 9'))
  await expect(say(page)).toHaveText('no snapshot 9. snapshots lists them')
  await expect(row(page, 31)).toBeVisible()
})

test('export, a browser wiped clean, import: the same board to the letter, notes and trail too', async ({ page }, info) => {
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('vault:doc')!).doc as { nodes: unknown[]; notes: unknown[]; events: unknown[] })
  await page.evaluate(() => window.__vault!.exec(`touch vault/'Ship "v2" — ünïcode 🔥'`))
  await page.evaluate(() => window.__vault!.exec('note NETWORK checked "twice"'))
  await page.evaluate(() => window.__vault!.exec('done hero'))
  await expect.poll(async () => (await saved()).nodes.length).toBe(32)
  const before = await saved()
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  const file = info.outputPath(download.suggestedFilename())
  await download.saveAs(file)

  await page.evaluate(() => {
    localStorage.clear()
    localStorage.setItem('vault:test', '1')
  })
  await page.reload()
  await expect(row(page, 31)).toHaveCount(0)
  await page.getByTestId('import-file').setInputFiles(file)
  await expect(say(page)).toHaveText(/ · 32 rows · undo puts yours back$/)
  const after = await saved()
  expect(after.nodes).toEqual(before.nodes)
  expect(after.notes).toEqual(before.notes)
  expect(after.events).toEqual(before.events)
})

test('a hostile import loads safely and the board keeps working', async ({ page }, info) => {
  test.setTimeout(90_000)
  // A chain 3,000 deep, an id past what a number can count, and a row that is a script to anything that would run it.
  const chain = Array.from({ length: 3000 }, (_, i) => ({ id: i + 1, title: `n${i}`, status: 'pending', parent: i === 0 ? null : i }))
  const nodes = [{ id: 9007199254740992, title: 'HUGE', status: 'none', parent: null }, { id: 5000, title: '<img src=x onerror="window.__ran=1">', status: 'pending', parent: 1 }, ...chain]
  const file = info.outputPath('hostile.json')
  writeFileSync(file, JSON.stringify({ nodes, notes: [] }).replace('{', '{"__proto__":{"polluted":true},'))
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(home(page)).toBeVisible()
  await page.getByTestId('import-file').setInputFiles(file)
  await expect(say(page)).toContainText(/^read hostile\.json/, { timeout: 45_000 })
  await page.evaluate(() => window.__vault!.exec('mkdir kiln'))
  await page.evaluate(() => window.__vault!.exec(`touch kiln/'STILL WORKS'`))
  await expect(page.locator('[data-testid^="card-"][title="STILL WORKS"]')).toBeVisible()
  expect(await page.evaluate(() => [(window as unknown as { __ran?: number }).__ran, ({} as { polluted?: boolean }).polluted])).toEqual([undefined, undefined])
  expect(errors).toEqual([])
  // Yours is one undo away.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z')
  await expect(row(page, 2)).toBeVisible({ timeout: 20_000 })
})
