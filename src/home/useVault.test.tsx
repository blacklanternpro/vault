// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readBridgeBase, writeBridgeBase, writeBridgeSettings } from '../model/bridge'
import { DOC_SCHEMA, addNode, byId, sanitizeDoc, updateNode } from '../model/doc'
import { merge, sameDoc } from '../model/merge'
import { DOC_KEY, envelope, listBackups, load, snapshot } from '../model/store'
import type { Doc } from '../model/types'
import { Drawer } from './Drawer'
import { VaultContext, useVaultSession, type Vault } from './useVault'

/*
 * The home's session as a whole, with the other writers played by hand:
 * another tab (localStorage and the storage event it causes, which comes
 * later, never at once) and the PC helper (behind `fetch`). What is on trial
 * is that nothing typed is lost or lands on another task.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const URL_ = 'http://localhost:7331'
let root: Root | null = null
let vault: Vault

const board = (): Doc =>
  sanitizeDoc({
    nodes: [
      { id: 1, title: 'KILN', status: 'none', parent: null },
      { id: 2, title: 'site', status: 'pending', parent: 1 },
      { id: 3, title: 'deck', status: 'rnd', parent: 1 },
    ],
    notes: [],
    events: [],
  })

function Home() {
  vault = useVaultSession()
  return (
    <VaultContext.Provider value={vault}>
      <Drawer />
    </VaultContext.Provider>
  )
}

async function open(doc: Doc = board()) {
  localStorage.setItem(DOC_KEY, envelope(doc))
  const el = document.body.appendChild(document.createElement('div'))
  root = createRoot(el)
  await act(async () => root!.render(<Home />))
}

/** The other tab saves `doc`; the event this tab will get for it is returned, to be told when it arrives. */
function otherTab(doc: Doc) {
  const oldValue = localStorage.getItem(DOC_KEY)
  const newValue = envelope(doc)
  localStorage.setItem(DOC_KEY, newValue)
  return () => act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: DOC_KEY, oldValue, newValue })))
}

const titles = (d: Doc) => d.nodes.map((n) => n.title)
const onDisk = () => load().doc
const exec = (line: string) => act(async () => vault.exec(line))
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))

beforeEach(() => {
  localStorage.clear()
  Object.defineProperty(navigator, 'webdriver', { configurable: true, value: true })
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('two tabs writing at the same moment', () => {
  it('an edit saved over the other tab’s, before word of it came, keeps both', async () => {
    await open()
    const arrives = otherTab(updateNode(board(), 3, { title: 'deck (other tab)' }))
    await exec('rename kiln/site "site (this tab)"')
    await arrives()
    expect(titles(vault.doc)).toEqual(['KILN', 'site (this tab)', 'deck (other tab)'])
    expect(sameDoc(onDisk(), vault.doc)).toBe(true)
  })

  it('two new rows under one id are two rows', async () => {
    await open()
    const arrives = otherTab(addNode(board(), { parent: 1, title: 'theirs' }).doc)
    await act(async () => vault.run('new-task', { parent: 1, text: 'ours' }))
    await arrives()
    expect(titles(vault.doc)).toEqual(expect.arrayContaining(['theirs', 'ours']))
    expect(new Set(vault.doc.nodes.map((n) => n.id)).size).toBe(5)
    expect(sameDoc(onDisk(), vault.doc)).toBe(true)
  })

  it('words being typed here stay in their task when the other tab’s merge moved its id', async () => {
    const mine = addNode(board(), { parent: 1, title: 'MINE' })
    await open(mine.doc)
    await act(async () => vault.send({ type: 'open', id: mine.id }))
    const field = document.querySelector<HTMLTextAreaElement>('[data-testid="drawer-body"]')!
    await act(async () => {
      field.focus()
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'my words')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await otherTab(merge(board(), mine.doc, addNode(board(), { parent: 1, title: 'AGENT' }).doc).doc)()
    await act(async () => field.blur())
    expect(vault.doc.nodes.map((n) => [n.title, n.body])).toEqual(expect.arrayContaining([['AGENT', undefined], ['MINE', 'my words']]))
  })

  it('both changed one field: this one stands, theirs is in snapshots', async () => {
    await open()
    const arrives = otherTab(updateNode(board(), 3, { body: 'their words' }))
    await act(async () => vault.run('set-body', { id: 3, text: 'our words' }))
    await arrives()
    expect(byId(vault.doc, 3)?.body).toBe('our words')
    expect(listBackups().some((b) => byId(b.doc, 3)?.body === 'their words')).toBe(true)
  })

  it('an edit the browser refused to save is not dropped for the other tab’s board', async () => {
    await open()
    const real = Storage.prototype.setItem
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === DOC_KEY) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, k, v)
    })
    await exec('rename kiln/site "site (unsaved)"')
    full.mockRestore()
    await otherTab(updateNode(board(), 3, { title: 'deck (other tab)' }))()
    expect(titles(vault.doc)).toEqual(['KILN', 'site (unsaved)', 'deck (other tab)'])
    expect(sameDoc(onDisk(), vault.doc)).toBe(true)
  })

  it('a page brought back by the Back button reads what was saved while it was away', async () => {
    await open()
    otherTab(updateNode(board(), 3, { title: 'edited elsewhere' }))
    await act(async () => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
    await exec('rename kiln/site "site 2"')
    await wait(300) // the save comes a moment after the change
    expect(titles(onDisk())).toEqual(['KILN', 'site 2', 'edited elsewhere'])
  })
})

