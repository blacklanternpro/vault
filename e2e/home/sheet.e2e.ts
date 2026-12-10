import { expect, test, type Page } from '@playwright/test'
import { plant, sample } from '../helpers/home'

/*
 * The one slide-in sheet and the settings cog at the foot of the spine. The
 * sheet slides in where the task card does (420px, from the right) and only
 * one of the two is ever open.
 */

const sheet = (page: Page) => page.getByTestId('sheet')
const drawer = (page: Page) => page.getByTestId('drawer')
const card = (page: Page, id: number) => page.getByTestId(`card-${id}`)
const focusInSheet = (page: Page) => page.evaluate(() => !!document.querySelector('[data-testid="sheet"]')?.contains(document.activeElement))

/** The sheet's right edge in the first animation frame it is drawn in. */
const firstFrameRight = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const tick = () => {
          const el = document.querySelector('[data-testid="sheet"]')
          if (el) resolve(el.getBoundingClientRect().right)
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )

test.beforeEach(async ({ context }) => {
  await plant(context, sample())
})

test('the cog opens the sheet where the task card slides in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  const cog = page.getByRole('button', { name: 'Settings' })
  await cog.click()
  await expect(sheet(page)).toHaveAttribute('data-sheet', 'settings')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await expect.poll(async () => (await sheet(page).boundingBox())?.width).toBe(420)
  await expect.poll(async () => {
    const box = await sheet(page).boundingBox()
    return box && box.x + box.width
  }).toBe(1440)
  await expect.poll(() => focusInSheet(page)).toBe(true)

  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(cog).toBeFocused()
})

test('one at a time, and instant under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByTestId('home')).toBeVisible()
  await page.keyboard.press(',')
  expect(await firstFrameRight(page)).toBe(1440)

  await card(page, 14).click()
  await expect(drawer(page)).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)

  await page.getByTestId('cog').click()
  await expect(drawer(page)).toHaveCount(0)
  await expect(sheet(page)).toBeVisible()
})
