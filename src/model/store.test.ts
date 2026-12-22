// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addNode, addNote, byId, nextId, removeNode, setNoteText } from './doc'
import { parseLegacy } from './legacy'
import { BACKUP_KEY, DOC_KEY, EXPORTED_KEY, SEEN_KEY, askToPersist, exportText, exportedWord, importText, keepSnapshots, lastExport, listBackups, load, noteExport, readSeen, save, sizeLabel, snapStamp, snapshot, writeSeen, type Backup } from './store'
import { seedDoc } from './seed'

const TRICKY = [
  'double "quotes" inside',
  'a line\nand another\n\nafter a blank line',
  'emoji 🔥 ünïcode — dash',
  'back\\slash // not a comment',
  '   leading and trailing   ',
  'NODE 5 "looks like source" status done',
  '',
]

describe('round trip', () => {
  beforeEach(() => localStorage.clear())

  it('keeps every string exactly, through save and load', () => {
    let doc = seedDoc()
    for (const text of TRICKY) {
      doc = addNode(doc, { parent: 1, title: text, body: text }).doc
      const n = addNote(doc, '')
      doc = setNoteText(n.doc, n.id, text)
    }
    expect(save(doc)).toBe(true)
    const back = load()
    expect(back.origin).toBe('saved')
    expect(back.doc).toEqual(doc)
  })

  it('keeps every string exactly, through export and import', () => {
    let doc = seedDoc()
    for (const text of TRICKY) doc = addNode(doc, { parent: 1, title: text }).doc
    expect(importText(exportText(doc))).toEqual(doc)
  })
})

describe('the id counter', () => {
  beforeEach(() => localStorage.clear())

  it('the counter survives a save and load', () => {
    const made = addNode(seedDoc(), { parent: 1, title: 'kiln' })
    const doc = removeNode(made.doc, made.id)
    expect(save(doc)).toBe(true)
    expect(load().doc).toEqual(doc)
    expect(nextId(load().doc)).toBe(made.id + 1)
    expect(nextId(importText(exportText(doc)))).toBe(made.id + 1)
  })
})

