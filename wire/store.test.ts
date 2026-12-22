import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addNode, sanitizeDoc } from '../src/model/doc'
import { merge } from '../src/model/merge'
import type { Doc } from '../src/model/types'
import { BlobFileStore, BOARD_PARKED_PREFIX, BOARD_PATH, BoardFileError, BoardTooBigError, ConflictError, HISTORY_PREFIX, listHistory, MemoryStore, pastToDrop, putBoard, readBoard, readPast, restoreBoard, updateBoard, type FileStore } from './store'

/* A stand-in for Vercel Blob with the habits the spike measured on the real one. */
const blob = vi.hoisted(() => {
  class BlobPreconditionFailedError extends Error {}
  const files = new Map<string, { text: string; etag: string }>()
  const state = { files, n: 0, calls: [] as { fn: string; path: string; options: Record<string, unknown> }[], page: 2, status: 200 }
  return { state, BlobPreconditionFailedError }
})

vi.mock('@vercel/blob', () => {
  const { state, BlobPreconditionFailedError } = blob
  const note = (fn: string, path: string, options: Record<string, unknown>) => state.calls.push({ fn, path, options })
  return {
    BlobPreconditionFailedError,
    async get(path: string, options: Record<string, unknown>) {
      note('get', path, options)
      const file = state.files.get(path)
      if (!file) return null
      const plain = new Headers(options.headers as Record<string, string>).get('accept-encoding') === 'identity'
      return { statusCode: state.status, stream: new Response(file.text).body, blob: { etag: plain ? file.etag : `W/${file.etag}` } }
    },
    async put(path: string, text: string, options: Record<string, unknown>) {
      note('put', path, options)
      const old = state.files.get(path)
      if (options.ifMatch !== undefined && options.ifMatch !== old?.etag) throw new BlobPreconditionFailedError('Vercel Blob: Precondition failed: ETag mismatch.')
      if (options.ifMatch === undefined && old && options.allowOverwrite !== true) throw new Error('Vercel Blob: This blob already exists, use `allowOverwrite: true` if you want to overwrite it.')
      const etag = `"b${++state.n}"`
      state.files.set(path, { text, etag })
      return { etag }
    },
    async list(options: { prefix: string; cursor?: string }) {
      note('list', options.prefix, options)
      const all = [...state.files.keys()].filter((p) => p.startsWith(options.prefix))
      const from = Number(options.cursor ?? 0)
      const to = from + state.page
      return { blobs: all.slice(from, to).map((pathname) => ({ pathname })), hasMore: to < all.length, cursor: to < all.length ? String(to) : undefined }
    },
    async del(path: string, options: Record<string, unknown>) {
      note('del', path, options)
      state.files.delete(path)
    },
  }
})

const T0 = Date.parse('2026-12-22T10:05:00Z')
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const EMPTY: Doc = sanitizeDoc({ nodes: [], notes: [], events: [] })
const doc = (...titles: string[]): Doc => sanitizeDoc({ nodes: titles.map((title, i) => ({ id: i + 1, title, status: 'none', parent: null })), notes: [], events: [] })
const titles = (d: Doc) => d.nodes.map((n) => n.title)
const add = (title: string) => (d: Doc) => ({ doc: sanitizeDoc({ ...d, nodes: [...d.nodes, { id: d.nodes.length + 1, title, status: 'none', parent: null }] }), result: title })

/** The next write to `path` lands, its answer is lost, and `then` happens before the writer looks again. */
function loseAnswer(s: MemoryStore, path: string, then: () => Promise<unknown>) {
  const write = s.write.bind(s)
  s.write = async (p, ...rest) => {
    const etag = await write(p, ...rest)
    if (p !== path) return etag
    s.write = write
    await then()
    throw new ConflictError('refused on the retry')
  }
}

/* ------------------------------------------- what every store must answer */

