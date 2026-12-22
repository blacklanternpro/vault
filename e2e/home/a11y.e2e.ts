import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'
import type { Doc } from '../../src/model/types'

/*
 * Accessibility of the new home at /. axe-core over the faces and the layers
 * that sit on top, then a keyboard-only walk. There is no baseline file: the
 * home starts clean, so any serious or critical violation fails.
 */

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

type Screen = { name: string; doc?: () => Doc; open: (page: Page) => Promise<void> }

/** A task card with every part filled: description, next, left off, due, start, links, a prompt, ticked and open lines. */
function full(): Doc {
  const doc = sample()
  Object.assign(doc.nodes.find((n) => n.id === 4)!, {
    body: 'The map of every Harbour site, redrawn as one line.',
    next: 'redraw the hero',
    leftOff: 'the legend reads wrong at 1280',
    start: '2026-01-01',
    urgent: true,
    links: [
      { url: 'https://example.com/figma', label: 'figma' },
      { url: 'https://example.com/repo', label: 'repo' },
    ],
    prompt: 'Read the brief, then draw the map.',
  })
  return doc
}

/** Reports left in this browser's inbox, one for NETWORK MAP and one for no task; the nth line's sheet open. */
const report = (nth: number) => async (page: Page) => {
  await page.evaluate(() => {
    const at = Date.now() - 7_300_000
    localStorage.setItem('vault:inbox', JSON.stringify([{ at, taskId: 4, text: '- [x] motion pass\n- [ ] QA pass\nran it twice' }, { at: at + 1, text: 'Nothing was changed.' }]))
    window.dispatchEvent(new Event('vault:inbox'))
  })
  await page.keyboard.press('i')
  await page.locator('[data-inbox="report"] [data-part="name"]').nth(nth).click()
  await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'report')
}

