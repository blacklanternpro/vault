import { expect, test, type Page } from '@playwright/test'
import { startAgent, type Agent } from '../helpers/agent'
import { sample, settled } from '../helpers/home'
import type { Doc } from '../../src/model/types'

/*
 * The PC helper's bridge under the new home: a REAL vault-agent on a free
 * port (e2e/helpers/agent.ts), the page at `/` with the bridge on. A helper
 * write lands as one undo step, and the home's own fields (`start`, `prompt`,
 * `by`) survive the round trip both ways. The wire sheet's switch turns the
 * bridge on; an outside copy's `restore mine` stays on the prompt line, its
 * own mark, until it is answered; your own snapshot restore is no outside
 * copy. Ids: e2e/helpers/home.ts. The token is the helper's, made at run time.
 */

test.setTimeout(90_000)

let agent: Agent
test.afterEach(async () => {
  await agent?.dispose()
})

/** The sample with the fields a pre-home helper would strip. */
function board(): Doc {
  const doc = sample()
  const d = new Date(Date.now() - 86_400_000)
  const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  Object.assign(doc.nodes.find((n) => n.id === 4)!, { start: yesterday, prompt: 'build the network map' })
  return doc
}

type Saved = { id: number; title: string; start?: string; prompt?: string; by?: string }
const pageNodes = async (page: Page) => (await settled(page), page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).map((n) => n)))
const fileNodes = () => agent.read().doc.nodes as unknown as Saved[]
const kept = (nodes: Saved[]) => {
  const four = nodes.find((n) => n.id === 4)
  return { start: Boolean(four?.start), prompt: four?.prompt, by: nodes.find((n) => n.id === 10)?.by }
}
const KEPT = { start: true, prompt: 'build the network map', by: 'claude' }

