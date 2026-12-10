import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * Accessibility of the new home at /. axe-core over the faces and the layers
 * that sit on top, then a keyboard-only walk. There is no baseline file: the
 * home starts clean, so any serious or critical violation fails. (The old
 * board's debts, e2e/a11y-baseline.json, belong to /classic/ and stay there.)
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

/*
 * KNOWN DEBT, found by this spec: the frame's stub `+ new folder` button
 * (src/home/Directory.tsx, Task 7) is 22px tall; WCAG 2.2 target-size wants 24.
 * Track A replaces that file. Until the join it is left out of axe, and the
 * test below is marked test.fail so it flips red the moment the real button is
 * tall enough: then delete the exclusion and the test.fail.
 */
const STUB_NEW_FOLDER = '[data-testid="new-folder"]'

type Screen = { name: string; open: (page: Page) => Promise<void> }

const SCREENS: Screen[] = [
  { name: 'board open, directory tucked', open: async () => {} },
  {
    name: 'directory open, board tucked',
    open: async (page) => {
      await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
      await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
    },
  },
  {
    name: 'task card open',
    open: async (page) => {
      await page.evaluate(() => window.__vault!.send({ type: 'open', id: 4 }))
      await expect(page.getByTestId('drawer')).toBeVisible()
    },
  },
  {
    name: 'menu open',
    open: async (page) => {
      await page.evaluate(() => window.__vault!.send({ type: 'menu', menu: { id: 4, x: 400, y: 300 } }))
      await expect(page.getByTestId('menu')).toBeAttached() // an empty stub has no size until Track C fills it
    },
  },
]

async function ready(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await expect.poll(() => page.evaluate(() => !!window.__vault)).toBe(true)
  // Let the swap and any entrance settle so colour checks read the resting state.
  await page.waitForTimeout(800)
}

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test.describe('axe: no serious or critical violations at /', () => {
  for (const screen of SCREENS) {
    test(screen.name, async ({ page }, info) => {
      await ready(page)
      await screen.open(page)
      await page.waitForTimeout(800)
      const results = await new AxeBuilder({ page }).withTags(TAGS).exclude(STUB_NEW_FOLDER).analyze()
      const bad = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}) ${n.target.map(String).join(' >> ')}\n    ${v.help}\n    ${n.failureSummary?.split('\n').join('\n    ') ?? ''}`))
      info.annotations.push({ type: 'a11y', description: `${screen.name}: ${bad.length} serious/critical node(s)` })
      expect(bad, `Accessibility violations on "${screen.name}":\n  ${bad.join('\n  ')}`).toEqual([])
    })
  }
})

test('the + new folder button is at least 24px tall (WCAG 2.2 target size)', async ({ page }) => {
  test.fail(true, 'the Task 7 stub is 22px tall; Track A fixes it. When this test starts failing as "unexpectedly passed", remove STUB_NEW_FOLDER and this test.fail')
  await ready(page)
  // The directory must be open: tucked, its first column is 0px wide and there is no box to measure.
  await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
  await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
  await page.waitForTimeout(800)
  const box = await page.getByTestId('new-folder').boundingBox()
  expect(box, 'the + new folder button has no box').not.toBeNull()
  expect(box!.height).toBeGreaterThanOrEqual(24)
})

test.describe('keyboard only', () => {
  const REGIONS = [
    ['spine', '[data-testid="spine"]'],
    ['directory', '[data-testid="dir"]'],
    ['board', '[data-testid="board"]'],
    ['prompt', '.prompt'],
  ] as const

  /** Tab through the whole page once and say which regions took focus. */
  async function walk(page: Page): Promise<Set<string>> {
    const seen = new Set<string>()
    await page.locator('body').click({ position: { x: 1, y: 1 } })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    for (let i = 0; i < 400; i++) {
      await page.keyboard.press('Tab')
      const region = await page.evaluate((regions) => {
        const el = document.activeElement
        if (!el || el === document.body) return 'none'
        return regions.find(([, sel]) => el.closest(sel))?.[0] ?? 'other'
      }, REGIONS as unknown as Array<[string, string]>)
      seen.add(region)
      if (seen.has('prompt')) break // the prompt line is last in the tab order
    }
    return seen
  }

  for (const face of ['board', 'tree'] as const) {
    test(`Tab reaches the spine, the directory, the board and the prompt (${face} open)`, async ({ page }) => {
      await ready(page)
      await page.evaluate((f) => window.__vault!.send({ type: 'face', face: f }), face)
      await expect(page.getByTestId('home')).toHaveAttribute('data-face', face)
      await page.waitForTimeout(800)
      const seen = await walk(page)
      expect([...seen]).toEqual(expect.arrayContaining(['spine', 'directory', 'prompt']))
      // The board must take Tab as soon as it holds anything focusable (its ground when tucked, its cards when open).
      const focusable = await page.locator('[data-testid="board"]').evaluate((b) => [...b.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex]')].some((e) => e.tabIndex >= 0 && e.offsetParent !== null))
      if (focusable) expect([...seen]).toContain('board')
      else test.info().annotations.push({ type: 'note', description: `board has nothing focusable with the ${face} side open yet` })
    })
  }

  test('every spine button has a name', async ({ page }) => {
    await ready(page)
    const names = await page.locator('[data-testid="spine"]').evaluate((nav) =>
      [...nav.querySelectorAll<HTMLElement>('button, a')].map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim()),
    )
    expect(names.length).toBeGreaterThanOrEqual(7)
    for (const n of names) expect(n.length, `a spine button has no name: ${JSON.stringify(names)}`).toBeGreaterThan(0)
    // The same through the accessibility tree, as a screen reader gets it.
    for (const n of names) await expect(page.getByRole('navigation').getByRole(n === 'Open the old board' ? 'link' : 'button', { name: n, exact: true })).toHaveCount(1)
  })

  test('a focused control shows a visible focus ring', async ({ page }) => {
    await ready(page)
    await page.getByRole('button', { name: 'Find', exact: true }).focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle)
    expect(outline).not.toBe('none')
  })
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })
  test('the swap is instant', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
    const dir = page.getByTestId('dir')
    // No transition to wait for: the width is final on the next frames.
    await page.waitForTimeout(100)
    const w = (await dir.boundingBox())!.width
    expect(w).toBeGreaterThan(900)
    const dur = await dir.evaluate((e) => getComputedStyle(e).transitionDuration)
    expect(dur.split(',').every((d) => parseFloat(d) === 0)).toBe(true)
  })
})
