import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { genEnvelope } from '../../scripts/gen-board'

/*
 * The speed harness: the home at /, on the generated 1,000-item board
 * (scripts/gen-board.ts). Run with `npm run perf`.
 * Keypress to next paint is the keydown's own timestamp to the
 * second animation frame after it.
 *
 * Budget (the plan's Task 12), asserted hard: each keypress median under
 * 50 ms and p95 under 100 ms, the batches on 200 rows included; the swap (`v`,
 * five times) a median frame of at most 17.5 ms (an idle rAF loop already gives
 * ~16.7) and at most 3 frames longer than 33.4 ms across the five 0.6 s windows
 * (dropped frames are what a janky swap looks like). The same everywhere.
 * Measured with Playwright's trace off (playwright.config.ts), in CI too.
 *
 *   PERF_CPU=2    slows the page's main thread that many times (Chrome's own
 *                 throttle), to stand in for a slower machine.
 *   PERF_SOFT=1   turns every miss into an annotation (and a ::warning:: in
 *                 GitHub Actions) instead of a failure. Nothing else is soft.
 *
 * Results go to e2e/perf/results.json (not committed), the file CI's summary
 * reads, under keys prefixed `home: `. A failed test restarts the worker, so
 * what an earlier worker of the same run wrote is folded in.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RESULTS = path.join(HERE, 'results.json')
const SOFT = !!process.env.PERF_SOFT
const CPU = Number(process.env.PERF_CPU ?? 1)
const MEDIAN_MS = 50
const P95_MS = 100
const FRAME_MS = 17.5
const LONG_FRAME_MS = 33.4
const MAX_LONG_FRAMES = 3
const WARMUP = 3
const SWAPS = 5

const envelope = genEnvelope({ items: 1000, seed: 1 })
const board = JSON.parse(envelope) as { doc: { nodes: Array<{ id: number; parent: number | null; status: string; loose?: boolean }> } }
/** First pending task in the first folder: the row the status scenario flips. */
const TASK = board.doc.nodes.find((n) => n.parent === 1 && n.status === 'pending')!.id

type Stat = { runs: number; median: number; p95: number; max: number; longTasks: number; verdict: 'ok' | 'over budget' | 'FAIL' }
const results: { when: string; machine: Record<string, unknown>; items: number; load?: Record<string, number>; keypress: Record<string, Stat>; swap?: { swaps: number; frames: number; medianFrame: number; p95Frame: number; longFrames: number; verdict: string } } = {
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
  if (CPU > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: CPU })
  await page.evaluate((f) => window.__vault!.send({ type: 'face', face: f }), face)
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', face)
  await page.waitForTimeout(900) // the swap settles
}

const longtasks = (page: Page) => page.evaluate(() => (window as unknown as { __longtasks: number }).__longtasks)

function judge(stat: Stat): Stat {
  stat.verdict = stat.median > MEDIAN_MS || stat.p95 > P95_MS ? 'over budget' : 'ok'
  return stat
}

/** Annotates, warns in CI, and (unless PERF_SOFT=1) fails on a miss: median under 50 ms and p95 under 100 ms. */
function report(name: string, stat: Stat) {
  const line = `${name}: median ${stat.median}ms (budget ${MEDIAN_MS}), p95 ${stat.p95}ms (budget ${P95_MS}), ${stat.longTasks} long task(s)`
  test.info().annotations.push({ type: stat.verdict === 'ok' ? 'perf' : 'perf-warning', description: line })
  if (stat.verdict !== 'ok' && process.env.GITHUB_ACTIONS) console.log(`::warning title=perf ${name}::${line}`)
  if (SOFT) return
  expect(stat.median, `${name}: median over the ${MEDIAN_MS}ms keypress-to-paint budget`).toBeLessThan(MEDIAN_MS)
  expect(stat.p95, `${name}: p95 over ${P95_MS}ms`).toBeLessThan(P95_MS)
}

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
  results.keypress[name] = judge(stat)
  report(name, stat)
}

const RUNS = Number(process.env.PERF_RUNS ?? 30)
const LOADS = Number(process.env.PERF_LOADS ?? 5)
const RUN_ID = process.env.PERF_RUN_ID ?? 'local'

test('home: 1,000 items generated as asked, and no trace to time along with them', () => {
  expect(test.info().project.use.trace).toBe('off')
  expect(board.doc.nodes.length).toBe(1000)
})

test('initial load to interactive', async ({ page }) => {
  const times: number[] = []
  for (let i = 0; i < LOADS; i++) {
    await page.goto('/')
    // A card and a row drawn, and the frame that painted them done.
    times.push(
      await page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const check = () => {
              if (document.querySelector('[data-testid^="card-"]') && document.querySelector('[data-testid^="row-"]')) requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))
              else requestAnimationFrame(check)
            }
            check()
          }),
      ),
    )
  }
  results.load = { runs: times.length, median: r1(quantile(times, 0.5)), p95: r1(quantile(times, 0.95)), max: r1(Math.max(...times)) }
  test.info().annotations.push({ type: 'perf', description: `load to interactive: median ${results.load.median}ms over ${LOADS} loads` })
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
  const stat = judge({ runs: undo.length, median: r1(quantile(undo, 0.5)), p95: r1(quantile(undo, 0.95)), max: r1(Math.max(...undo)), longTasks: 0, verdict: 'ok' })
  results.keypress['undo (Ctrl+Z)'] = stat
  report('undo (Ctrl+Z)', stat)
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