test('a helper write lands at / as one undo step, and start, prompt and by survive it both ways', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  await page.addInitScript(
    ({ url, token, local }) => {
      if (sessionStorage.getItem('e2e:bridge-init')) return
      sessionStorage.setItem('e2e:bridge-init', '1')
      localStorage.clear()
      localStorage.setItem('vault:doc', local)
      localStorage.setItem('vault:test', '1')
      localStorage.setItem('vault:bridge', JSON.stringify({ enabled: true, url, token }))
    },
    { url: agent.url, token: agent.token, local: JSON.stringify(env) },
  )
  await page.goto(`/#bridge-token=${encodeURIComponent(agent.token)}`)
  await expect(page.getByTestId('say')).toContainText('bridge on', { timeout: 20_000 })

  // The helper writes (as Claude's tools do): a line under NETWORK MAP.
  const r = await agent.cli(['report', '4'], '## Report\n- [ ] agent line\n')
  expect(r.code, r.stderr).toBe(0)
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line'), { timeout: 20_000 }).toBe(true)
  expect(kept(await pageNodes(page))).toEqual(KEPT)
  expect(kept(fileNodes())).toEqual(KEPT)

  // The home writes back: its push keeps the fields too.
  await page.evaluate(() => window.__vault!.exec('rename IMPORT "LEDGER EXPORT"'))
  await expect.poll(() => fileNodes().some((n) => n.title === 'LEDGER EXPORT'), { timeout: 20_000 }).toBe(true)
  expect(kept(fileNodes())).toEqual(KEPT)

  // One Ctrl+Z takes the rename back, a second the helper's write, and nothing more.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'LEDGER EXPORT')).toBe(false)
  expect((await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(true)
  await page.keyboard.press('Control+z')
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(false)
  expect(kept(await pageNodes(page))).toEqual(KEPT)
})

/** The first test's init script: the board saved here as on the helper, the bridge as `bridge` says, and any snapshots. */
async function init(page: Page, env: unknown, bridge: { enabled: boolean }, backups?: unknown) {
  await page.addInitScript(
    ({ url, token, local, enabled, snaps }) => {
      if (sessionStorage.getItem('e2e:bridge-init')) return
      sessionStorage.setItem('e2e:bridge-init', '1')
      localStorage.clear()
      localStorage.setItem('vault:doc', local)
      localStorage.setItem('vault:test', '1')
      localStorage.setItem('vault:bridge', JSON.stringify({ enabled, url, token }))
      if (snaps) localStorage.setItem('vault:backups', snaps)
    },
    { url: agent.url, token: agent.token, local: JSON.stringify(env), enabled: bridge.enabled, snaps: backups === undefined ? null : JSON.stringify(backups) },
  )
}

test('the switch in the wire sheet turns sync on; restore mine stays on the line until answered', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  await init(page, env, { enabled: false })
  await page.goto(`/#bridge-token=${encodeURIComponent(agent.token)}`)
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)

  // w opens the sheet: the bridge is off, a token is saved, and the token itself is never shown.
  const sheet = page.getByTestId('sheet')
  await page.keyboard.press('w')
  await expect(sheet).toHaveAttribute('data-sheet', 'wire')
  await expect(sheet).toContainText('bridge off · local only')
  await expect(sheet).toContainText('token saved')
  await expect(sheet).not.toContainText(agent.token)
  expect(await page.evaluate(() => document.body.innerText)).not.toContain(agent.token)
  const toggle = page.getByRole('switch', { name: 'Sync with the PC helper' })
  await expect(toggle).toHaveAttribute('aria-checked', 'false')
  await expect(toggle).toHaveText('off')

  // The switch turns it on; the sheet follows the bridge to online.
  await toggle.click()
  await expect(sheet).toContainText(`bridge on · 127.0.0.1:${agent.port}`, { timeout: 20_000 })
  await expect(toggle).toHaveAttribute('aria-checked', 'true')
  await expect(toggle).toHaveText('on')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)

  // The helper writes; its copy is taken, with restore mine on the line as its own mark.
  const r = await agent.cli(['report', '4'], '## Report\n- [ ] agent line\n')
  expect(r.code, r.stderr).toBe(0)
  const offer = page.getByTestId('offer')
  await expect(offer).toContainText(/took vault-agent's copy \(rev \d+\)/, { timeout: 20_000 })
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(true)

  // The next message does not replace it.
  await page.evaluate(() => window.__vault!.exec('pwd'))
  await expect(page.getByTestId('say')).toHaveText('~')
  await expect(offer.getByRole('button', { name: 'restore mine' })).toBeVisible()

  // M answers it: yours is back, theirs is in snapshots, and the offer is gone.
  await page.keyboard.press('Shift+M')
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line'), { timeout: 20_000 }).toBe(false)
  await expect(page.getByTestId('say')).toHaveText(/^restored yours \(\d\d:\d\d\)\. theirs is in snapshots$/)
  await expect(offer).toHaveCount(0)

  // Off, then on again: the line never goes on saying the bridge is off while it syncs.
  await page.evaluate(() => window.__vault!.exec('wire off'))
  await expect(page.getByTestId('say')).toHaveText('bridge off · local only')
  await page.evaluate(() => window.__vault!.exec('wire on'))
  await expect(page.getByTestId('say')).not.toHaveText('bridge off · local only')
  await expect(page.getByTestId('say')).toHaveText(`bridge on · 127.0.0.1:${agent.port}`, { timeout: 20_000 })
})

test('undoing the helper’s change offers redo on the line until answered; redo leaves no stale words', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  await init(page, env, { enabled: true })
  await page.goto(`/#bridge-token=${encodeURIComponent(agent.token)}`)
  await expect(page.getByTestId('say')).toContainText('bridge on', { timeout: 20_000 })
  const r = await agent.cli(['report', '4'], '## Report\n- [ ] agent line\n')
  expect(r.code, r.stderr).toBe(0)
  const offer = page.getByTestId('offer')
  await expect(offer.getByRole('button', { name: 'restore mine' })).toBeVisible({ timeout: 20_000 })

  // Ctrl+Z steps back over the helper's change: the offer is now its redo.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(offer).toContainText("undid vault-agent's change")
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(false)

  // The next message does not replace it.
  await page.evaluate(() => window.__vault!.exec('pwd'))
  await expect(page.getByTestId('say')).toHaveText('~')
  const redo = offer.getByRole('button', { name: 'redo' })
  await expect(redo).toBeVisible()

  await redo.click()
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(true)
  await expect(offer).toHaveCount(0)

  // Again, answered with nothing said since: the change is back, the offer gone, and its words not left behind.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect(offer.getByRole('button', { name: 'redo' })).toBeVisible()
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(false)
  await offer.getByRole('button', { name: 'redo' }).click()
  await expect.poll(async () => (await pageNodes(page)).some((n) => n.title === 'agent line')).toBe(true)
  await expect(offer).toHaveCount(0)
  await page.waitForTimeout(1500) // a contact after the redo must not bring them back either
  await expect(page.getByTestId('say')).not.toContainText('undid')
  await expect(offer).toHaveCount(0)
})

