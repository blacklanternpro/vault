import { randomUUID } from 'node:crypto'
import { BlobPreconditionFailedError, del, get, list, put } from '@vercel/blob'
import { highId, sanitizeDoc, withSeq } from '../src/model/doc.js'
import type { Doc } from '../src/model/types.js'

/*
 * Where the connector keeps things: a handful of private files, each written
 * only if the stored copy is still the one that was read. That one rule is what
 * lets two function instances, a phone and a PC share a board without a lock.
 *
 * The board is `vault/board.json`. Copies it replaced sit in `vault/history/`.
 * One that was lost or damaged comes back only when Jake picks a copy: `restoreBoard`.
 */

export const BOARD_PATH = 'vault/board.json'
export const HISTORY_PREFIX = 'vault/history/'
/** Where a damaged board goes when a restore takes its place. */
export const BOARD_PARKED_PREFIX = 'vault/board-unreadable-'
export const MAX_BOARD_BYTES = 4 * 1024 * 1024
/** Left free when Claude writes: the last of the room is for Jake, whose next edit must not be refused for what Claude filed. */
const JAKES_ROOM = 256 * 1024
/** How often a write that lost a race is tried again on the newer copy. */
const TRIES = 5

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const KEEP_NEWEST = 48
const KEEP_DAYS = 60
/** How many writes back a writer can still find its own. */
const KEEP_MARKS = 16
/** More writes than one clock hour could hold: no lost copy, on any device, can have a rev this far past the history. */
const LOST_GAP = 10_000
/** 10000-01-01: past it an ISO date changes shape, and history names with it. */
const LAST_TIME = 253_402_300_800_000

/** The stored copy is not the one the writer read. */
export class ConflictError extends Error {}
/** `missing`: the board is gone when it should be there. `damaged`: it is there but unreadable. `past`: a kept copy is. None is ever written over but by a restore. */
export class BoardFileError extends Error {
  readonly kind: 'missing' | 'damaged' | 'past'
  constructor(kind: BoardFileError['kind'], message: string) {
    super(message)
    this.kind = kind
  }
}
/** The board would pass MAX_BOARD_BYTES, or leave too little room under it when Claude writes. */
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

/** `claudeAt`: when Claude last changed it, null for never. `restored`: the rev a kept copy last came back as, 0 for never: a browser that knew an older rev keeps its own copy before it takes this one. */
export type Board = { rev: number; savedAt: number; doc: Doc; claudeAt: number | null; restored: number }

/** Who writes: Claude's tools through `updateBoard`, Jake's own copy through `putBoard`. */
type Writer = 'claude' | 'jake'

/** Every write adds a `mark` of its own and the newest few stay, so a writer whose answer was lost still finds its change under someone else's. */
type Loaded = Board & { etag: string | null; text: string; writer: string; marks: string[] }

const NOTHING: Loaded = { rev: 0, savedAt: 0, doc: sanitizeDoc({ nodes: [], notes: [], events: [] }), claudeAt: null, restored: 0, etag: null, text: '', writer: '', marks: [] }

function parse(text: string): Omit<Loaded, 'etag' | 'text'> {
  try {
    const raw = JSON.parse(text) as Record<string, unknown>
    const { rev, savedAt } = raw
    if (typeof rev !== 'number' || !Number.isSafeInteger(rev) || rev < 1) throw new Error('no rev')
    if (typeof savedAt !== 'number' || !Number.isSafeInteger(savedAt) || savedAt < 0 || savedAt >= LAST_TIME) throw new Error('no time')
    const count = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : 0)
    return { rev, savedAt, doc: sanitizeDoc(raw.doc), claudeAt: count(raw.claudeAt) || null, restored: count(raw.restored), writer: String(raw.writer ?? ''), marks: Array.isArray(raw.marks) ? raw.marks.map(String) : [] }
  } catch {
    // The reason could quote the file, so it stays here.
    throw new BoardFileError('damaged', 'the stored board is damaged')
  }
}

async function load(s: FileStore): Promise<Loaded> {
  const file = await s.read(BOARD_PATH)
  // A history with no board beside it means the board was lost. An empty answer would have a browser merge its own rows away.
  if (!file && (await s.list(HISTORY_PREFIX)).length) throw new BoardFileError('missing', 'the stored board is missing')
  if (!file) return NOTHING
  return { ...parse(file.text), etag: file.etag, text: file.text }
}

/** The stored board. With none stored yet: rev 0, an empty doc and a null etag. A caller that already knew a rev must not merge with a lower one. */
export async function readBoard(s: FileStore): Promise<Board & { etag: string | null }> {
  const { rev, savedAt, doc, claudeAt, restored, etag } = await load(s)
  return { rev, savedAt, doc, claudeAt, restored, etag }
}