describe.each<[string, () => FileStore]>([
  ['MemoryStore', () => new MemoryStore()],
  ['BlobFileStore', () => new BlobFileStore('test-token')],
])('%s', (_name, make) => {
  let s: FileStore
  beforeEach(() => {
    blob.state.files.clear()
    blob.state.calls.length = 0
    s = make()
  })

  it('reads null for a file that is not there', async () => {
    expect(await s.read('a')).toBeNull()
  })
  it('creates with a null etag, and only creates', async () => {
    const etag = await s.write('a', 'one', null)
    expect(await s.read('a')).toEqual({ text: 'one', etag })
    await expect(s.write('a', 'two', null)).rejects.toThrow(ConflictError)
    expect((await s.read('a'))!.text).toBe('one')
  })
  it('writes over the copy that was read, with a new etag each time', async () => {
    const e1 = await s.write('a', 'one', null)
    const e2 = await s.write('a', 'one', (await s.read('a'))!.etag)
    expect(e2).not.toBe(e1)
    await expect(s.write('a', 'two', e1)).rejects.toThrow(ConflictError)
    await s.write('a', 'three', e2)
    expect((await s.read('a'))!.text).toBe('three')
  })
  it('refuses an etag for a file that has gone', async () => {
    const etag = await s.write('a', 'one', null)
    await s.remove('a')
    await expect(s.write('a', 'two', etag)).rejects.toThrow(ConflictError)
  })
  it('lists everything under a prefix, sorted, and nothing else', async () => {
    for (const p of ['h/3', 'h/1', 'x/1', 'h/5', 'h/2', 'h/4']) await s.write(p, 'x', null)
    expect(await s.list('h/')).toEqual(['h/1', 'h/2', 'h/3', 'h/4', 'h/5'])
  })
  it('removes, and does not mind removing twice', async () => {
    await s.write('a', 'one', null)
    await s.remove('a')
    await s.remove('a')
    expect(await s.read('a')).toBeNull()
  })
})

describe('MemoryStore, interleaved', () => {
  it('lets a test land another write between a read and a write', async () => {
    const s = new MemoryStore()
    const etag = await s.write('a', 'one', null)
    s.before = (op) => {
      if (op !== 'write') return
      s.before = null
      s.force('a', 'theirs')
    }
    await expect(s.write('a', 'mine', etag)).rejects.toThrow(ConflictError)
    expect((await s.read('a'))!.text).toBe('theirs')
  })
})

