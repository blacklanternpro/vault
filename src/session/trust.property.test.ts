// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { addNode, addNote, byId, highId, hitchNote, logEvent, removeNode, sanitizeDoc, setNoteText, updateNode, withSeq } from '../model/doc'
import type { Agreed } from '../model/sync'
import type { Doc } from '../model/types'
import { createBridgeSync } from './bridgeSync'
import { useHistory, type DocHistory } from './useHistory'

/*
 * Two browsers, an agent, undo, redo, reloads and the sync planner, driven
 * through random sequences. Every row's title is made once and never changed,
 * and everything written about a row names that title, so a row that carries
 * words about another one shows. What must hold, always:
 *   - in the shared file, an id never names two different tasks;
 *   - a note, a next action or a trail line never sits on another task;
 *   - a contact never makes a row disappear that nobody deleted or undid.
 */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** Small and seeded (mulberry32): a failing run is named by its seed. */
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
const titles = (d: Doc) => new Set(d.nodes.map((n) => n.title))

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

const START = sanitizeDoc({ nodes: [{ id: 1, title: 'ROOT', status: 'none', parent: null }], notes: [], events: [] })

function world(seed: number) {
  const { below, pick } = dice(seed)
  const log: string[] = []
  let made = 0
  let at = 1000
  /** Rows gone from the shared file because a browser deleted them or stepped back over them: only these may leave a screen in a contact. */
  const letGo = new Set<string>()
  const file = { doc: START, rev: 1 }
  /** Every id the shared file has ever shown, and what it named. */
  const named = new Map<number, string>()

  const write = (doc: Doc) => {
    file.doc = wire(withSeq(doc, highId(file.doc)))
    file.rev += 1
  }

  function browser(name: string) {
    let agreed: Agreed | null = { rev: file.rev, doc: file.doc }
    let h = mountHistory(wire(file.doc))
    /** What was deleted or stepped back over here, and not brought back. */
    const gone = new Set<string>()
    let restore: { on: Doc; to: Doc } | null = null
    const connect = () =>
      createBridgeSync({
        transport: {
          pull: async () => ({ doc: wire(file.doc), rev: file.rev, savedAt: 0 }) as never,
          push: async (doc, base) => {
            if (base !== file.rev) return { ok: false, conflict: true, doc: wire(file.doc), rev: file.rev } as never
            const was = titles(file.doc)
            write(wire(doc))
            const now = titles(file.doc)
            for (const t of now) letGo.delete(t)
            for (const t of was) {
              if (now.has(t)) continue
              if (!gone.has(t)) throw new Error(`${name}: a push took ${t} out of the file, and nobody here let it go`)
              letGo.add(t)
            }
            return { ok: true, rev: file.rev } as never
          },
        },
        mine: () => h().ref.current,
        mineUnsaved: () => false,
        agreed,
        saveAgreed: (a) => (agreed = a),
        adopt: (next, how) => {
          let back = how.before
          act(() => void (back = h().receive(next, how.kind === 'merge' ? how.result.remapped : undefined)))
          restore = { on: next, to: back }
        },
      })
    let engine = connect()
    const doc = () => h().ref.current
    const step = (fn: () => void) => {
      const was = titles(doc())
      act(fn)
      const now = titles(doc())
      for (const t of was) if (!now.has(t)) gone.add(t)
      for (const t of now) gone.delete(t)
    }
    const rows = () => doc().nodes.filter((n) => n.id !== 1)
    return {
      name,
      doc,
      sync: async () => {
        const was = titles(doc())
        expect(await engine.run()).toBe('online')
        const now = titles(doc())
        for (const t of was) if (!now.has(t) && !letGo.has(t)) throw new Error(`${name}: ${t} disappeared in a contact`)
      },
      ops: {
        add: () => {
          const title = `T${++made}${name}`
          step(() => {
            const r = addNode(doc(), { parent: rows().length && below(3) === 0 ? pick(rows()).id : 1, title })
            h().commit(logEvent(r.doc, 'created', `about ${title}`, r.id, ++at))
          })
        },
        write: () => {
          if (!rows().length) return
          const n = pick(rows())
          step(() => h().commit(updateNode(doc(), n.id, { next: `about ${n.title}` })))
        },
        note: () => {
          if (!rows().length) return
          const n = pick(rows())
          step(() => {
            const r = addNote(doc(), '')
            h().commit(hitchNote(setNoteText(r.doc, r.id, `about ${n.title}`), r.id, n.id))
          })
        },
        remove: () => {
          if (rows().length) step(() => h().commit(removeNode(doc(), pick(rows()).id)))
        },
        undo: () => step(() => void h().undo()),
        redo: () => step(() => void h().redo()),
        'restore mine': () => {
          if (restore && restore.on === doc()) step(() => h().commit(restore!.to))
          restore = null
        },
        reload: () => {
          const saved = wire(doc())
          if (agreed) agreed = { ...agreed, doc: wire(agreed.doc) }
          h = mountHistory(saved)
          engine = connect()
          restore = null
        },
      },
    }
  }

  /** The agent keeps ids it read a while ago, as a long session does. */
  const held = new Map<number, string>()
  const agent = {
    read: () => file.doc.nodes.forEach((n) => n.id !== 1 && held.set(n.id, n.title)),
    add: () => {
      const title = `T${++made}agent`
      const r = addNode(file.doc, { parent: 1, title, by: 'claude' })
      write(logEvent(r.doc, 'created', `about ${title}`, r.id, ++at))
      held.set(r.id, title)
    },
    write: () => {
      if (!held.size) return
      const [id, title] = pick([...held])
      if (byId(file.doc, id)) write(logEvent(updateNode(file.doc, id, { leftOff: `about ${title}` }), 'note', `about ${title}`, id, ++at))
    },
  }

  const check = (where: string, doc: Doc) => {
    const title = (id: number) => byId(doc, id)?.title
    const about = (what: string, text: string | undefined, id: number | undefined) => {
      if (text && id != null && text !== `about ${title(id)}`) throw new Error(`${where}: a ${what} "${text}" sits on ${title(id)} (${id})`)
    }
    expect(new Set(doc.nodes.map((n) => n.id)).size).toBe(doc.nodes.length)
    for (const n of doc.nodes) {
      about('next', n.next, n.id)
      about('left-off', n.leftOff, n.id)
    }
    for (const n of doc.notes) about('note', n.text, n.node)
    for (const e of doc.events) if (e.node != null && title(e.node)) about('trail line', e.text, e.node)
  }

  const run = async (steps: number) => {
    const both = [browser('a'), browser('b')]
    try {
      for (let i = 0; i < steps; i++) {
        const who = below(10)
        if (who < 3) {
          const op = pick(['read', 'add', 'write', 'write'] as const)
          log.push(`agent ${op}`)
          agent[op]()
        } else {
          const b = pick(both)
          const op = pick(['add', 'add', 'write', 'note', 'remove', 'undo', 'undo', 'redo', 'restore mine', 'reload', 'sync', 'sync', 'sync'] as const)
          log.push(`${b.name} ${op}`)
          if (op === 'sync') await b.sync()
          else b.ops[op]()
        }
        for (const n of file.doc.nodes) {
          const was = named.get(n.id)
          if (was !== undefined && was !== n.title) throw new Error(`the file: id ${n.id} named ${was}, now ${n.title}`)
          named.set(n.id, n.title)
        }
        check('the file', file.doc)
        for (const b of both) check(b.name, b.doc())
      }
    } catch (err) {
      throw new Error(`seed ${seed}: ${(err as Error).message}\n${log.join(' · ')}`, { cause: err })
    }
  }
  return { run }
}

describe('trust: whatever the order, ids name one task and nothing moves or goes by itself', () => {
  it('holds over random sequences of two browsers and an agent', async () => {
    const bad: string[] = []
    for (let seed = 1; seed <= 150; seed++) await world(seed).run(40).catch((e: Error) => bad.push(e.message))
    expect(bad.length ? `${bad.length} bad\n${bad.sort((a, b) => a.length - b.length).slice(0, 6).join('\n\n')}` : '').toBe('')
  }, 120_000)
})