describe('loading', () => {
  beforeEach(() => localStorage.clear())

  it('seeds an empty install', () => {
    expect(load()).toMatchObject({ origin: 'seed' })
  })

  it('migrates the old SPECK save and leaves it in place', () => {
    const old = `PIPE vault
  COL pending
NEST
  NODE 1 "client work" status none
    NODE 10 "BUILD SITE" status active URGENT
      BODY "para one"
      BODY "para two"
      NODE 11 "tick" status done
      NODE 12 "pulled" status rnd LOOSE
DUMP
  NOTE 09.09.26 NODE 10 "remember this"`
    localStorage.setItem('speck-os-v2', old)
    const r = load()
    expect(r.origin).toBe('migrated')
    expect(r.notice).toMatch(/4 items and 1 notes/)
    expect(byId(r.doc, 10)).toMatchObject({ title: 'BUILD SITE', status: 'active', urgent: true, body: 'para one\npara two' })
    expect(byId(r.doc, 12)).toMatchObject({ loose: true, parent: 10 })
    expect(r.doc.notes[0]).toMatchObject({ text: 'remember this', node: 10, date: '09.09.26' })
    expect(localStorage.getItem('speck-os-v2')).toBe(old)
    expect(listBackups().length).toBe(1)
  })

  it('never overwrites an unreadable save; falls back to the newest snapshot', () => {
    const good = addNode(seedDoc(), { parent: 1, title: 'only in the snapshot' }).doc
    snapshot(good, true)
    localStorage.setItem(DOC_KEY, '{"app":"vault","doc":{"nodes":[{"id":1,')
    const r = load()
    expect(r.origin).toBe('backup')
    expect(r.notice).toMatch(/couldn't be read/)
    expect(r.doc).toEqual(good)
    const parked = Object.keys(localStorage).filter((k) => k.startsWith('vault:unreadable:'))
    expect(parked.length).toBe(1)
  })

  it('throttles snapshots but keeps a forced one', () => {
    const a = seedDoc()
    snapshot(a)
    snapshot(addNode(a, { parent: 1, title: 'b' }).doc)
    expect(listBackups().length).toBe(1)
    snapshot(addNode(a, { parent: 1, title: 'c' }).doc, true)
    expect(listBackups().length).toBe(2)
    expect(JSON.parse(localStorage.getItem(BACKUP_KEY)!).length).toBe(2)
  })
})

describe('import', () => {
  it('reads a bare doc, an envelope, and an old SPECK save', () => {
    const doc = seedDoc()
    expect(importText(JSON.stringify(doc))).toEqual(doc)
    expect(importText(exportText(doc))).toEqual(doc)
    expect(importText('NEST\n  NODE 1 "p" status none').nodes[0].title).toBe('p')
  })

  it('refuses anything else', () => {
    expect(() => importText('hello there')).toThrow()
  })

  it('reads a legacy note that ran to the end of the line with no closing quote', () => {
    expect(parseLegacy('DUMP\n  NOTE 01.01.26 "unclosed').notes[0].text).toBe('unclosed')
  })
})

describe('sizeLabel', () => {
  it('KB rounded up, from 0; MB to one place from 1 MiB', () => {
    expect([0, 1023, 188_416, 5 * 1024 * 1024].map(sizeLabel)).toEqual(['0 KB', '1 KB', '184 KB', '5.0 MB'])
    expect([1, 1024, 1025, 1024 * 1024 - 1, 1024 * 1024].map(sizeLabel)).toEqual(['1 KB', '1 KB', '2 KB', '1024 KB', '1.0 MB'])
  })
})

describe('snapStamp', () => {
  it('24-hour local time, the day and the month spelled out here, not read from the browser', () => {
    expect(snapStamp(new Date(2026, 10, 14, 21, 4).getTime())).toBe('21:04 14 Nov')
    expect(snapStamp(new Date(2026, 0, 1, 0, 5).getTime())).toBe('00:05 1 Jan')
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => snapStamp(new Date(2026, m, 9, 9, 9).getTime()).split(' ')[2])).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])
  })
})