describe('BlobFileStore, the parts Blob is particular about', () => {
  beforeEach(() => {
    blob.state.files.clear()
    blob.state.calls.length = 0
    blob.state.status = 200
  })

  it('reads private, uncached and uncompressed, so the etag is one a write accepts', async () => {
    const s = new BlobFileStore('test-token')
    await s.write('a', 'one', null)
    const { etag } = (await s.read('a'))!
    expect(etag).not.toMatch(/^W\//)
    await s.write('a', 'two', etag)
    const { options } = blob.state.calls.find((c) => c.fn === 'get')!
    expect(options).toMatchObject({ access: 'private', useCache: false, token: 'test-token', headers: { 'Accept-Encoding': 'identity' } })
  })
  it('writes private, at the exact path, never overwriting by accident', async () => {
    const s = new BlobFileStore('test-token')
    const etag = await s.write('a', 'one', null)
    await s.write('a', 'two', etag)
    const [first, second] = blob.state.calls.filter((c) => c.fn === 'put').map((c) => c.options)
    expect(first).toMatchObject({ access: 'private', addRandomSuffix: false, allowOverwrite: false })
    expect(first).not.toHaveProperty('ifMatch')
    expect(second).toMatchObject({ access: 'private', addRandomSuffix: false, ifMatch: etag })
    expect(second).not.toHaveProperty('allowOverwrite')
  })
  it('passes any other failure on as it is, not as a conflict', async () => {
    const s = new BlobFileStore('test-token')
    await s.write('a', 'one', null)
    blob.state.status = 304
    await expect(s.read('a')).rejects.not.toThrow(ConflictError)
    await expect(s.read('a')).rejects.toThrow('304')
  })
  it('will not start without a token', () => {
    expect(() => new BlobFileStore('')).toThrow()
  })
})

/* --------------------------------------------------------------- the board */

describe('readBoard', () => {
  it('answers rev 0, no rows and a null etag when nothing is stored', async () => {
    expect(await readBoard(new MemoryStore())).toEqual({ rev: 0, savedAt: 0, doc: EMPTY, claudeAt: null, restored: 0, etag: null })
  })
  it.each([
    ['empty', ''],
    ['cut short', '{"rev":3,"savedAt":1,"doc":{"nodes":['],
    ['not a board', '{"hello":1}'],
    ['without a rev', JSON.stringify({ savedAt: T0, doc: EMPTY })],
    ['without rows', JSON.stringify({ rev: 1, savedAt: T0, doc: {} })],
    ['with a time that is no date', JSON.stringify({ rev: 1, savedAt: 1e300, doc: EMPTY })],
  ])('says so when the file is %s, and never writes over it', async (_name, text) => {
    const s = new MemoryStore()
    s.force(BOARD_PATH, text)
    await expect(readBoard(s)).rejects.toThrow(BoardFileError)
    await expect(updateBoard(s, add('a'), T0)).rejects.toThrow(BoardFileError)
    await expect(putBoard(s, doc('a'), 0, T0)).rejects.toThrow(BoardFileError)
    expect(s.files.get(BOARD_PATH)!.text).toBe(text)
  })
  it('does not quote the file in the error', async () => {
    const s = new MemoryStore()
    s.force(BOARD_PATH, 'private words')
    await expect(readBoard(s)).rejects.toThrow(/^the stored board is damaged$/)
  })
})

describe('updateBoard', () => {
  it('starts a board, then counts up', async () => {
    const s = new MemoryStore()
    expect(await updateBoard(s, add('a'), T0)).toEqual({ result: 'a', rev: 1 })
    expect(await updateBoard(s, add('b'), T0 + 1)).toEqual({ result: 'b', rev: 2 })
    const b = await readBoard(s)
    expect(b).toMatchObject({ rev: 2, savedAt: T0 + 1 })
    expect(titles(b.doc)).toEqual(['a', 'b'])
  })
  it('works with the model as it is', async () => {
    const s = new MemoryStore()
    const { rev } = await updateBoard(s, (d) => ({ doc: addNode(d, { title: 'site', parent: null }).doc, result: null }), T0)
    expect(rev).toBe(1)
    expect(titles((await readBoard(s)).doc)).toEqual(['site'])
  })
  it('applies the change again to a copy that landed in between', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    let raced = false
    s.before = async (op, path) => {
      if (raced || op !== 'write' || path !== BOARD_PATH) return
      raced = true
      await updateBoard(s, add('theirs'), T0 + 1)
    }
    expect((await updateBoard(s, add('mine'), T0 + 2)).rev).toBe(3)
    expect(titles((await readBoard(s)).doc)).toEqual(['a', 'theirs', 'mine'])
  })
  it('loses nothing when many write at once', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('first'), T0)
    const done = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => updateBoard(s, add(`t${i}`), T0 + i)))
    const landed = done.flatMap((d) => (d.status === 'fulfilled' ? [d.value.result] : []))
    const b = await readBoard(s)
    expect(titles(b.doc).slice(1).sort()).toEqual(landed.sort())
    expect(b.rev).toBe(1 + landed.length)
    for (const d of done) if (d.status === 'rejected') expect(d.reason).toBeInstanceOf(ConflictError)
  })
  it('gives up after a few losses rather than write blind', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    let n = 0
    s.before = (op, path) => {
      if (op === 'write' && path === BOARD_PATH) s.force(BOARD_PATH, JSON.stringify({ rev: 10 + ++n, savedAt: T0, writer: 'claude', doc: doc('theirs') }))
    }
    await expect(updateBoard(s, add('mine'), T0)).rejects.toThrow(ConflictError)
    expect(titles((await readBoard(s)).doc)).toEqual(['theirs'])
  })
  it('does not apply twice when the write landed but its answer was lost', async () => {
    const s = new MemoryStore()
    const write = s.write.bind(s)
    s.write = async (...args) => {
      await write(...args)
      s.write = write
      throw new ConflictError('refused on the retry')
    }
    expect((await updateBoard(s, add('once'), T0)).rev).toBe(1)
    expect(titles((await readBoard(s)).doc)).toEqual(['once'])
  })
  it('nor when others have written on top since', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    loseAnswer(s, BOARD_PATH, async () => {
      for (let i = 0; i < 15; i++) await updateBoard(s, add(`later ${i}`), T0)
    })
    expect(await updateBoard(s, add('mine'), T0)).toEqual({ result: 'mine', rev: 2 })
    expect(titles((await readBoard(s)).doc).filter((t) => t === 'mine')).toHaveLength(1)
    expect(JSON.parse(s.files.get(BOARD_PATH)!.text).marks).toHaveLength(16)
  })
  it('saves nothing when the change hands the doc back', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    expect(await updateBoard(s, (d) => ({ doc: d, result: 'same' }), T0 + DAY)).toEqual({ result: 'same', rev: 1 })
    expect((await readBoard(s)).savedAt).toBe(T0)
  })
  it('refuses to start a new board where one was lost', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    await updateBoard(s, add('b'), T0 + HOUR)
    await s.remove(BOARD_PATH)
    await expect(updateBoard(s, add('c'), T0 + HOUR)).rejects.toThrow(BoardFileError)
  })
  it('refuses a board over 4 MB, before it touches anything', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    await expect(updateBoard(s, add('é'.repeat(2 * 1024 * 1024)), T0 + HOUR)).rejects.toThrow(BoardTooBigError)
    expect([...s.files.keys()]).toEqual([BOARD_PATH])
    expect((await readBoard(s)).rev).toBe(1)
  })
})

