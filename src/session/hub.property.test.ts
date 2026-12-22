// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { addNode, byId, highId, logEvent, removeNode, sanitizeDoc, updateNode, withSeq } from '../model/doc'
import type { Agreed } from '../model/sync'
import type { Doc } from '../model/types'
import { createBridgeSync } from './bridgeSync'
import { useHistory, type DocHistory } from './useHistory'

/*
 * One browser between two boards: the online one (Claude writes there, and a
 * phone) and the PC helper's file (an agent writes there). Random steps, each
 * side dropping off and answers getting lost. What must hold, always:
 *   - in the online board an id never names two different tasks;
 *   - words written about a task never sit on another one, anywhere;
 *   - a row nobody deleted never goes missing, nor is it there twice;
 *   - once everyone has been heard, all three say the same.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function dice(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { below: (n: number) => Math.floor(next() * n), pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] }
}

const wire = (d: Doc): Doc => sanitizeDoc(JSON.parse(JSON.stringify(d)))
const START = sanitizeDoc({ nodes: [{ id: 1, title: 'ROOT', status: 'none', parent: null }], notes: [], events: [] })
const roots: Root[] = []
afterEach(() => act(() => roots.splice(0).forEach((r) => r.unmount())), 60_000)

function mountHistory(initial: Doc): () => DocHistory {
  let latest: DocHistory | null = null
  const Probe = () => {
    latest = useHistory(initial)
    return null
  }
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  act(() => root.render(createElement(Probe)))
  return () => latest!
}

/** What each row says about itself, by name: everything written about a row names it. */
const words = (d: Doc) => d.nodes.filter((n) => n.id !== 1).map((n) => `${n.title}|${n.next ?? ''}`).sort()

