import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { genEnvelope } from '../../scripts/gen-board'

/*
 * The speed harness for the new home at /, on the generated 1,000-item board
 * (scripts/gen-board.ts). Run with `npm run perf`. Same method as
 * board.perf.ts: keypress to next paint is the keydown's own timestamp to the
 * second animation frame after it.
 *
 * Budget (the plan's Task 12): each keypress median under 50 ms and p95 under
 * 100 ms; the swap (`v`, five times) with a median frame of at most 16.7 ms.
 * Soft, like the old harness: shared runners are noisy, so a miss is an
 * annotation and a ::warning:: in GitHub Actions, and only a median past 4x
 * the budget fails. Results go to test-results/home-perf.json.
 *
 * Written on phase2/law against the stubs; it is expected to pass fully only
 * once the tracks are joined (the directory and board are what make it heavy).
 */

const HERE = path.dirname(new URL(import.meta.url).pathname)
const RESULTS = path.join(HERE, '..', '..', 'test-results', 'home-perf.json')
const MEDIAN_MS = 50
const P95_MS = 100
const FRAME_MS = 16.7
const HARD = 4
const WARMUP = 3
const SWAPS = 5

const envelope = genEnvelope({ items: 1000, seed: 1 })
const board = JSON.parse(envelope) as { doc: { nodes: Array<{ id: number; parent: number | null; status: string; loose?: boolean }> } }
/** First pending task in the first folder: the row the status scenario flips. */
const TASK = board.doc.nodes.find((n) => n.parent === 1 && n.status === 'pending')!.id

type Stat = { runs: number; median: number; p95: number; max: number; longTasks: number; verdict: 'ok' | 'over budget' | 'FAIL' }
const results: { when: string; machine: Record<string, unknown>; items: number; keypress: Record<string, Stat>; swap?: { swaps: number; frames: number; medianFrame: number; p95Frame: number; verdict: string } } = {
  when: new Date().toISOString(),
  machine: { platform: os.platform(), arch: os.arch(), cpus: os.cpus().length, cpu: os.cpus()[0]?.model, node: process.version, ci: !!process.env.CI },
  items: board.doc.nodes.length,
  keypress: {},
}

const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))]
}
const r1 = (x: number) => Math.round(x * 10) / 10

test.use({ viewport: { width: 1440, height: 900 } })

test.beforeEach(async ({ page }) => {
  await page.addInitScript((env) => {
    localStorage.clear()
    localStorage.setItem('vault:doc', env)
    localStorage.setItem('vault:test', '1') // the home's test hook: window.__vault
    const w = window as unknown as { __longtasks: number }
    w.__longtasks = 0
    try {
      new PerformanceObserver((list) => (w.__longtasks += list.getEntries().length)).observe({ type: 'longtask', buffered: true })
    } catch {
      /* no longtask support */
    }
  }, envelope)
})

async function open(page: Page, face: 'board' | 'tree') {
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)
  await page.evaluate((f) => window.__vault!.send({ type: 'face', face: f }), face)
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', face)
  await page.waitForTimeout(900) // the swap settles
}

const longtasks = (page: Page) => page.evaluate(() => (window as unknown as { __longtasks: number }).__longtasks)

/** Arms a one-shot keydown to second-frame timer, presses `key`, returns the ms. */
async function pressAndTime(page: Page, key: string): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as { __perfP: Promise<number> }
    w.__perfP = new Promise<number>((resolve) => {
      addEventListener(
        'keydown',
        (e) => {
          const t0 = e.timeStamp
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - t0)))
        },
        { once: true, capture: true },
      )
    })
  })
  await page.keyboard.press(key)
  return page.evaluate(() => (window as unknown as { __perfP: Promise<number> }).__perfP)
}

/** `step(i)` is the key to time on press i; `between(i)` runs untimed after it. */
async function measure(page: Page, name: string, runs: number, step: (i: number) => string, between?: (i: number) => Promise<void>) {
  for (let i = 0; i < WARMUP; i++) {
    await pressAndTime(page, step(i))
    await between?.(i)
  }
  const lt0 = await longtasks(page)
  const times: number[] = []
  for (let i = WARMUP; i < WARMUP + runs; i++) {
    times.push(await pressAndTime(page, step(i)))
    await between?.(i)
  }
  const lt = (await longtasks(page)) - lt0
  const stat: Stat = { runs: times.length, median: r1(quantile(times, 0.5)), p95: r1(quantile(times, 0.95)), max: r1(Math.max(...times)), longTasks: lt, verdict: 'ok' }
  if (stat.median > MEDIAN_MS || stat.p95 > P95_MS) stat.verdict = 'over budget'
  if (stat.median > MEDIAN_MS * HARD) stat.verdict = 'FAIL'
  results.keypress[name] = stat
  const line = `${name}: median ${stat.median}ms (budget ${MEDIAN_MS}), p95 ${stat.p95}ms (budget ${P95_MS}), ${lt} long task(s)`
  test.info().annotations.push({ type: stat.verdict === 'ok' ? 'perf' : 'perf-warning', description: line })
  if (stat.verdict !== 'ok' && process.env.GITHUB_ACTIONS) console.log(`::warning title=perf ${name}::${line}`)
  expect(stat.median, `${name} is far over the ${MEDIAN_MS}ms keypress-to-paint budget`).toBeLessThanOrEqual(MEDIAN_MS * HARD)
}

const RUNS = Number(process.env.PERF_RUNS ?? 30)