describe('putBoard', () => {
  it('never lowers the id counter: a copy without the newest rows still knows their ids are spent', async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('a', 'b', 'c'), 0, T0)
    await putBoard(s, doc('a'), 1, T0 + 1)
    expect((await readBoard(s)).doc.seq).toBe(3)
  })
  it('saves a copy made from the stored rev', async () => {
    const s = new MemoryStore()
    expect(await putBoard(s, doc('a'), 0, T0)).toEqual({ ok: true, rev: 1 })
    expect(await putBoard(s, doc('a', 'b'), 1, T0 + 1)).toEqual({ ok: true, rev: 2 })
    expect(titles((await readBoard(s)).doc)).toEqual(['a', 'b'])
  })
  it('hands back the stored board when the copy is behind it, and changes nothing', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('real'), T0)
    const res = await putBoard(s, doc('demo'), 0, T0 + 1)
    expect(res).toEqual({ ok: false, board: { rev: 1, savedAt: T0, doc: doc('real'), claudeAt: T0, restored: 0 } })
    expect((await readBoard(s)).rev).toBe(1)
  })
  it('hands back the board that won when it loses the race', async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('a'), 0, T0)
    let raced = false
    s.before = async (op, path) => {
      if (raced || op !== 'write' || path !== BOARD_PATH) return
      raced = true
      await updateBoard(s, add('claude'), T0 + 1)
    }
    const res = await putBoard(s, doc('a', 'jake'), 1, T0 + 2)
    expect(res.ok).toBe(false)
    expect(!res.ok && titles(res.board.doc)).toEqual(['a', 'claude'])
  })
  it('never answers a browser that knew a board with an empty one', async () => {
    await expect(putBoard(new MemoryStore(), doc('a'), 7, T0)).rejects.toThrow(BoardFileError)
  })
  it('knows its own write when only the answer was lost', async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('a'), 0, T0)
    const write = s.write.bind(s)
    s.write = async (...args) => {
      await write(...args)
      s.write = write
      throw new ConflictError('refused on the retry')
    }
    expect(await putBoard(s, doc('b'), 1, T0 + 1)).toEqual({ ok: true, rev: 2 })
  })
  it('names the rev its own copy got, not the one on top of it', async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('a'), 0, T0)
    loseAnswer(s, BOARD_PATH, () => updateBoard(s, add('claude'), T0))
    expect(await putBoard(s, doc('b'), 1, T0)).toEqual({ ok: true, rev: 2 })
    expect((await readBoard(s)).rev).toBe(3)
  })
})