async function world(seed: number, steps: number) {
  const { pick } = dice(seed)
  const log: string[] = []
  let made = 0
  let at = 1000
  const gone = new Set<string>()
  /** Every task made anywhere, until somebody lets it go. */
  const alive = new Set<string>()
  const named = new Map<number, string>()

  const side = (name: string) => ({ name, doc: START, rev: 1, down: false, lose: false })
  const online = side('online')
  const helper = side('helper')
  const write = (s: typeof online, doc: Doc) => {
    s.doc = wire(withSeq(doc, highId(s.doc)))
    s.rev += 1
    if (s !== online) return
    for (const n of s.doc.nodes) {
      const was = named.get(n.id)
      if (was !== undefined && was !== n.title) throw new Error(`#${n.id} online was ${was}, now ${n.title}`)
      named.set(n.id, n.title)
    }
  }

  /** A push landed and its answer never came. If the row is changed there before the next pull, nobody can tell, and it may be there twice (sync.ts `pushLanded`): never lost, never mixed up. */
  let lost = false
  let h = mountHistory(START)
  const mine = () => h().ref.current
  const transport = (s: typeof online) => ({
    pull: async () => {
      if (s.down) throw new Error('down')
      return { doc: wire(s.doc), rev: s.rev, savedAt: 0 }
    },
    push: async (doc: Doc, base: number) => {
      if (s.down) return { ok: false as const, conflict: false as const, error: 'down' }
      if (base !== s.rev) return { ok: false as const, conflict: true as const, doc: wire(s.doc), rev: s.rev, savedAt: 0 }
      write(s, wire(doc))
      if (s.lose) lost = true
      if (s.lose) return { ok: false as const, conflict: false as const, error: 'the answer was lost' }
      return { ok: true as const, rev: s.rev, savedAt: 0 }
    },
  })
  const kept: Record<string, Agreed | null> = { online: { rev: 1, doc: START }, helper: { rev: 1, doc: START } }
  const connect = (s: typeof online): ReturnType<typeof createBridgeSync> =>
    createBridgeSync({
      transport: transport(s),
      mine,
      mineUnsaved: () => false,
      ...(s === helper && { keepIds: () => 'mine' as const }),
      agreed: kept[s.name],
      saveAgreed: (a) => (kept[s.name] = a),
      adopt: (next, how) => {
        const moved = how.kind === 'merge' && how.result.remapped.size ? how.result.remapped : undefined
        if (s === helper) {
          if (moved) throw new Error('the helper moved a row of ours')
          return act(() => void h().receive(next))
        }
        const after = engines.helper.across(how.before, next, moved)
        act(() => void h().receive(after ? withSeq(next, highId(after.doc)) : next, moved))
        if (after) engines.helper.agreeOn(after)
      },
    })
  const engines = { online: connect(online), helper: connect(helper) }

  const rowsOf = (d: Doc) => d.nodes.filter((n) => n.id !== 1)
  const add = (d: Doc, who: string) => {
    const title = `${who}${++made}`
    alive.add(title)
    return addNode(d, { parent: 1, title, status: 'pending' }).doc
  }
  const tell = (d: Doc, who: string) => {
    const rows = rowsOf(d)
    if (!rows.length) return d
    const n = pick(rows)
    return logEvent(updateNode(d, n.id, { next: `${n.title} by ${who}` }), 'note', `about ${n.title}`, n.id, ++at)
  }
  const drop = (d: Doc) => {
    const rows = rowsOf(d)
    if (!rows.length) return d
    const n = pick(rows)
    gone.add(n.title)
    alive.delete(n.title)
    return removeNode(d, n.id)
  }

  const check = (where: string) => {
    for (const [name, d] of [['online', online.doc], ['helper', helper.doc], ['here', mine()]] as const) {
      for (const n of d.nodes) if (n.next && !n.next.startsWith(`${n.title} by`)) throw new Error(`${where}: ${name} #${n.id} ${n.title} says "${n.next}"`)
      for (const e of d.events) {
        const n = e.node === undefined ? undefined : byId(d, e.node)
        if (n && e.text !== `about ${n.title}`) throw new Error(`${where}: ${name} trail of ${n.title} says "${e.text}"`)
      }
    }
  }

  const STEPS: [string, () => unknown][] = [
    ['online adds', () => write(online, add(online.doc, 'C'))],
    ['online tells', () => write(online, tell(online.doc, 'claude'))],
    ['helper adds', () => write(helper, add(helper.doc, 'A'))],
    ['helper adds two', () => write(helper, add(add(helper.doc, 'A'), 'A'))],
    ['helper tells', () => write(helper, tell(helper.doc, 'agent'))],
    ['i add', () => act(() => h().commit(add(mine(), 'J')))],
    ['i tell', () => act(() => h().commit(tell(mine(), 'jake')))],
    ['i drop', () => act(() => h().commit(drop(mine())))],
    ['online sync', () => engines.online.run()],
    ['online sync', () => engines.online.run()],
    ['helper sync', () => engines.helper.run()],
    ['helper sync', () => engines.helper.run()],
    ['online down/up', () => (online.down = !online.down)],
    ['helper down/up', () => (helper.down = !helper.down)],
    ['online loses answers', () => (online.lose = !online.lose)],
    ['helper loses answers', () => (helper.lose = !helper.lose)],
    [
      'reload',
      () => {
        const d = wire(mine())
        h = mountHistory(d)
        engines.online = connect(online)
        engines.helper = connect(helper)
      },
    ],
  ]
  try {
    for (let i = 0; i < steps; i++) {
      const [name, run] = pick(STEPS)
      log.push(name)
      await run()
      check(name)
    }
    Object.assign(online, { down: false, lose: false })
    Object.assign(helper, { down: false, lose: false })
    for (let i = 0; i < 4; i++) {
      await engines.online.run()
      await engines.helper.run()
      check('settling')
    }
    expect(words(online.doc)).toEqual(words(mine()))
    expect(words(helper.doc)).toEqual(words(mine()))
    expect(rowsOf(helper.doc).map((n) => [n.id, n.title]).sort()).toEqual(rowsOf(online.doc).map((n) => [n.id, n.title]).sort())
    const titles = new Set(mine().nodes.map((n) => n.title))
    for (const t of alive) if (!titles.has(t)) throw new Error(`${t} went missing`)
    if (!lost) for (const t of titles) if (t !== 'ROOT' && rowsOf(mine()).filter((n) => n.title === t).length > 1) throw new Error(`${t} is there twice`)
  } catch (err) {
    throw new Error(`seed ${seed}: ${(err as Error).message}\n${log.join(', ')}`, { cause: err })
  }
}

/** 4,000 were clean when it was written; this many take about 3 s. */
const SEEDS = 150
describe('one browser, the online board and the PC helper', () => {
  it(`holds over ${SEEDS} random runs`, async () => {
    const bad: string[] = []
    for (let seed = 1; seed <= SEEDS; seed++) await world(seed, 40).catch((e: Error) => bad.push(e.message))
    expect(bad.slice(0, 3).join('\n\n'), `${bad.length} failed`).toBe('')
  }, 120_000)
})
