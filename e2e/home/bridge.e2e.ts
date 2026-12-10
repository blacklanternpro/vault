import { expect, test, type Page } from '@playwright/test'
import { startAgent, type Agent } from '../helpers/agent'
import { sample } from '../helpers/home'
import type { Doc } from '../../src/model/types'

/*
 * The PC helper's bridge under the new home: a REAL vault-agent on a free
 * port (e2e/helpers/agent.ts), the page at `/` with the bridge on. A helper
 * write lands as one undo step, and the home's own fields (`start`, `prompt`,
 * `by`) survive the round trip both ways. Ids: e2e/helpers/home.ts.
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
const pageNodes = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Saved[]).map((n) => n))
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
  await page.evaluate(() => window.__vault!.exec('rename LEDGER "LEDGER EXPORT"'))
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