/*
 * A browser merges what it reads here with its own copy, so an empty board in
 * place of a lost one reads as "everything was deleted".
 */
describe('a board that was lost', () => {
  const lose = async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('real'), 0, T0)
    await putBoard(s, doc('real', 'more'), 1, T0 + HOUR)
    await s.remove(BOARD_PATH)
    return s
  }
  it('is what an empty answer would look like to a browser', () => {
    const base = doc('real', 'more')
    expect(titles(merge(base, base, EMPTY).doc)).toEqual([])
  })
  it('is never read as an empty one', async () => {
    await expect(readBoard(await lose())).rejects.toThrow(BoardFileError)
  })
  it('is not started again by a browser that never saw it', async () => {
    const s = await lose()
    await expect(putBoard(s, doc('demo'), 0, T0 + HOUR)).rejects.toThrow(BoardFileError)
    expect(s.files.has(BOARD_PATH)).toBe(false)
  })
  it('and started again with no history is not handed to a browser that knew the first', async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('real'), 0, T0)
    await putBoard(s, doc('real', 'more'), 1, T0)
    await s.remove(BOARD_PATH)
    await updateBoard(s, add('new'), T0)
    await expect(putBoard(s, doc('real', 'more'), 2, T0)).rejects.toThrow(BoardFileError)
    expect(titles((await readBoard(s)).doc)).toEqual(['new'])
  })
  it('is told apart from a store that cannot be asked', async () => {
    const s = await lose()
    s.before = (op) => {
      if (op === 'list') throw new Error('blob is down')
    }
    await expect(readBoard(s)).rejects.toThrow('blob is down')
  })
})

/* ----------------------------------------------------------------- history */