describe('when storage is full', () => {
  let quota = Infinity
  beforeEach(() => {
    localStorage.clear()
    quota = Infinity
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      let used = 0
      for (let i = 0; i < this.length; i++) {
        const k = this.key(i)!
        if (k !== key) used += k.length + (this.getItem(k)?.length ?? 0)
      }
      if (used + key.length + value.length > quota) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, key, value)
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('drops old snapshots to make room for the board, and keeps saving', () => {
    let doc = seedDoc()
    for (let i = 0; i < 8; i++) {
      doc = addNode(doc, { parent: 1, title: `t${i}`, body: 'x'.repeat(2000) }).doc
      snapshot(doc, true)
    }
    expect(listBackups().length).toBe(8)
    const size = JSON.stringify(localStorage).length
    quota = size + 3000
    const big = addNode(doc, { parent: 1, title: 'big', body: 'y'.repeat(6000) }).doc
    expect(save(big)).toBe('trimmed')
    expect(load().doc).toEqual(big)
    // Thinned, not cut off at the old end: the newest and the far reach both stay.
    const left = listBackups().map((b) => b.doc.nodes.length)
    expect(left.length).toBeLessThan(8)
    expect(left[0]).toBeGreaterThanOrEqual(doc.nodes.length)
    expect(left.at(-1)).toBeLessThan(doc.nodes.length - 4)
  })

  it('a save with room to spare never reads the snapshots; only one that must make room does', () => {
    let doc = seedDoc()
    for (let i = 0; i < 4; i++) {
      doc = addNode(doc, { parent: 1, title: `t${i}`, body: 'x'.repeat(2000) }).doc
      snapshot(doc, true)
    }
    // What costs is parsing the snapshots (the quota stand-in above reads every key just to measure).
    const raw = localStorage.getItem(BACKUP_KEY)!
    const parses = vi.spyOn(JSON, 'parse')
    const snapshotReads = () => parses.mock.calls.filter(([text]) => text === raw).length
    expect(save(addNode(doc, { parent: 1, title: 'roomy' }).doc)).toBe(true)
    expect(snapshotReads()).toBe(0)
    // Out of room: now it reads them, drops the older half, and the board is saved.
    quota = JSON.stringify(localStorage).length + 2000
    const big = addNode(doc, { parent: 1, title: 'big', body: 'y'.repeat(6000) }).doc
    expect(save(big)).toBe('trimmed')
    expect(snapshotReads()).toBeGreaterThan(0)
    expect(load().doc).toEqual(big)
    expect(listBackups().length).toBeLessThan(4)
  })

  it('never saves over an unreadable board it could not set aside', () => {
    snapshot(seedDoc(), true)
    const damaged = '{"app":"vault","doc":' + 'z'.repeat(5000)
    localStorage.setItem(DOC_KEY, damaged)
    quota = JSON.stringify(localStorage).length + 100
    const r = load()
    expect(r.holdSave).toBe(true)
    expect(r.notice).toMatch(/won't save over it/)
    expect(localStorage.getItem(DOC_KEY)).toBe(damaged)
  })
})

describe('snapshot() says whether the doc is now the newest snapshot', () => {
  beforeEach(() => localStorage.clear())

  it('true when taken (or forced and already newest), false when the ten-minute rule skipped it', () => {
    const a = seedDoc()
    const b = addNode(a, { parent: 1, title: 'b' }).doc
    expect(snapshot(a)).toBe(true)
    expect(snapshot(b)).toBe(false)
    expect(snapshot(b, true)).toBe(true)
    expect(snapshot(b, true)).toBe(true)
    expect(listBackups()).toHaveLength(2)
  })
})

describe('keepSnapshots: what is kept, and how far back it reaches', () => {
  const doc = seedDoc()
  const MIN = 60_000
  const DAY = 86_400_000
  const noon = new Date(2026, 10, 18, 12, 0).getTime()
  const snap = (at: number): Backup => ({ at, doc })
  const dayOf = (at: number) => new Date(at).toDateString()
  /** Noon, `n` local days before (never a 24h step, so a clock change cannot shift it). */
  const daysAgo = (n: number, from = noon) => {
    const d = new Date(from)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, d.getHours(), d.getMinutes()).getTime()
  }

  it("60 snapshots ten minutes apart on top of 30 daily ones keep yesterday's", () => {
    const busy = Array.from({ length: 60 }, (_, i) => snap(noon - i * 10 * MIN))
    const daily = Array.from({ length: 30 }, (_, i) => snap(daysAgo(i + 1)))
    const kept = keepSnapshots([...daily, ...busy], noon)
    const at = kept.map((b) => b.at)
    expect(at.slice(0, 10)).toEqual(busy.slice(0, 10).map((b) => b.at))
    expect(at.some((t) => dayOf(t) === dayOf(daysAgo(1)))).toBe(true)
    // Every one of the last 14 days, then one a week.
    for (let n = 0; n < 14; n++) expect(at.some((t) => dayOf(t) === dayOf(daysAgo(n)))).toBe(true)
    expect(at.at(-1)).toBeLessThanOrEqual(daysAgo(21))
    expect(at).toEqual([...at].sort((a, b) => b - a))
    expect(new Set(at).size).toBe(at.length)
    expect(at.length).toBeLessThanOrEqual(32)
  })

  it('keeps the newest of a day and of a week', () => {
    const list = [...Array.from({ length: 10 }, (_, i) => snap(noon - i * MIN)), snap(daysAgo(3) + 60 * MIN), snap(daysAgo(3)), snap(daysAgo(30) + 60 * MIN), snap(daysAgo(30)), snap(daysAgo(70))]
    expect(keepSnapshots(list, noon).slice(10).map((b) => b.at)).toEqual([daysAgo(3) + 60 * MIN, daysAgo(30) + 60 * MIN])
  })

  it('pruned at every write for ten weeks of work, it still reaches back seven', () => {
    let list: Backup[] = []
    const start = new Date(2026, 8, 7, 9, 0).getTime()
    for (let day = 0; day < 70; day++) {
      const from = daysAgo(-day, start)
      for (let i = 0; i < 24; i++) list = keepSnapshots([snap(from + i * 10 * MIN), ...list], from + i * 10 * MIN)
      expect(list.length).toBeLessThanOrEqual(32)
    }
    const oldest = (list[0].at - list.at(-1)!.at) / DAY
    expect(oldest).toBeGreaterThanOrEqual(48)
    expect(oldest).toBeLessThan(57)
  })

  it('a short list is left alone, whatever its dates', () => {
    const list = [snap(noon + DAY), snap(noon), snap(daysAgo(400))]
    expect(keepSnapshots(list, noon)).toEqual(list)
  })
})

describe('what a visit leaves behind, beside the board', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('last seen: the key, else the stamp an old board carries', () => {
    const doc = { ...seedDoc(), lastSeen: 40 }
    expect(readSeen(seedDoc())).toBeNull()
    expect(readSeen(doc)).toBe(40)
    writeSeen(90)
    expect(localStorage.getItem(SEEN_KEY)).toBe('90')
    expect(readSeen(doc)).toBe(90)
    localStorage.setItem(SEEN_KEY, 'soon')
    expect(readSeen(doc)).toBe(40)
  })

  it('the last export, and how the settings row says it', () => {
    const now = new Date(2026, 10, 18, 0, 30).getTime()
    expect(lastExport()).toBeNull()
    expect(exportedWord(lastExport(), now)).toBe('never exported')
    noteExport(now)
    expect(localStorage.getItem(EXPORTED_KEY)).toBe(String(now))
    expect(exportedWord(lastExport(), now)).toBe('exported today')
    // By the calendar: an hour ago can be yesterday.
    expect(exportedWord(now - 3_600_000, now)).toBe('exported yesterday')
    expect(exportedWord(new Date(2026, 10, 9, 23, 0).getTime(), now)).toBe('exported 9 days ago')
    expect(exportedWord(now + 86_400_000, now)).toBe('exported today')
  })

  it('asks the browser to keep the storage once, and never minds the answer', async () => {
    const persist = vi.fn(() => Promise.reject(new Error('no')))
    vi.stubGlobal('navigator', { storage: { persist } })
    askToPersist()
    askToPersist()
    await Promise.resolve()
    expect(persist).toHaveBeenCalledTimes(1)
    localStorage.clear()
    vi.stubGlobal('navigator', {})
    expect(() => askToPersist()).not.toThrow()
  })
})

describe('the clock put back a year', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  /** One board saved under a clock a year fast, then `n` more, eleven minutes apart, under the right one. */
  const run = (n: number) => {
    vi.setSystemTime(new Date(2027, 11, 22, 10))
    let d = addNode(seedDoc(), { parent: 1, title: 'fast' }).doc
    save(d)
    vi.setSystemTime(new Date(2026, 11, 22, 10))
    for (let i = 0; i < n; i++) {
      vi.advanceTimersByTime(11 * 60_000)
      d = addNode(d, { parent: 1, title: `b${i}` }).doc
      save(d)
    }
    return d
  }

  it('snapshots go on, at the usual pace', () => {
    const d = run(6)
    expect(listBackups().length).toBe(7)
    save(addNode(d, { parent: 1, title: 'a moment later' }).doc)
    expect(listBackups().length).toBe(7)
    expect(snapshot(addNode(d, { parent: 1, title: 'forced' }).doc, true)).toBe(true)
  })

  it('an unreadable save falls back on the newest real snapshot, not the one dated next year', () => {
    const d = run(3)
    localStorage.setItem(DOC_KEY, '{broken')
    expect(load()).toMatchObject({ origin: 'backup', doc: d })
  })
})