test('a snapshot restored while the helper syncs reaches it as one change; Ctrl+Z takes it back on both (Review Focus 5)', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  // An hour-old snapshot without PHONE APP (31); loading snapshots the board as it is, so that one is restore 2.
  const old = board()
  old.nodes = old.nodes.filter((n) => n.id !== 31)
  await init(page, env, { enabled: true }, [{ at: Date.now() - 3_600_000, doc: old }])
  await page.goto(`/#bridge-token=${encodeURIComponent(agent.token)}`)
  await expect(page.getByTestId('say')).toContainText('bridge on', { timeout: 20_000 })
  await page.evaluate(() => window.__vault!.exec('restore 2'))
  await expect.poll(() => fileNodes().some((n) => n.id === 31), { timeout: 20_000 }).toBe(false)
  await expect(page.getByTestId('offer')).toHaveCount(0) // your own restore is not an outside copy
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect.poll(() => fileNodes().some((n) => n.id === 31), { timeout: 20_000 }).toBe(true)
  expect((await pageNodes(page)).some((n) => n.id === 31)).toBe(true)
  await expect(page.getByTestId('offer')).toHaveCount(0)
})

test('a helper not started for this address: the page says so and names the flag, never "offline"', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env, origins: ['http://localhost:5999'] })
  await init(page, env, { enabled: true })
  await page.goto('/')
  const line = `bridge refused this address. start it with --origin ${new URL(page.url()).origin}`
  await expect(page.getByTestId('home')).toContainText(line, { timeout: 20_000 })
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('w')
  await expect(page.getByTestId('sheet')).toContainText(line)
  await expect(page.getByTestId('sheet')).not.toContainText('offline')
  expect(agent.read().rev).toBe(1)
})

/* ------------------------------------------------- first contact, offline, the token */

/** The switch in the wire sheet, as a person turns it on. */
async function turnOn(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('w')
  await page.getByRole('switch', { name: 'Sync with the PC helper' }).click()
}
/** Nothing saved in this browser: it opens on the sample board, the bridge as `bridge` says. */
const unsaved = (page: Page, bridge: Record<string, unknown> | null) =>
  page.addInitScript((b) => {
    if (sessionStorage.getItem('e2e:bridge-init')) return
    sessionStorage.setItem('e2e:bridge-init', '1')
    localStorage.clear()
    localStorage.setItem('vault:test', '1')
    if (b) localStorage.setItem('vault:bridge', JSON.stringify(b))
  }, bridge)
const exec = (page: Page, line: string) => page.evaluate((l) => window.__vault!.exec(l), line)
const has = async (page: Page, title: string) => (await pageNodes(page)).some((n) => n.title === title)
const fileHas = (title: string) => fileNodes().some((n) => n.title === title)
const SOON = { timeout: 20_000 }

test('a browser that never saved takes the helper’s board, with no restore mine that would push the sample over it', async ({ page }) => {
  agent = await startAgent({ seed: { app: 'vault', version: 1, savedAt: Date.now(), rev: 3, doc: board() } })
  await unsaved(page, { enabled: false, url: agent.url, token: agent.token })
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await turnOn(page)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vault:doc') !== null), SOON).toBe(true)
  await expect.poll(() => has(page, 'NETWORK MAP')).toBe(true)
  await expect(page.getByTestId('home')).toContainText("took vault-agent's copy (rev 3)")
  await expect(page.getByRole('button', { name: 'restore mine' })).toHaveCount(0)
  expect(await has(page, 'SITE REDESIGN')).toBe(false)
  // An edit here goes back to it; nothing of the sample does.
  await exec(page, 'rename IMPORT "LEDGER EXPORT"')
  await expect.poll(() => fileHas('LEDGER EXPORT'), SOON).toBe(true)
  expect(fileHas('SITE REDESIGN')).toBe(false)
  expect(fileNodes()).toHaveLength(31)
})

