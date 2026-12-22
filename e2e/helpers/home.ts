import { expect, type BrowserContext, type Page } from '@playwright/test'
import type { Doc, Node } from '../../src/model/types'

/*
 * The test board: three folders and their tasks.
 *
 * Ids (stable, every spec may rely on them):
 *   folders   harbour 1 · ledger 2 · vault 3
 *   harbour   NETWORK MAP 4 (active, due in 3 days, tonight; subtasks 5–9, 5 and 6 ticked,
 *                            7 `hi-fi mockups` pulled loose into r&d)
 *             redraw the hero 10 (pending, by: 'claude'; subtasks 11–13)
 *             NAV RESTRUCTURE 14 (pending, due 2 days ago: the late one)
 *             SALES DECK 15 (r&d, due in 2 days, tonight; subtasks 16–19, 16 ticked)
 *   ledger    TENANT PORTAL 20 (active, due in 9 days; subtasks 21–23, 21 ticked)
 *             LEDGER IMPORT 24 (pending)
 *   vault     THE NEW HOME 25 (r&d; subtasks 26–30, 26 27 29 ticked)
 *             PHONE APP 31 (pending)
 * Dates are relative to the day the spec runs, so "late" stays late.
 */

const pad = (n: number) => String(n).padStart(2, '0')
/** Local ISO date `days` from today. */
function inDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function sample(): Doc {
  const nodes: Node[] = []
  const folder = (id: number, title: string) => nodes.push({ id, title, status: 'none', parent: null })
  const task = (id: number, parent: number, title: string, status: Node['status'], more: Partial<Node> = {}) =>
    nodes.push({ id, title, status, parent, ...more })
  const subs = (parent: number, first: number, list: Array<[string, boolean]>) =>
    list.forEach(([title, done], i) => task(first + i, parent, title, done ? 'done' : 'pending'))

  folder(1, 'harbour')
  task(4, 1, 'NETWORK MAP', 'active', { due: inDays(3), tonight: true })
  subs(4, 5, [
    ['wireframes', true],
    ['information hierarchy', true],
    ['hi-fi mockups', false],
    ['motion pass', false],
    ['handover notes', false],
  ])
  // The loose one: a subtask pulled out onto the board, in r&d.
  Object.assign(nodes.find((n) => n.id === 7)!, { status: 'rnd', loose: true })
  task(10, 1, 'redraw the hero', 'pending', { by: 'claude' })
  subs(10, 11, [
    ['new headline', false],
    ['swap the photo', false],
    ['check on mobile', false],
  ])
  task(14, 1, 'NAV RESTRUCTURE', 'pending', { due: inDays(-2) })
  task(15, 1, 'SALES DECK', 'rnd', { due: inDays(2), tonight: true })
  subs(15, 16, [
    ['outline', true],
    ['pricing slide', false],
    ['case study', false],
    ['close', false],
  ])

  folder(2, 'ledger')
  task(20, 2, 'TENANT PORTAL', 'active', { due: inDays(9) })
  subs(20, 21, [
    ['tenant login', true],
    ['rent ledger view', false],
    ['repair requests', false],
  ])
  task(24, 2, 'LEDGER IMPORT', 'pending')

  folder(3, 'vault')
  task(25, 3, 'THE NEW HOME', 'rnd')
  subs(25, 26, [
    ['icon spine', true],
    ['directory nest', true],
    ['card canvas', false],
    ['the swap', true],
    ['night', false],
  ])
  task(31, 3, 'PHONE APP', 'pending')

  return { nodes, notes: [], events: [] }
}

/**
 * Before the page's first script: a clean slate, `doc` saved as VAULT saves it,
 * and the test hook on (`window.__vault`). Only on the tab's first load, so a
 * reload reads back what the page saved.
 */
export async function plant(ctx: BrowserContext, doc: Doc): Promise<void> {
  await ctx.addInitScript(
    ({ body }) => {
      if (sessionStorage.getItem('e2e:planted')) return
      sessionStorage.setItem('e2e:planted', '1')
      localStorage.clear()
      localStorage.setItem('vault:doc', body)
      localStorage.setItem('vault:test', '1')
    },
    { body: JSON.stringify({ app: 'vault', version: 1, savedAt: Date.now(), doc }) },
  )
}

/** Waits out the moment between a change and its save (useVault's SAVE_AFTER_MS), so what is read from the disk next is all there. */
export const settled = (page: Page): Promise<void> => page.waitForTimeout(250)

/**
 * The browser has let go of a drag. It ends one a moment after the drop, and drops every
 * press until then before the page hears of it: a hand is never that quick, a test is.
 */
export async function letGo(page: Page): Promise<void> {
  await expect(page.locator('[data-dragging]')).toHaveCount(0)
}

/** The home's test hook (on while localStorage vault:test is 1; `plant` sets it). */
type VaultHook = {
  exec: (line: string) => void
  send: (e: { type: string; [k: string]: unknown }) => void
  run: (id: string, target?: Record<string, unknown>) => void
  setHover: (id: number | null) => void
}
declare global {
  interface Window {
    __vault?: VaultHook
  }
}