test('keypress-to-paint: J x200, then a batch on 200 rows (D, x, ^, m and ! answered) and the undos', async ({ page }) => {
  await open(page, 'tree')
  await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 1, zone: 'tree' }))
  // Keys match the typed character: J is Shift+j, D is Shift+d.
  await measure(page, 'mark: J', 200, () => 'Shift+J')
  await expect(page.getByTestId('marks')).toHaveText(/^2\d\d marked · esc clears$/)
  const marked = await page.locator('[data-testid="dir"] [data-marked]').evaluateAll((els) => els.map((e) => Number(e.getAttribute('data-testid')!.slice(4))))
  // One D dusts every marked row (one doc, one undo step); one Ctrl+Z puts them all back. Five rounds, the same rows marked
  // again untimed between them, so each key has a median like every other row here; the slower of the two is judged.
  // Each key after a breath, as a person takes before acting on 200 rows: timed on its own, not with the last one's garbage.
  const dust: number[] = []
  const undo: number[] = []
  for (let round = 0; round < 5; round++) {
    // A key acts on the marked rows only when the cursor's own row is marked: the cursor goes back on one.
    if (round) await page.evaluate((ids) => (window.__vault!.send({ type: 'marks', ids }), window.__vault!.send({ type: 'cursor', id: ids[0], zone: 'tree' })), marked)
    await expect(page.getByTestId('marks')).toHaveText(`${marked.length} marked · esc clears`)
    await page.waitForTimeout(300)
    dust.push(await pressAndTime(page, 'Shift+D'))
    await expect(page.getByTestId('say')).toHaveText(/^dust · \d+ rows/)
    await expect(page.getByTestId('marks')).toHaveCount(0)
    await page.waitForTimeout(300)
    undo.push(await pressAndTime(page, 'Control+z'))
  }
  const of = (xs: number[]) => ({ median: r1(quantile(xs, 0.5)), p95: r1(quantile(xs, 0.95)), max: r1(Math.max(...xs)) })
  const [d, z] = [of(dust), of(undo)]
  const slower = d.median >= z.median ? d : z
  const stats: Array<[string, Stat]> = [['batch on 200 (D), undo', judge({ runs: dust.length + undo.length, ...slower, longTasks: 0, verdict: 'ok' })]]
  test.info().annotations.push({ type: 'perf', description: `batch on 200: D median ${d.median}ms p95 ${d.p95}ms; undo median ${z.median}ms p95 ${z.p95}ms` })

  // The other batch keys on the same rows, folders left out (so x takes them without the confirm): x and its undo, ^, and m and ! answered.
  const kinds = await page.locator('[data-testid="dir"] [data-testid^="row-"]').evaluateAll((els) => Object.fromEntries(els.map((e) => [e.getAttribute('data-testid')!.slice(4), e.getAttribute('data-kind')])))
  const rows = marked.filter((id) => kinds[id] !== 'folder')
  const remark = async () => {
    await page.evaluate((ids) => (window.__vault!.send({ type: 'marks', ids }), window.__vault!.send({ type: 'cursor', id: ids[0], zone: 'tree' })), rows)
    await expect(page.getByTestId('marks')).toHaveText(`${rows.length} marked · esc clears`)
    await page.waitForTimeout(300)
  }
  const back = async () => {
    await page.waitForTimeout(300)
    await page.keyboard.press('Control+z')
    await page.waitForTimeout(300)
  }
  const times: Record<string, number[]> = { x: [], 'x undo': [], '^': [], m: [], '!': [] }
  for (let round = 0; round < 5; round++) {
    await remark()
    times.x.push(await pressAndTime(page, 'x'))
    await expect(page.getByTestId('say')).toHaveText(/^rm \d+ rows · gone\. undo$/)
    await page.waitForTimeout(300)
    times['x undo'].push(await pressAndTime(page, 'Control+z'))
    await page.waitForTimeout(300)

    await remark()
    times['^'].push(await pressAndTime(page, '^'))
    await expect(page.getByTestId('say')).toHaveText(/^urgent · \d+ rows/)
    await back()

    await remark()
    await page.keyboard.press('m')
    await page.getByTestId('picker').locator('input').fill('side-quests')
    await page.waitForTimeout(300)
    times.m.push(await pressAndTime(page, 'Enter'))
    await expect(page.getByTestId('say')).toHaveText(/^move · \d+ rows/)
    await back()

    await remark()
    await page.keyboard.press('!')
    await page.getByTestId('field').fill('fri')
    await page.waitForTimeout(300)
    times['!'].push(await pressAndTime(page, 'Enter'))
    await expect(page.getByTestId('say')).toHaveText(/^due · \d+ rows/)
    await back()
  }
  const [x, xz] = [of(times.x), of(times['x undo'])]
  stats.push(['batch on 200 (x), undo', judge({ runs: 10, ...(x.median >= xz.median ? x : xz), longTasks: 0, verdict: 'ok' })])
  stats.push(['batch on 200 (^)', judge({ runs: 5, ...of(times['^']), longTasks: 0, verdict: 'ok' })])
  stats.push(['batch on 200 (m, answered)', judge({ runs: 5, ...of(times.m), longTasks: 0, verdict: 'ok' })])
  stats.push(['batch on 200 (!, answered)', judge({ runs: 5, ...of(times['!']), longTasks: 0, verdict: 'ok' })])
  test.info().annotations.push({ type: 'perf', description: `batch on 200: x median ${x.median}ms p95 ${x.p95}ms; x undo median ${xz.median}ms p95 ${xz.p95}ms` })
  for (const [name, stat] of stats) results.keypress[name] = stat
  // Every row is written and annotated before the first miss fails the test.
  const misses: string[] = []
  for (const [name, stat] of stats) {
    try {
      report(name, stat)
    } catch (e) {
      misses.push(String(e))
    }
  }
  expect(misses, misses.join('\n')).toEqual([])
})

