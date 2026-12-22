import { expect, test, type Page } from '@playwright/test'
import { plant, sample, settled } from '../helpers/home'

/*
 * The home between a phone and a desk, at 1024×768 and 800×900: nothing runs
 * past the edge sideways, and the core actions still work. (The phone itself,
 * 390 wide, is in frame.e2e.ts.) Ids: e2e/helpers/home.ts.
 */

const SIZES = [
  { width: 1024, height: 768 },
  { width: 800, height: 900 },
]

const saved = async (page: Page, id: number) => (await settled(page), page.evaluate((i) => (JSON.parse(localStorage.getItem('vault:doc')!).doc.nodes as Array<{ id: number; status: string }>).find((n) => n.id === i)?.status, id))

/** Elements whose right edge passes the viewport, ignoring ones inside a scroller that clips them. */
async function overflow(page: Page): Promise<{ scrollWidth: number; innerWidth: number; offenders: string[] }> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const offenders: string[] = []
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || r.right <= vw + 1) continue
      // Clipped by a scrolling or hidden-overflow ancestor: not page overflow.
      let clipped = false
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX
        if ((ox === 'auto' || ox === 'scroll' || ox === 'hidden' || ox === 'clip') && p.getBoundingClientRect().right <= vw + 1) {
          clipped = true
          break
        }
      }
      if (clipped) continue
      const tid = el.getAttribute('data-testid')
      offenders.push(`${el.tagName.toLowerCase()}${tid ? `[data-testid=${tid}]` : ''}.${[...el.classList].join('.')} right=${Math.round(r.right)}`)
    }
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, offenders: offenders.slice(0, 10) }
  })
}

async function noSidewaysOverflow(page: Page, where: string) {
  const o = await overflow(page)
  expect(o.scrollWidth, `${where}: the page scrolls sideways (${o.scrollWidth} > ${o.innerWidth}); offenders:\n  ${o.offenders.join('\n  ')}`).toBeLessThanOrEqual(o.innerWidth)
  expect(o.offenders, `${where}: elements stick out past the right edge`).toEqual([])
}

async function inside(page: Page, id: string, width: number) {
  await expect
    .poll(async () => {
      const b = await page.getByTestId(id).boundingBox()
      return !!b && b.x >= -1 && b.x + b.width <= width + 1
    }, `${id} stays inside ${width}px`)
    .toBe(true)
}

for (const size of SIZES) {
  test.describe(`${size.width}×${size.height}`, () => {
    test.use({ viewport: size })
    test.beforeEach(async ({ page, context }) => {
      await plant(context, sample())
      await page.goto('/')
      await expect(page.getByTestId('home')).toBeVisible()
    })

    test('nothing runs past the edge: at rest, the other face, the task card, a sheet, the menu', async ({ page }) => {
      await noSidewaysOverflow(page, 'at rest')
      await page.keyboard.press('v')
      await page.waitForTimeout(800)
      await noSidewaysOverflow(page, 'after v')
      await page.getByTestId('row-14').locator('[data-part="name"]').click()
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('drawer')).toBeVisible()
      await inside(page, 'drawer', size.width)
      await noSidewaysOverflow(page, 'task card open')
      await page.keyboard.press('Escape')
      await expect(page.getByTestId('drawer')).toHaveCount(0)
      await page.keyboard.press(',')
      await inside(page, 'sheet', size.width)
      await noSidewaysOverflow(page, 'sheet open')
      await page.keyboard.press('Escape')
      await page.keyboard.press('?')
      await inside(page, 'menu', size.width)
    })

    test('a key moves a task to another lane and Ctrl+Z puts it back; the prompt line finds and adds', async ({ page }) => {
      await page.getByTestId('row-14').locator('[data-part="name"]').click()
      await page.keyboard.press('3')
      await expect.poll(() => saved(page, 14)).toBe('active')
      await page.keyboard.press('Control+z')
      await expect.poll(() => saved(page, 14)).toBe('pending')

      await page.keyboard.press('/')
      await page.keyboard.type('nav')
      await inside(page, 'prompt-input', size.width)
      await expect(page.getByTestId('row-14')).toBeVisible()
      await expect(page.getByTestId('row-31')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await page.evaluate(() => window.__vault!.exec('touch harbour/NARROW-ONE'))
      await expect.poll(() => saved(page, 32)).toBe('pending')
      await noSidewaysOverflow(page, 'after adding a task')
    })
  })
}