const SCREENS: Screen[] = [
  { name: 'a waiting report on its task', open: report(0) },
  { name: 'a waiting report with no task', open: report(1) },
  {
    name: 'a note read in full, more of them behind it',
    doc: () => ({ ...sample(), notes: Array.from({ length: 7 }, (_, i) => ({ id: `n${i}`, date: '', text: `call petra ${i}\nabout the kiln`, node: 14 })) }),
    open: async (page) => {
      await page.keyboard.press('i')
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'note')
    },
  },
  { name: 'board open, directory tucked', open: async () => {} },
  {
    name: 'directory open, board tucked',
    open: async (page) => {
      await page.getByRole('button', { name: 'Open the directory' }).click({ position: { x: 150, y: 820 } })
      await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
    },
  },
  {
    name: 'task card open (every part filled)',
    doc: full,
    open: async (page) => {
      await page.getByTestId('card-4').click()
      await expect(page.getByTestId('drawer')).toBeVisible()
      await expect(page.getByTestId('drawer-body')).toHaveValue(/Harbour/)
    },
  },
  {
    name: 'task card open over the tucked board',
    doc: full,
    open: async (page) => {
      await page.getByRole('button', { name: 'Open the directory' }).click({ position: { x: 150, y: 820 } })
      await expect(page.getByTestId('home')).toHaveAttribute('data-face', 'tree')
      await page.getByTestId('row-4').locator('[data-part="name"]').click()
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('drawer')).toBeVisible()
    },
  },
  {
    name: 'right-click menu open',
    open: async (page) => {
      await page.getByTestId('card-4').click({ button: 'right' })
      await expect(page.getByTestId('menu')).toBeVisible()
      await expect(page.getByRole('menuitem').first()).toBeFocused()
    },
  },
  {
    name: 'timesheet open',
    doc: () => {
      const d = sample()
      d.nodes.find((n) => n.id === 4)!.spent = 3720
      d.events.push({ at: Date.now(), kind: 'note', node: 4, text: 'session 1h 02m' })
      return d
    },
    open: async (page) => {
      await page.keyboard.press('Shift+T')
      await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'time')
    },
  },
  {
    name: 'review open',
    doc: () => {
      const d = sample()
      d.nodes.find((n) => n.id === 14)!.touched = Date.now() - 9 * 86_400_000
      d.nodes.find((n) => n.id === 10)!.touched = Date.now() - 40 * 86_400_000
      return d
    },
    open: async (page) => {
      await page.keyboard.press('Shift+W')
      await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'review')
    },
  },
  {
    name: 'report sheet open',
    open: async (page) => {
      await page.getByTestId('card-4').click()
      await page.getByRole('button', { name: 'paste report' }).click()
      await page.getByTestId('report-input').fill('- [x] motion pass\n- [ ] QA pass')
      await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'report')
      await expect(page.getByTestId('report-plan')).toContainText('tick motion pass')
    },
  },
  {
    name: 'keys sheet open',
    open: async (page) => {
      await page.locator('body').press('?')
      await expect(page.getByTestId('menu')).toBeVisible()
    },
  },
  {
    name: 'move picker open',
    open: async (page) => {
      await page.getByTestId('row-14').locator('[data-part="name"]').click()
      await page.keyboard.press('m')
      await expect(page.getByTestId('picker')).toBeVisible()
    },
  },
  {
    name: 'settings sheet open',
    open: async (page) => {
      await page.getByTestId('cog').click()
      await expect(page.getByTestId('sheet')).toBeVisible()
    },
  },
  {
    name: 'snapshots sheet open',
    open: async (page) => {
      await page.keyboard.press('Shift+S')
      await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'snapshots')
    },
  },
  {
    name: 'wire sheet open',
    open: async (page) => {
      await page.keyboard.press('w')
      await expect(page.getByTestId('sheet')).toHaveAttribute('data-sheet', 'wire')
      await expect(page.getByRole('switch', { name: 'Sync with the PC helper' })).toBeFocused()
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

test.describe('axe: no serious or critical violations at /', () => {
  for (const screen of SCREENS) {
    test(screen.name, async ({ page, context }, info) => {
      // Each screen plants its own board (the full task card asks for one); the rest the sample.
      await plant(context, (screen.doc ?? sample)())
      await ready(page)
      await screen.open(page)
      await page.waitForTimeout(800)
      const results = await new AxeBuilder({ page }).withTags(TAGS).analyze()
      const bad = results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}) ${n.target.map(String).join(' >> ')}\n    ${v.help}\n    ${n.failureSummary?.split('\n').join('\n    ') ?? ''}`))
      info.annotations.push({ type: 'a11y', description: `${screen.name}: ${bad.length} serious/critical node(s)` })
      expect(bad, `Accessibility violations on "${screen.name}":\n  ${bad.join('\n  ')}`).toEqual([])
    })
  }
})

test('the + new folder button is at least 24px tall (WCAG 2.2 target size)', async ({ page, context }) => {
  await plant(context, sample())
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
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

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
      if (REGIONS.every(([r]) => seen.has(r))) break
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
      expect([...seen]).toEqual(expect.arrayContaining(['spine', 'directory', 'board', 'prompt']))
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
    for (const n of names) await expect(page.getByRole('navigation').getByRole('button', { name: n, exact: true })).toHaveCount(1)
  })

  test('a focused control shows the home ring: 2px #0b5fe0, offset 2px; on the board\'s picture it is white', async ({ page }) => {
    await ready(page)
    await page.getByRole('button', { name: 'Find', exact: true }).focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    for (const target of ['Find', 'card']) {
      if (target === 'card') {
        await page.getByTestId('card-4').focus()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
      }
      const ring = await page.evaluate(() => {
        const s = getComputedStyle(document.activeElement!)
        return `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`
      })
      expect(ring, target).toBe(target === 'card' ? 'solid 2px rgb(255, 255, 255) 2px' : 'solid 2px rgb(11, 95, 224) 2px')
    }
  })

  test('a tick box is named by its subtask, and aria-checked carries the state', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
    const done = page.getByTestId('row-5').getByRole('checkbox', { name: 'wireframes', exact: true })
    await expect(done).toHaveAttribute('aria-checked', 'true')
    await expect(done).toHaveText('[x]')
    await expect(page.getByTestId('row-7').getByRole('checkbox', { name: 'hi-fi mockups', exact: true })).toHaveCount(0) // loose: a card, no box
    await expect(page.getByTestId('row-8').getByRole('checkbox', { name: 'motion pass', exact: true })).toHaveAttribute('aria-checked', 'false')
    await page.evaluate(() => window.__vault!.send({ type: 'open', id: 4 }))
    await expect(page.getByTestId('drawer').getByRole('checkbox', { name: 'motion pass', exact: true })).toHaveAttribute('aria-checked', 'false')
    // In the card the tick is a drawn box: no glyph to read out, the state is all in aria-checked.
    await expect(page.getByTestId('drawer').getByRole('checkbox', { name: 'wireframes', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('drawer').getByRole('checkbox', { name: 'wireframes', exact: true })).toHaveText('')
  })
})

test.describe('keyboard only, with a cursor set', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

  const REGIONS = [
    ['spine', '[data-testid="spine"]'],
    ['directory', '[data-testid="dir"]'],
    ['board', '[data-testid="board"]'],
    ['prompt', '.prompt'],
  ] as const

  for (const face of ['board', 'tree'] as const) {
    test(`Tab walks every region and changes nothing (${face} open)`, async ({ page }) => {
      await ready(page)
      await page.evaluate((f) => window.__vault!.send({ type: 'face', face: f }), face)
      // The first task of its folder: Tab in the directory would indent the cursor row, and this one cannot go in.
      await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 4 }))
      await page.waitForTimeout(800)
      const before = await page.evaluate(() => localStorage.getItem('vault:doc'))
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      const seen = new Set<string>()
      for (let i = 0; i < 400 && !REGIONS.every(([r]) => seen.has(r)); i++) {
        await page.keyboard.press('Tab')
        seen.add(
          await page.evaluate((regions) => {
            const el = document.activeElement
            return !el || el === document.body ? 'none' : (regions.find(([, sel]) => el.closest(sel))?.[0] ?? 'other')
          }, REGIONS as unknown as Array<[string, string]>),
        )
      }
      expect([...seen]).toEqual(expect.arrayContaining(['spine', 'directory', 'board', 'prompt']))
      // Tab moved focus only: nothing changed on the way.
      await settled(page)
      expect(await page.evaluate(() => localStorage.getItem('vault:doc'))).toBe(before)
    })
  }

  test('with the directory open and the cursor on a task that could go in, Tab outside the directory only moves focus', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => window.__vault!.send({ type: 'face', face: 'tree' }))
    await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 14 }))
    const before = await page.evaluate(() => localStorage.getItem('vault:doc'))
    await page.getByRole('button', { name: 'Find', exact: true }).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('button', { name: 'Go to the inbox', exact: true })).toBeFocused()
    await settled(page)
    expect(await page.evaluate(() => localStorage.getItem('vault:doc'))).toBe(before)
  })

  test('Enter on a spine button presses it', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => window.__vault!.send({ type: 'cursor', id: 14 }))
    await page.getByRole('button', { name: 'Find', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('prompt-input')).toBeFocused()
    await expect(page.getByTestId('drawer')).toHaveCount(0)
  })

  test('Enter on a link in the task card follows it', async ({ page, context }) => {
    await context.route('https://example.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>ok</title>' }))
    await ready(page)
    await page.evaluate(() => window.__vault!.exec('link NETWORK https://example.com/spec spec'))
    await page.evaluate(() => window.__vault!.send({ type: 'open', id: 4 }))
    const link = page.getByTestId('drawer').getByRole('link', { name: 'spec' })
    await link.focus()
    const opened = context.waitForEvent('page')
    await page.keyboard.press('Enter')
    expect((await opened).url()).toBe('https://example.com/spec')
  })
})

/**
 * Everything that would move: elements with a running/declared animation or
 * a transition with a non-zero duration. Returned as a short selector
 * (tag#id.class.class) so a failure can name it.
 */
async function moving(page: Page): Promise<Array<{ selector: string; property: 'animation' | 'transition'; value: string }>> {
  return page.evaluate(() => {
    const nonzero = (list: string) => list.split(',').some((d) => parseFloat(d) > 0)
    const name = (el: Element) => {
      const tid = el.getAttribute('data-testid')
      const cls = [...el.classList].filter((c) => !/^is-|^has-/.test(c)).slice(0, 3)
      return `${el.tagName.toLowerCase()}${tid ? `[data-testid=${tid.replace(/-\d+$/, '-N')}]` : ''}${cls.map((c) => `.${c}`).join('')}`
    }
    const seen = new Map<string, { selector: string; property: 'animation' | 'transition'; value: string }>()
    const all = [document.documentElement, ...document.querySelectorAll('body *')]
    for (const el of all) {
      for (const pseudo of [null, '::before', '::after'] as const) {
        const cs = getComputedStyle(el, pseudo)
        if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue
        const sel = name(el) + (pseudo ?? '')
        if (cs.animationName !== 'none' && nonzero(cs.animationDuration)) {
          const k = `${sel}|animation`
          if (!seen.has(k)) seen.set(k, { selector: sel, property: 'animation', value: `${cs.animationName} ${cs.animationDuration}` })
        }
        if (cs.transitionProperty !== 'none' && nonzero(cs.transitionDuration)) {
          const k = `${sel}|transition`
          if (!seen.has(k)) seen.set(k, { selector: sel, property: 'transition', value: `${cs.transitionProperty} ${cs.transitionDuration}` })
        }
      }
    }
    // Web Animations started from script (they skip the stylesheet's reduced-motion rule).
    for (const a of document.getAnimations()) {
      const t = a.effect?.getComputedTiming()
      const target = (a.effect as KeyframeEffect | null)?.target
      if (!t || !target || !(Number(t.duration) > 0) || a.playState === 'finished') continue
      const sel = name(target) + ((a.effect as KeyframeEffect).pseudoElement ?? '')
      const k = `${sel}|animation`
      if (!seen.has(k)) seen.set(k, { selector: sel, property: 'animation', value: `web animation ${t.duration}ms` })
    }
    return [...seen.values()]
  })
}

test.describe('reduced motion', () => {
  test.beforeEach(async ({ context }) => {
    await plant(context, sample())
  })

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

  test('nothing moves as a card changes lane', async ({ page }) => {
    await ready(page)
    await page.evaluate(() => window.__vault!.run('set-active', { id: 14 }))
    expect(await moving(page)).toEqual([])
    await expect(page.getByTestId('lane-active').getByTestId('card-14')).toBeVisible()
  })
})

test.describe('reduced motion, screen by screen', () => {
  test.use({ reducedMotion: 'reduce' })
  for (const screen of SCREENS.filter((x) => /^(board open|directory open|task card open \(|right-click|settings)/.test(x.name))) {
    test(`nothing moves: ${screen.name}`, async ({ page, context }) => {
      await plant(context, (screen.doc ?? sample)())
      await ready(page)
      await screen.open(page)
      expect(await moving(page)).toEqual([])
    })
  }
})