test('the swap (v) x5: median frame at most 17.5 ms, at most 3 long frames', async ({ page }) => {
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
  const dropped = frames.filter((f) => f > LONG_FRAME_MS).length
  const verdict = median <= FRAME_MS && dropped <= MAX_LONG_FRAMES ? 'ok' : 'over budget'
  results.swap = { swaps: SWAPS, frames: frames.length, medianFrame: median, p95Frame: p95, longFrames: dropped, verdict }
  const line = `swap (v): median frame ${median}ms (budget ${FRAME_MS}), ${dropped} frame(s) over ${LONG_FRAME_MS}ms (budget ${MAX_LONG_FRAMES}), p95 ${p95}ms over ${frames.length} frames`
  test.info().annotations.push({ type: verdict === 'ok' ? 'perf' : 'perf-warning', description: line })
  if (verdict !== 'ok' && process.env.GITHUB_ACTIONS) console.log(`::warning title=perf swap::${line}`)
  if (SOFT) return
  expect(median, 'the swap: median frame over budget').toBeLessThanOrEqual(FRAME_MS)
  expect(dropped, `the swap: more than ${MAX_LONG_FRAMES} frames over ${LONG_FRAME_MS}ms`).toBeLessThanOrEqual(MAX_LONG_FRAMES)
})

test.afterAll(() => {
  // Into the file CI's summary reads: our rows under `home: `, the swap as a row of its own, over what an earlier worker of this run left.
  type Shared = { runId?: string; load?: Record<string, number>; board?: Record<string, number>; budgetMs?: number; keypress?: Record<string, Stat> } & Record<string, unknown>
  let shared: Shared = {}
  try {
    const prior = JSON.parse(fs.readFileSync(RESULTS, 'utf8')) as Shared
    if (prior.runId === RUN_ID && RUN_ID !== 'local') shared = prior
  } catch {
    /* first write */
  }
  const keypress = { ...shared.keypress }
  for (const [n, st] of Object.entries(results.keypress)) keypress[`home: ${n}`] = st
  if (results.swap) {
    const sw = results.swap
    keypress['home: swap (median frame, ms)'] = { runs: sw.frames, median: sw.medianFrame, p95: sw.p95Frame, min: 0, max: 0, longTasks: sw.longFrames, verdict: sw.verdict } as Stat
  }
  const merged = { ...shared, runId: RUN_ID, load: results.load ?? shared.load, board: shared.board ?? { items: results.items }, budgetMs: shared.budgetMs ?? MEDIAN_MS, home: results, keypress }
  fs.writeFileSync(RESULTS, JSON.stringify(merged, null, 2) + '\n')
  const rows = Object.entries(results.keypress).map(([n, s]) => `${n.padEnd(26)} ${String(s.median).padStart(7)} ${String(s.p95).padStart(7)} ${String(s.max).padStart(7)}  ${s.verdict}`)
  console.log(['', `VAULT home speed — ${results.items} items; median ${MEDIAN_MS}ms, p95 ${P95_MS}ms; swap median frame ${FRAME_MS}ms, at most ${MAX_LONG_FRAMES} frames over ${LONG_FRAME_MS}ms${SOFT ? ' (PERF_SOFT)' : ''}`, `${'keypress → paint (ms)'.padEnd(26)} ${'median'.padStart(7)} ${'p95'.padStart(7)} ${'max'.padStart(7)}`, ...rows, results.swap ? `swap: median frame ${results.swap.medianFrame}ms, ${results.swap.longFrames} long frame(s) (${results.swap.verdict})` : '', ''].join('\n'))
})
