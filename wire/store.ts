import { randomUUID } from 'node:crypto'
import { BlobPreconditionFailedError, del, get, list, put } from '@vercel/blob'
import { sanitizeDoc } from '../src/model/doc.js'
import type { Doc } from '../src/model/types.js'

/*
 * Where the connector keeps things: a handful of private files, each written
 * only if the stored copy is still the one that was read. That one rule is what
 * lets two function instances, a phone and a PC share a board without a lock.
 *
 * The board is `vault/board.json`. Copies it replaced sit in `vault/history/`.
 */

export const BOARD_PATH = 'vault/board.json'
export const HISTORY_PREFIX = 'vault/history/'
export const MAX_BOARD_BYTES = 4 * 1024 * 1024
/** How often a write that lost a race is tried again on the newer copy. */
const TRIES = 5

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const KEEP_NEWEST = 48
const KEEP_DAYS = 60
/** 10000-01-01: past it an ISO date changes shape, and history names with it. */
const LAST_TIME = 253_402_300_800_000

/** The stored copy is not the one the writer read. */
export class ConflictError extends Error {}
/** The board file is there but unreadable, or gone when it should be there. Never written over. */
export class BoardFileError extends Error {}
/** The board would pass MAX_BOARD_BYTES. */
export class BoardTooBigError extends Error {}

export interface FileStore {
  read(path: string): Promise<{ text: string; etag: string } | null>
  /** Writes only over the copy with `etag`; null means only if there is none. Throws ConflictError otherwise. Returns the new etag. */
  write(path: string, text: string, etag: string | null): Promise<string>
  list(prefix: string): Promise<string[]>
  /** Removing a file that is not there is not an error. */
  remove(path: string): Promise<void>
}

/* ---------------------------------------------------------------- memory */

export type StoreOp = 'read' | 'write' | 'list' | 'remove'

/** For tests and local servers: answers as Blob does, a new etag on every write. */
export class MemoryStore implements FileStore {
  readonly files = new Map<string, { text: string; etag: string }>()
  /** Runs before each call takes effect. Await in it to interleave writers; throw in it to break the store. */
  before: ((op: StoreOp, path: string) => void | Promise<void>) | null = null
  private n = 0

  /** Another writer, landing without asking. */
  force(path: string, text: string): string {
    const etag = `"m${++this.n}"`
    this.files.set(path, { text, etag })
    return etag
  }

  async read(path: string): Promise<{ text: string; etag: string } | null> {
    await this.before?.('read', path)
    const file = this.files.get(path)
    return file ? { ...file } : null
  }

  async write(path: string, text: string, etag: string | null): Promise<string> {
    await this.before?.('write', path)
    if ((this.files.get(path)?.etag ?? null) !== etag) throw new ConflictError(`${path} changed since it was read`)
    return this.force(path, text)
  }

  async list(prefix: string): Promise<string[]> {
    await this.before?.('list', prefix)
    return [...this.files.keys()].filter((p) => p.startsWith(prefix)).sort()
  }

  async remove(path: string): Promise<void> {
    await this.before?.('remove', path)
    this.files.delete(path)
  }
}

/* ------------------------------------------------------------------ blob */

/** A private Vercel Blob store. Thin on purpose: the rules live above it. */
export class BlobFileStore implements FileStore {
  readonly #token: string

  constructor(token: string) {
    if (!token) throw new Error('no blob token')
    this.#token = token
  }