test('a token in the link is taken and stripped, the bridge stays off until turned on, and the sample is never pushed', async ({ page }) => {
  agent = await startAgent()
  await unsaved(page, { enabled: false, url: agent.url, token: '' })
  await page.goto(`/#bridge-token=${agent.token}`)
  await expect(page.getByTestId('say')).toContainText('bridge token saved')
  expect(page.url()).not.toContain('bridge-token')
  expect(page.url()).not.toContain(agent.token)
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('vault:bridge')))!)).toMatchObject({ enabled: false, token: agent.token })
  await turnOn(page)
  await expect(page.getByTestId('sheet')).toContainText('bridge on', SOON)
  const titles = () => {
    try {
      return fileNodes().map((n) => n.title)
    } catch {
      return []
    }
  }
  await page.waitForTimeout(1_500)
  expect(titles()).toEqual([])
  // The first board of the person's own goes.
  await exec(page, 'mkdir kiln')
  await expect.poll(titles, SOON).toContain('kiln')
})

test('a wrong token: the page says how to get the right one, and nothing is sent', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  await init(page, env, { enabled: false })
  await page.goto('/#bridge-token=stale-token')
  await expect(page.getByTestId('home')).toBeVisible()
  await turnOn(page)
  await expect(page.getByTestId('home')).toContainText('bridge refused: wrong token. run vault-agent token (or serve) for the link', SOON)
  await exec(page, 'rename IMPORT "LEDGER EXPORT"')
  await expect.poll(() => has(page, 'LEDGER EXPORT')).toBe(true)
  await page.waitForTimeout(1_500)
  expect(agent.read().rev).toBe(1)
})

test('no helper running: the sheet says so and the board carries on here', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  await agent.stop()
  await init(page, env, { enabled: false })
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await turnOn(page)
  await expect(page.getByTestId('sheet')).toContainText('offline', SOON)
  await exec(page, 'rename IMPORT "LEDGER EXPORT"')
  await expect.poll(() => has(page, 'LEDGER EXPORT')).toBe(true)
  await page.reload()
  await expect.poll(() => has(page, 'LEDGER EXPORT')).toBe(true)
})

test('offline, both sides edit, the helper returns: merged, not replaced; restore mine puts yours on both, as one undo step', async ({ page }) => {
  const env = { app: 'vault', version: 1, savedAt: Date.now(), rev: 1, doc: board() }
  agent = await startAgent({ seed: env })
  await init(page, env, { enabled: true })
  await page.goto('/')
  await expect(page.getByTestId('say')).toContainText('bridge on', SOON)
  await agent.stop()
  await expect(page.getByTestId('home')).toContainText('bridge offline · working locally', SOON)
  await exec(page, 'rm PHONE')
  await expect.poll(() => has(page, 'PHONE APP')).toBe(false)
  expect((await agent.cli(['report', '4'], '- [ ] agent line\n')).code).toBe(0)

  await agent.start()
  const offer = page.getByTestId('offer')
  await expect(offer).toContainText(/^merged \d+ changes? from vault-agent \(rev \d+\)/, SOON)
  const both = async () => [await has(page, 'agent line'), await has(page, 'PHONE APP'), fileHas('agent line'), fileHas('PHONE APP')]
  await expect.poll(both, SOON).toEqual([true, false, true, false])

  await offer.getByRole('button', { name: 'restore mine' }).click()
  await expect(page.getByTestId('say')).toHaveText(/^restored yours \(\d\d:\d\d\)\. theirs is in snapshots$/)
  await expect.poll(both, SOON).toEqual([false, false, false, false])
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Control+z')
  await expect.poll(both, SOON).toEqual([true, false, true, false])
})