describe('history', () => {
  const revs = async (s: FileStore) => (await listHistory(s)).map((p) => p.rev)

  it('keeps the outgoing copy before the first write of each clock hour', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0) // 10:05
    await updateBoard(s, add('b'), T0 + 54 * MIN) // 10:59
    expect(await revs(s)).toEqual([])
    await updateBoard(s, add('c'), T0 + 55 * MIN) // 11:00
    await updateBoard(s, add('d'), T0 + 56 * MIN)
    expect(await revs(s)).toEqual([2])
    const path = `${HISTORY_PREFIX}2026-12-22T10-59-00.000Z-2.json`
    expect(titles(sanitizeDoc((JSON.parse(s.files.get(path)!.text) as { doc: unknown }).doc))).toEqual(['a', 'b'])
  })
  it('keeps it whenever the writer changes, inside the hour too', async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('a'), 0, T0)
    await putBoard(s, doc('a', 'b'), 1, T0 + 1)
    await updateBoard(s, add('claude'), T0 + 2)
    await updateBoard(s, add('claude 2'), T0 + 3)
    await putBoard(s, doc('jake'), 4, T0 + 4)
    expect(await revs(s)).toEqual([4, 2])
  })
  it('stops the board write when the copy cannot be kept', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    s.before = (op, path) => {
      if (op === 'write' && path.startsWith(HISTORY_PREFIX)) throw new Error('blob is down')
    }
    await expect(updateBoard(s, add('b'), T0 + HOUR)).rejects.toThrow('could not be kept')
    await expect(putBoard(s, doc('b'), 1, T0)).rejects.toThrow('could not be kept')
    s.before = null
    expect((await readBoard(s)).rev).toBe(1)
  })
  it('goes on when a racing writer kept the same copy, and not when the name holds another', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    const path = `${HISTORY_PREFIX}2026-12-22T10-05-00.000Z-1.json`
    s.force(path, s.files.get(BOARD_PATH)!.text)
    expect((await updateBoard(s, add('b'), T0 + HOUR)).rev).toBe(2)
    s.force(`${HISTORY_PREFIX}2026-12-22T11-05-00.000Z-2.json`, 'something else')
    await expect(updateBoard(s, add('c'), T0 + 2 * HOUR)).rejects.toThrow('could not be kept')
  })
  it('a failure to tidy up does not call a saved board unsaved', async () => {
    const s = new MemoryStore()
    await updateBoard(s, add('a'), T0)
    s.before = (op, path) => {
      if (op === 'list' && path === HISTORY_PREFIX) throw new Error('blob is down')
    }
    expect((await updateBoard(s, add('b'), T0 + HOUR)).rev).toBe(2)
  })
  it('keeps the 48 newest, then the last of each day, for 60 days', async () => {
    const now = Date.parse('2026-12-22T23:30:00Z')
    const past = Array.from({ length: 24 * 70 }, (_, i) => ({ id: '', path: String(i), savedAt: now - i * HOUR, rev: 5000 - i }))
    const drop = new Set(pastToDrop(past, now))
    const kept = past.filter((p) => !drop.has(p))
    expect(kept.slice(0, 48)).toEqual(past.slice(0, 48))
    const older = kept.slice(48)
    expect(older.every((p) => new Date(p.savedAt).getUTCHours() === 23)).toBe(true)
    expect(new Set(older.map((p) => Math.floor(p.savedAt / DAY))).size).toBe(older.length)
    expect(older).toHaveLength(59) // days 2 to 60 back; today and yesterday are in the 48
    expect(now - older.at(-1)!.savedAt).toBeLessThanOrEqual(60 * DAY)
  })
  it('settles at the same set when it runs on every write', async () => {
    const s = new MemoryStore()
    for (let i = 0; i < 24 * 5; i++) await updateBoard(s, add(`t${i}`), T0 + i * HOUR)
    const left = await listHistory(s)
    const days = left.slice(48).map((p) => new Date(p.savedAt).toISOString().slice(0, 10))
    expect(new Set(days).size).toBe(days.length)
    expect(days).toEqual(['2026-12-24', '2026-12-23', '2026-12-22'])
  })
  it('leaves files it does not know alone', async () => {
    const s = new MemoryStore()
    s.force(`${HISTORY_PREFIX}notes.txt`, 'x')
    s.force(`${HISTORY_PREFIX}2026-99-99T99-99-99.000Z-1.json`, 'x')
    expect(await listHistory(s)).toEqual([])
  })
})