describe('saving, a moment after the change', () => {
  const hide = (state: 'hidden' | 'visible') => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  afterEach(() => hide('visible'))

  it.each([
    ['closes', () => window.dispatchEvent(new Event('pagehide'))],
    ['is hidden', () => (hide('hidden'), document.dispatchEvent(new Event('visibilitychange')))],
  ])('an edit made 10 ms before the page %s is on disk', async (_, leave) => {
    await open()
    await exec('rename kiln/site "just in time"')
    await wait(10)
    act(() => void leave())
    expect(titles(onDisk())).toContain('just in time')
  })

  it('a run of edits is one save, within 300 ms of the first', async () => {
    await open()
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    for (const name of ['a', 'b', 'c']) await act(async () => vault.run('rename', { id: 2, text: name }))
    await wait(300)
    expect(titles(onDisk())).toContain('c')
    expect(writes.mock.calls.filter(([k]) => k === DOC_KEY)).toHaveLength(1)
  })

  it('edits that keep coming do not put the save off', async () => {
    await open()
    await act(async () => vault.run('rename', { id: 2, text: 'first' }))
    for (let i = 0; i < 6; i++) {
      await wait(50)
      await act(async () => vault.run('rename', { id: 3, text: `deck ${i}` }))
    }
    expect(titles(onDisk())).toContain('first')
  })

  it('a change that arrives in a hidden page is saved at once: its timers may not run', async () => {
    await open()
    hide('hidden')
    await act(async () => vault.run('rename', { id: 2, text: 'while hidden' }))
    expect(titles(onDisk())).toContain('while hidden')
  })

  it('the first save of a board never saved is not put off', async () => {
    const el = document.body.appendChild(document.createElement('div'))
    root = createRoot(el)
    await act(async () => root!.render(<Home />))
    await wait(300)
    expect(localStorage.getItem(DOC_KEY)).toBeNull()
    await act(async () => vault.run('new-folder', { text: 'mine now' }))
    expect(titles(onDisk())).toContain('mine now')
  })

  it('a board exported or replaced is on disk first', async () => {
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    await open()
    await act(async () => vault.run('rename', { id: 2, text: 'in the file' }))
    await act(async () => vault.run('export-file'))
    expect(titles(onDisk())).toContain('in the file')
    await act(async () => vault.run('rename', { id: 2, text: 'going' }))
    await act(async () => vault.run('import-file', { text: envelope(updateNode(board(), 2, { title: 'imported' })), name: 'b.json' }))
    expect(titles(onDisk())).toContain('going')
    await wait(300)
    expect(titles(onDisk())).toContain('imported')
  })

  it('a clock is started or stopped only once the board it is on is on disk', async () => {
    await open()
    const writes = vi.spyOn(Storage.prototype, 'setItem')
    await act(async () => vault.run('rename', { id: 2, text: 'clocked' }))
    await act(async () => vault.run('clock', { id: 2 }))
    expect(titles(onDisk())).toContain('clocked')
    const keys = writes.mock.calls.map(([k]) => k)
    expect(keys.indexOf(DOC_KEY)).toBeGreaterThanOrEqual(0)
    expect(keys.indexOf(DOC_KEY)).toBeLessThan(keys.indexOf('vault:session'))
  })

  it('moving about turns no board to text', async () => {
    await open()
    const text = vi.spyOn(JSON, 'stringify')
    await act(async () => vault.send({ type: 'cursor', id: 3, zone: 'tree' }))
    await wait(300)
    expect(text.mock.calls.filter(([v]) => v && typeof v === 'object' && ('nodes' in v || 'doc' in v))).toEqual([])
  })

  it('an edit not saved yet, when the other tab puts two others together, keeps all three', async () => {
    // Saved here; saved over by the other tab before it had word of it; edited again here; then the other tab's merge comes.
    await open()
    const e1 = updateNode(board(), 2, { title: 'site (here)' })
    const e2 = updateNode(board(), 3, { title: 'deck (there)' })
    await act(async () => vault.run('rename', { id: 2, text: 'site (here)' }))
    act(() => void window.dispatchEvent(new Event('pagehide')))
    const over = otherTab(e2)
    const merged = otherTab(merge(board(), e2, e1).doc)
    await act(async () => vault.run('rename', { id: 1, text: 'KILN 2' }))
    await over()
    await merged()
    expect(titles(vault.doc)).toEqual(['KILN 2', 'site (here)', 'deck (there)'])
    expect(sameDoc(onDisk(), vault.doc)).toBe(true)
  })
})