test('home: 1,000 items generated as asked', () => {
  expect(board.doc.nodes.length).toBe(1000)
})

test('keypress-to-paint: j x30 in the open directory', async ({ page }) => {
  await open(page, 'tree')
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 1, zone: 'tree' }))
  await measure(page, 'directory: j', RUNS, () => 'j')
})

test('keypress-to-paint: 3 then Ctrl+Z x10', async ({ page }) => {
  await open(page, 'tree')
  await page.evaluate((id) => window.__vault!.send({ type: 'cursor', id, zone: 'tree' }), TASK)
  // 3 sets the row ACTIVE, Ctrl+Z puts it back: ten of each are timed.
  await measure(page, 'set active (3)', 10, () => '3', async () => {
    await pressAndTime(page, 'Control+z')
  })
  // Ctrl+Z on its own, timed: set active untimed, then undo.
  const undo: number[] = []
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('3')
    undo.push(await pressAndTime(page, 'Control+z'))
  }
  const stat: Stat = { runs: undo.length, median: r1(quantile(undo, 0.5)), p95: r1(quantile(undo, 0.95)), max: r1(Math.max(...undo)), longTasks: 0, verdict: 'ok' }
  if (stat.median > MEDIAN_MS || stat.p95 > P95_MS) stat.verdict = 'over budget'
  if (stat.median > MEDIAN_MS * HARD) stat.verdict = 'FAIL'
  results.keypress['undo (Ctrl+Z)'] = stat
  test.info().annotations.push({ type: stat.verdict === 'ok' ? 'perf' : 'perf-warning', description: `undo (Ctrl+Z): median ${stat.median}ms, p95 ${stat.p95}ms` })
  expect(stat.median).toBeLessThanOrEqual(MEDIAN_MS * HARD)
})

test('keypress-to-paint: typing a five-letter filter', async ({ page }) => {
  await open(page, 'board')
  await page.keyboard.press('/')
  const input = page.getByTestId('prompt-input')
  await expect(input).toBeFocused()
  const word = 'desig'
  // Each press is one letter of a five-letter word; after the fifth the line is cleared (untimed).
  await measure(page, 'filter: type a letter', RUNS, (i) => word[i % word.length], async (i) => {
    if (i % word.length === word.length - 1) await input.fill('')
  })
})

test('the swap (v) x5: median frame at most 16.7 ms', async ({ page }) => {
  await open(page, 'board')
  await page.locator('body').click({ position: { x: 700, y: 5 } })
  const frames: number[] = []
  for (let i = 0; i < SWAPS; i++) {
    await page.evaluate(() => {
      const w = window as unknown as { __frames: Promise<number[]> }
      w.__frames = new Promise<number[]>((resolve) => {
        addEventListener(
          'keydown',
          (e) => {
            const t0 = e.timeStamp
            const out: number[] = []
            let last = performance.now()
            const tick = (now: number) => {
              out.push(now - last)
              last = now
              if (now - t0 < 900) requestAnimationFrame(tick)
              else resolve(out)
            }
            requestAnimationFrame(tick)
          },
          { once: true, capture: true },
        )
      })
    })
    await page.keyboard.press('v')
    frames.push(...(await page.evaluate(() => (window as unknown as { __frames: Promise<number[]> }).__frames)))
    await page.waitForTimeout(200)
  }
  const median = r1(quantile(frames, 0.5))
  const p95 = r1(quantile(frames, 0.95))
  const verdict = median <= FRAME_MS ? 'ok' : median > FRAME_MS * HARD ? 'FAIL' : 'over budget'
  results.swap = { swaps: SWAPS, frames: frames.length, medianFrame: median, p95Frame: p95, verdict }
  const line = `swap (v): median frame ${median}ms (budget ${FRAME_MS}), p95 ${p95}ms over ${frames.length} frames`
  test.info().annotations.push({ type: verdict === 'ok' ? 'perf' : 'perf-warning', description: line })
  if (verdict !== 'ok' && process.env.GITHUB_ACTIONS) console.log(`::warning title=perf swap::${line}`)
  expect(median, 'the swap is far over a frame budget').toBeLessThanOrEqual(FRAME_MS * HARD)
})

test.afterAll(() => {
  fs.mkdirSync(path.dirname(RESULTS), { recursive: true })
  let prior: Partial<typeof results> = {}
  try {
    prior = JSON.parse(fs.readFileSync(RESULTS, 'utf8')) as typeof results
  } catch {
    /* first write */
  }
  const merged = { ...results, keypress: { ...prior.keypress, ...results.keypress }, swap: results.swap ?? prior.swap }
  fs.writeFileSync(RESULTS, JSON.stringify(merged, null, 2) + '\n')
  const rows = Object.entries(merged.keypress).map(([n, s]) => `${n.padEnd(26)} ${String(s.median).padStart(7)} ${String(s.p95).padStart(7)} ${String(s.max).padStart(7)}  ${s.verdict}`)
  console.log(['', `VAULT home speed — ${results.items} items; median ${MEDIAN_MS}ms, p95 ${P95_MS}ms; swap median frame ${FRAME_MS}ms`, `${'keypress → paint (ms)'.padEnd(26)} ${'median'.padStart(7)} ${'p95'.padStart(7)} ${'max'.padStart(7)}`, ...rows, merged.swap ? `swap: median frame ${merged.swap.medianFrame}ms, p95 ${merged.swap.p95Frame}ms (${merged.swap.verdict})` : '', ''].join('\n'))
})