/** Writes over `from`, keeping the copy it replaces when that is due. */
async function save(s: FileStore, from: Loaded, doc: Doc, how: { writer: Writer; mark: string; now: number; rev?: number; keep?: boolean; restored?: Board }): Promise<number> {
  const { writer, mark, now, rev = from.rev + 1 } = how
  const claudeAt = writer === 'claude' ? now : (from.claudeAt ?? how.restored?.claudeAt ?? null)
  const marks = [...from.marks, mark].slice(-KEEP_MARKS)
  // The id counter never goes down, whatever copy is written over it.
  const text = JSON.stringify({ rev, savedAt: now, writer, marks, claudeAt, restored: how.restored ? rev : from.restored, doc: withSeq(sanitizeDoc(doc), highId(from.doc)) })
  const size = Buffer.byteLength(text)
  if (size > MAX_BOARD_BYTES) throw new BoardTooBigError('the board is over 4 MB')
  if (writer === 'claude' && size > MAX_BOARD_BYTES - JAKES_ROOM) throw new BoardTooBigError('the board has no room left for Claude')
  const due = from.etag !== null && (how.keep ?? (from.writer !== writer || Math.floor(from.savedAt / HOUR) !== Math.floor(now / HOUR)))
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
    if (last && cur.marks.includes(mark)) return last
    const { doc, result } = change(cur.doc)
    if (doc === cur.doc) return { result, rev: cur.rev }
    last = { result, rev: cur.rev + 1 }
    try {
      await save(s, cur, doc, { writer: 'claude', mark, now })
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
    // Landed after all, as the rev after `baseRev`: whatever came on top of it is for the next pull to merge.
    if (i > 0 && cur.marks.includes(mark)) return { ok: true, rev: baseRev + 1 }
    // Revs only go up, so this is not the board the browser knew: it was lost, or lost and started again. Merging with it would delete rows.
    if (cur.rev < baseRev) throw new BoardFileError('missing', 'the stored board is older than the copy it was sent')
    if (cur.rev !== baseRev) return { ok: false, board: { rev: cur.rev, savedAt: cur.savedAt, doc: cur.doc, claudeAt: cur.claudeAt, restored: cur.restored } }
    try {
      return { ok: true, rev: await save(s, cur, doc, { writer: 'jake', mark, now }) }
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err
    }
  }
  throw new ConflictError('the board kept changing')
}

/* --------------------------------------------------------------- history */

/** One replaced copy: when it was saved, and as which rev. `id` is its file name without the ending. */
export type Past = { id: string; path: string; savedAt: number; rev: number }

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
    if (m && Number.isFinite(savedAt)) out.push({ id: path.slice(HISTORY_PREFIX.length, -'.json'.length), path, savedAt, rev: Number(m[4]) })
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

/** One kept copy, or null if there is none by that id. The id is looked up in the list, never made into a path. */
export async function readPast(s: FileStore, id: string): Promise<Board | null> {
  const past = (await listHistory(s)).find((p) => p.id === id)
  const file = past && (await s.read(past.path))
  if (!file) return null
  try {
    const { rev, savedAt, doc, claudeAt, restored } = parse(file.text)
    return { rev, savedAt, doc, claudeAt, restored }
  } catch {
    throw new BoardFileError('past', 'that copy is damaged')
  }
}

/* --------------------------------------------------------------- restore */

/** Keeps a damaged file to look at later. Not twice over, or a store that takes this write and no other would fill up with copies. */
export async function setAside(s: FileStore, prefix: string, text: string, now: number): Promise<void> {
  const kept = text || 'the file was empty' // Blob refuses to store nothing
  const last = (await s.list(prefix)).at(-1)
  if (last && (await s.read(last))?.text === kept) return
  const path = `${prefix}${new Date(now).toISOString().replaceAll(':', '-')}.json`
  try {
    await s.write(path, kept, null)
  } catch (err) {
    if (!(err instanceof ConflictError) || (await s.read(path))?.text !== kept) throw err
  }
}

/** What a restore goes over: the board, or `lost` with nothing to keep. A damaged one is put aside first. */
async function loadToReplace(s: FileStore, now: number): Promise<{ cur: Loaded; lost: boolean }> {
  let bad: { text: string; etag: string } | null = null
  for (let i = 0; i < TRIES; i++) {
    const file = await s.read(BOARD_PATH)
    if (!file) return { cur: NOTHING, lost: true }
    try {
      return { cur: { ...parse(file.text), ...file }, lost: false }
    } catch {
      // One cut-short answer must not cost a good board: the same copy has to read damaged twice.
      if (bad?.etag === file.etag && bad.text === file.text) {
        await setAside(s, BOARD_PARKED_PREFIX, file.text, now)
        return { cur: { ...NOTHING, etag: file.etag }, lost: true }
      }
      bad = file
    }
  }
  throw new ConflictError('the board kept changing')
}

/**
 * Puts a kept copy back as the newest board, over whatever is there: the only
 * way back from a lost or damaged one, and only ever because Jake asked. The
 * board it replaces is kept, so a restore can be undone by another.
 *
 * The new rev is above every rev in the history and above `knownRev`, the one
 * the asking browser holds. After a loss other devices may hold a higher one
 * still, so it goes well past: a rev must never come round twice, or a device
 * would take this board for one it knew. Null if there is no copy by that id.
 */
export async function restoreBoard(s: FileStore, id: string, knownRev: number, now: number): Promise<Board | null> {
  const copy = await readPast(s, id)
  if (!copy) return null
  const mark = randomUUID()
  let last: Board | null = null
  for (let i = 0; i < TRIES; i++) {
    const { cur, lost } = await loadToReplace(s, now)
    if (last && cur.marks.includes(mark)) return last
    const past = (await listHistory(s)).map((p) => p.rev)
    const rev = Math.max(cur.rev, knownRev, ...past) + (lost || cur.rev < knownRev ? LOST_GAP : 1)
    last = { rev, savedAt: now, doc: copy.doc, claudeAt: cur.claudeAt ?? copy.claudeAt, restored: rev }
    try {
      await save(s, cur, copy.doc, { writer: 'jake', mark, now, rev, keep: !lost, restored: copy })
      return last
    } catch (err) {
      if (!(err instanceof ConflictError)) throw err
    }
  }
  throw new ConflictError('the board kept changing')
}