describe('the page closed with words still being typed', () => {
  it.each(['body', 'next', 'leftoff'])('%s is saved, once', async (name) => {
    await open()
    await act(async () => vault.send({ type: 'open', id: 2 }))
    const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-testid="drawer-${name}"]`)!
    await act(async () => {
      field.focus()
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, 'typed words')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    const { body, next, leftOff } = byId(onDisk(), 2)!
    expect([body, next, leftOff].filter(Boolean)).toEqual(['typed words'])
    // The page stayed after all: leaving the field is not another edit.
    const saved = vault.doc
    await act(async () => field.blur())
    expect(vault.doc).toBe(saved)
  })
})

describe('the helper', () => {
  /** A helper holding `doc` at `rev`, agreed on `agreed` at rev 1 with this browser. */
  function helper(doc: Doc, agreed: Doc) {
    writeBridgeSettings({ enabled: true, url: URL_, token: 'tok' })
    writeBridgeBase(URL_, { rev: 1, doc: agreed })
    const s = { doc, rev: 2, up: true, hold: null as Promise<void> | null }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const path = new URL(String(input)).pathname
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
      if (!s.up) throw new TypeError('Failed to fetch')
      if (path === '/health') return json(200, { app: 'vault-agent', version: 1, schema: DOC_SCHEMA, authorized: true })
      if (path === '/inbox') return json(200, { inbox: [] })
      if (init?.method !== 'PUT') {
        await s.hold
        return json(200, { app: 'vault', version: 1, savedAt: 1, rev: s.rev, doc: s.doc })
      }
      const body = JSON.parse(String(init.body)) as { base: number; doc: Doc }
      if (body.base !== s.rev) return json(409, { app: 'vault', version: 1, savedAt: 1, rev: s.rev, doc: s.doc })
      s.doc = sanitizeDoc(body.doc)
      s.rev += 1
      return json(200, { ok: true, savedAt: 2, rev: s.rev })
    })
    return s
  }
  const until = async (check: () => boolean) => {
    for (let i = 0; i < 150 && !check(); i++) await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
    expect(check()).toBe(true)
  }

  it('words being typed in a task whose id moves stay in that task', async () => {
    const mine = addNode(board(), { parent: 1, title: 'MINE' })
    const agent = helper(addNode(board(), { parent: 1, title: 'AGENT' }).doc, board())
    let go = () => {}
    agent.hold = new Promise((r) => (go = r))
    await open(mine.doc)
    await act(async () => vault.send({ type: 'marks', ids: [mine.id] }))
    await act(async () => vault.send({ type: 'open', id: mine.id }))
    const field = () => document.querySelector<HTMLTextAreaElement>('[data-testid="drawer-body"]')!
    await act(async () => {
      field().focus()
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), 'my long description')
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
    go()
    await until(() => titles(vault.doc).includes('AGENT'))
    const now = vault.doc.nodes.find((n) => n.title === 'MINE')!
    expect(now.id).not.toBe(mine.id)
    expect(vault.ui).toMatchObject({ open: now.id, marks: [now.id] })
    // Still being typed, where it was; saved when the field is left.
    expect(field().value).toBe('my long description')
    await act(async () => vault.send({ type: 'open', id: null }))
    expect(vault.doc.nodes.find((n) => n.title === 'AGENT')?.body).toBeUndefined()
    expect(vault.doc.nodes.find((n) => n.title === 'MINE')?.body).toBe('my long description')
  })

  it('what was agreed is never remembered ahead of the board on disk', async () => {
    // The board cannot be written; the helper's copy is taken. After a reload the old board must not go out as an edit over it.
    helper(addNode(board(), { parent: 1, title: 'AGENT' }).doc, board())
    localStorage.setItem(DOC_KEY, envelope(board()))
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k === DOC_KEY && localStorage.getItem(DOC_KEY)) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, k, v)
    })
    const el = document.body.appendChild(document.createElement('div'))
    root = createRoot(el)
    await act(async () => root!.render(<Home />))
    await until(() => titles(vault.doc).includes('AGENT'))
    expect(titles(onDisk())).not.toContain('AGENT')
    expect(titles(readBridgeBase(URL_)!.doc)).not.toContain('AGENT')
  })

  it('a base another tab agreed on is not used before that tab’s board has come', async () => {
    const taken = addNode(board(), { parent: 1, title: 'AGENT' }).doc
    const agent = helper(board(), board())
    agent.rev = 1
    let go = () => {}
    agent.hold = new Promise((r) => (go = r))
    await open()
    // The other tab took the helper's copy: its board and its base are stored, word of the board is on its way.
    agent.doc = taken
    agent.rev = 2
    const arrives = otherTab(taken)
    writeBridgeBase(URL_, { rev: 2, doc: taken, at: Date.now() + 1 })
    go()
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
    await arrives()
    expect(titles(agent.doc)).toContain('AGENT')
    expect(titles(vault.doc)).toContain('AGENT')
  })

  it('a snapshot loaded for an unreadable save does not go out over the helper’s newer copy', async () => {
    const newer = addNode(board(), { parent: 1, title: 'SINCE THE SNAPSHOT' }).doc
    snapshot(board(), true)
    const agent = helper(newer, newer)
    localStorage.setItem(DOC_KEY, '{broken')
    const el = document.body.appendChild(document.createElement('div'))
    root = createRoot(el)
    await act(async () => root!.render(<Home />))
    await until(() => vault.wire.status === 'online')
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
    expect(titles(agent.doc)).toContain('SINCE THE SNAPSHOT')
    expect(titles(vault.doc)).toContain('SINCE THE SNAPSHOT')
  })

  it('a wire turned off while a copy is on its way does not count that copy as seen', async () => {
    const agent = helper(addNode(board(), { parent: 1, title: 'AGENT' }).doc, board())
    let go = () => {}
    agent.hold = new Promise((r) => (go = r))
    await open()
    await exec('wire off')
    go()
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))))
    agent.hold = null
    await exec('wire on')
    await until(() => titles(vault.doc).includes('AGENT'))
    expect(titles(agent.doc)).toContain('AGENT')
  })
})