  async read(path: string): Promise<{ text: string; etag: string } | null> {
    // Two things the spike paid for (docs/WIRE_SPIKE.md on w0/wire-spike, gotcha 5).
    // `identity`: a compressed answer carries a weak etag, W/"…", and a write
    // conditional on a weak etag is refused every time. `useCache: false`: read
    // the origin, or a write follows a copy the edge has kept.
    const got = await get(path, { access: 'private', useCache: false, token: this.#token, headers: { 'Accept-Encoding': 'identity' } })
    if (!got) return null
    if (got.statusCode !== 200) throw new Error(`blob read answered ${got.statusCode}`)
    const etag = got.blob.etag.replace(/^W\//, '')
    if (!etag) throw new Error('blob read came without an etag')
    return { text: await new Response(got.stream).text(), etag }
  }

  async write(path: string, text: string, etag: string | null): Promise<string> {
    try {
      const done = await put(path, text, {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        cacheControlMaxAge: 60,
        token: this.#token,
        ...(etag === null ? { allowOverwrite: false } : { ifMatch: etag }),
      })
      return done.etag
    } catch (err) {
      // "Already exists" has no error class of its own, only its message.
      const taken = etag === null && err instanceof Error && /already exists/i.test(err.message)
      if (taken || err instanceof BlobPreconditionFailedError) throw new ConflictError(`${path} changed since it was read`)
      throw err
    }
  }

  async list(prefix: string): Promise<string[]> {
    const out: string[] = []
    let cursor: string | undefined
    do {
      const page = await list({ prefix, cursor, token: this.#token })
      out.push(...page.blobs.map((b) => b.pathname))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor)
    return out.sort()
  }

  async remove(path: string): Promise<void> {
    await del(path, { token: this.#token })
  }
}

/* ------------------------------------------------------------- the board */

export type Board = { rev: number; savedAt: number; doc: Doc }

/** Who writes: Claude's tools through `updateBoard`, Jake's own copy through `putBoard`. */
type Writer = 'claude' | 'jake'

/** `mark` is new on every write, so a writer can tell its own copy from anyone else's. */
type Loaded = Board & { etag: string | null; text: string; writer: string; mark: string }

function parse(text: string): Omit<Loaded, 'etag' | 'text'> {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>
    const { rev, savedAt } = raw
    if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 1) throw new Error('no rev')
    if (typeof savedAt !== 'number' || !Number.isSafeInteger(savedAt) || savedAt < 0 || savedAt >= LAST_TIME) throw new Error('no time')
    return { rev, savedAt, doc: sanitizeDoc(raw.doc), writer: String(raw.writer ?? ''), mark: String(raw.mark ?? '') }
  } catch {
    // The reason could quote the file, so it stays here.
    throw new BoardFileError('the stored board is damaged')
  }
}

async function load(s: FileStore): Promise<Loaded> {
  const file = await s.read(BOARD_PATH)
  // A history with no board beside it means the board was lost. An empty answer would have a browser merge its own rows away.
  if (!file && (await s.list(HISTORY_PREFIX)).length) throw new BoardFileError('the stored board is missing')
  if (!file) return { rev: 0, savedAt: 0, doc: sanitizeDoc({ nodes: [], notes: [], events: [] }), etag: null, text: '', writer: '', mark: '' }
  return { ...parse(file.text), etag: file.etag, text: file.text }
}

/** The stored board. With none stored yet: rev 0, an empty doc and a null etag. A caller that already knew a rev must not merge with a lower one. */
export async function readBoard(s: FileStore): Promise<Board & { etag: string | null }> {
  const { rev, savedAt, doc, etag } = await load(s)
  return { rev, savedAt, doc, etag }
}

/** Writes the next rev over `from`, keeping the copy it replaces when that is due. */
async function save(s: FileStore, from: Loaded, doc: Doc, writer: Writer, mark: string, now: number): Promise<number> {
  const rev = from.rev + 1
  const text = JSON.stringify({ rev, savedAt: now, writer, mark, doc: sanitizeDoc(doc) })
  if (Buffer.byteLength(text) > MAX_BOARD_BYTES) throw new BoardTooBigError('the board is over 4 MB')
  const due = from.etag !== null && (from.writer !== writer || Math.floor(from.savedAt / HOUR) !== Math.floor(now / HOUR))
  if (due) await archive(s, from)
  await s.write(BOARD_PATH, text, from.etag)
  // The board is saved by now, so failing to tidy up must not say otherwise. The next archive tries again.
  if (due) await prune(s, now).catch(() => undefined)
  return rev
}

/**
 * Applies `change` to the newest board and saves it. If someone else saved in
 * between, it is applied again to their copy. A change that hands back the doc
 * it was given saves nothing.
 */
export async function updateBoard<T>(s: FileStore, change: (doc: Doc) => { doc: Doc; result: T }, now: number): Promise<{ result: T; rev: number }> {
  const mark = randomUUID()
  let last: { result: T; rev: number } | null = null
  for (let i = 0; i < TRIES; i++) {
    const cur = await load(s)
    // The refused write had landed after all: only its answer was lost.
    if (last && cur.mark === mark) return last
    const { doc, result } = change(cur.doc)
    if (doc === cur.doc) return { result, rev: cur.rev }
    last = { result, rev: cur.rev + 1 }
    try {
      await save(s, cur, doc, 'claude', mark, now)
      return last
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err
    }
  }
  throw new ConflictError('the board kept changing')
}

/** Saves Jake's copy if it was made from the stored rev; otherwise hands back the stored board to merge with. */
export async function putBoard(s: FileStore, doc: Doc, baseRev: number, now: number): Promise<{ ok: true; rev: number } | { ok: false; board: Board }> {
  const mark = randomUUID()
  for (let i = 0; i < TRIES; i++) {
    const cur = await load(s)
    if (i > 0 && cur.mark === mark) return { ok: true, rev: cur.rev }
    // Revs only go up, so this is not the board the browser knew: it was lost, or lost and started again. Merging with it would delete rows.
    if (cur.rev < baseRev) throw new BoardFileError('the stored board is older than the copy it was sent')
    if (cur.rev !== baseRev) return { ok: false, board: { rev: cur.rev, savedAt: cur.savedAt, doc: cur.doc } }
    try {
      return { ok: true, rev: await save(s, cur, doc, 'jake', mark, now) }
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err
    }
  }
  throw new ConflictError('the board kept changing')
}

/* --------------------------------------------------------------- history */

/** One replaced copy: when it was saved, and as which rev. */
export type Past = { path: string; savedAt: number; rev: number }

const PAST = /^vault\/history\/(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d\.\d{3}Z)-(\d+)\.json$/

/** `<iso>-<rev>`, with the colons as dashes: the name goes into a URL. */
function pastPath(savedAt: number, rev: number): string {
  return `${HISTORY_PREFIX}${new Date(savedAt).toISOString().replaceAll(':', '-')}-${rev}.json`
}

/** Every kept copy, newest first. Anything else in the folder is left out, and left alone. */
export async function listHistory(s: FileStore): Promise<Past[]> {
  const out: Past[] = []
  for (const path of await s.list(HISTORY_PREFIX)) {
    const m = PAST.exec(path)
    const savedAt = m ? Date.parse(`${m[1]}:${m[2]}:${m[3]}`) : NaN
    if (m && Number.isFinite(savedAt)) out.push({ path, savedAt, rev: Number(m[4]) })
  }
  return out.sort((a, b) => b.savedAt - a.savedAt || b.rev - a.rev)
}

async function archive(s: FileStore, from: Loaded): Promise<void> {
  const path = pastPath(from.savedAt, from.rev)
  try {
    await s.write(path, from.text, null)
  } catch (err) {
    // Someone racing us kept the same copy: that is as good as our own write.
    if (!(err instanceof ConflictError) || (await s.read(path))?.text !== from.text) throw new Error('the board was not saved: its last copy could not be kept', { cause: err })
  }
}

/** Of copies listed newest first, the ones past the newest 48 that are not the last of their (UTC) day, or are over 60 days old. */
export function pastToDrop(past: Past[], now: number): Past[] {
  const days = new Set<number>()
  return past.filter((p, i) => {
    const day = Math.floor(p.savedAt / DAY)
    const first = !days.has(day)
    days.add(day)
    return i >= KEEP_NEWEST && (!first || now - p.savedAt > KEEP_DAYS * DAY)
  })
}

async function prune(s: FileStore, now: number): Promise<void> {
  for (const p of pastToDrop(await listHistory(s), now)) await s.remove(p.path)
}