describe('restoreBoard', () => {
  /** Three hours of saves, so the history holds rev 1 (`one`) and rev 2 (`two`), and rev 3 (`three`) stands. */
  const three = async () => {
    const s = new MemoryStore()
    await putBoard(s, doc('one'), 0, T0)
    await putBoard(s, doc('two'), 1, T0 + HOUR)
    await putBoard(s, doc('three'), 2, T0 + 2 * HOUR)
    return s
  }
  const idOf = async (s: FileStore, rev: number) => (await listHistory(s)).find((p) => p.rev === rev)!.id
  const parked = (s: MemoryStore) => [...s.files].filter(([p]) => p.startsWith(BOARD_PARKED_PREFIX)).map(([, f]) => f.text)
  const now = T0 + 2 * HOUR + MIN

  it('puts a copy back on top, and keeps the board it replaced, so it can be undone', async () => {
    const s = await three()
    const done = (await restoreBoard(s, await idOf(s, 1), 3, now))!
    expect({ ...done, doc: titles(done.doc) }).toEqual({ rev: 4, savedAt: now, doc: ['one'], claudeAt: null, restored: 4 })
    expect((await readBoard(s)).rev).toBe(4)
    await restoreBoard(s, await idOf(s, 3), 4, now + 1)
    expect(await readBoard(s)).toMatchObject({ rev: 5, doc: doc('three') })
  })
  it('knows no copy by any other name, a path least of all', async () => {
    const s = await three()
    s.force('vault/history/notes.json', s.files.get(BOARD_PATH)!.text)
    const before = new Map(s.files)
    for (const id of ['', 'notes', '../board', '..%2Fboard', (await idOf(s, 1)) + '.json', 'vault/board.json']) {
      expect(await restoreBoard(s, id, 3, now), id).toBeNull()
      expect(await readPast(s, id), id).toBeNull()
    }
    expect(s.files).toEqual(before)
  })
  it('brings back a lost board, at a rev no device can have held', async () => {
    const s = await three()
    await s.remove(BOARD_PATH)
    expect((await restoreBoard(s, await idOf(s, 2), 3, now))!.rev).toBe(10_003)
    // A device that held a rev after the last kept copy is told to merge, not that the board is lost.
    expect(await putBoard(s, doc('pc'), 40, now)).toMatchObject({ ok: false, board: { rev: 10_003, doc: doc('two') } })
  })
  it('goes over the rev the browser holds, when that is the highest', async () => {
    const s = await three()
    await s.remove(BOARD_PATH)
    expect((await restoreBoard(s, await idOf(s, 1), 500, now))!.rev).toBe(10_500)
  })
  it('goes over a board that was started again in place of the lost one, and keeps it', async () => {
    const s = await three()
    const id = await idOf(s, 2)
    s.force(BOARD_PATH, JSON.stringify({ rev: 1, savedAt: now, writer: 'claude', doc: doc('stranger') }))
    expect((await restoreBoard(s, id, 3, now))!.rev).toBe(10_003)
    expect(titles((await readPast(s, (await listHistory(s))[0].id))!.doc)).toEqual(['stranger'])
  })
  it('goes over a damaged board once it is put aside', async () => {
    for (const text of ['{"rev":3,', '']) {
      const s = await three()
      s.force(BOARD_PATH, text)
      await expect(readBoard(s)).rejects.toMatchObject({ kind: 'damaged' })
      await restoreBoard(s, await idOf(s, 2), 3, now)
      expect(titles((await readBoard(s)).doc)).toEqual(['two'])
      expect(parked(s)).toEqual([text || 'the file was empty'])
    }
  })
  it('leaves a damaged board alone when it cannot be put aside', async () => {
    const s = await three()
    const id = await idOf(s, 2)
    s.force(BOARD_PATH, '{')
    s.before = (op, path) => {
      if (op === 'write' && path.startsWith(BOARD_PARKED_PREFIX)) throw new Error('blob is full')
    }
    await expect(restoreBoard(s, id, 3, now)).rejects.toThrow('blob is full')
    expect(s.files.get(BOARD_PATH)!.text).toBe('{')
  })
  it('does not take one cut-short answer for damage', async () => {
    const s = await three()
    const id = await idOf(s, 1)
    const read = s.read.bind(s)
    s.read = async (path) => {
      const file = await read(path)
      if (path !== BOARD_PATH) return file
      s.read = read
      return file && { ...file, text: file.text.slice(0, 20) }
    }
    expect((await restoreBoard(s, id, 3, now))!.rev).toBe(4)
    expect(parked(s)).toEqual([])
    expect((await listHistory(s)).map((p) => p.rev)).toContain(3)
  })
  it('will not put back a damaged copy', async () => {
    const s = await three()
    const [{ path, id }] = await listHistory(s)
    s.force(path, '{')
    await expect(restoreBoard(s, id, 3, now)).rejects.toMatchObject({ kind: 'past' })
    expect((await readBoard(s)).rev).toBe(3)
  })
  it('keeps what someone saved while it was at it', async () => {
    const s = await three()
    const id = await idOf(s, 1)
    let once = true
    s.before = async (op, path) => {
      if (op !== 'write' || path !== BOARD_PATH || !once) return
      once = false
      await updateBoard(s, add('claude'), now)
    }
    expect((await restoreBoard(s, id, 3, now))!.rev).toBe(5)
    expect(titles((await readPast(s, await idOf(s, 4)))!.doc)).toEqual(['three', 'claude'])
  })
  it('happens once when only its answer was lost', async () => {
    const s = await three()
    const id = await idOf(s, 1)
    loseAnswer(s, BOARD_PATH, () => updateBoard(s, add('claude'), now))
    expect((await restoreBoard(s, id, 3, now))!.rev).toBe(4)
    expect(titles((await readBoard(s)).doc)).toEqual(['one', 'claude'])
  })
})
