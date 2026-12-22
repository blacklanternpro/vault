import { DOC_SCHEMA, sanitizeDoc } from '../src/model/doc.js'
import type { Doc } from '../src/model/types.js'
import { AuthStateError, endSignIn, liftLock, listSignIns, lockedUntil } from './authState.js'
import { notSetUp, type Wire } from './env.js'
import { json, readText } from './http.js'
import { handleOAuth } from './oauth.js'
import { fromHere, handleSession, readSession, SIGNED_OUT } from './session.js'
import { BoardFileError, BoardTooBigError, listHistory, MAX_BOARD_BYTES, putBoard, readBoard, readPast, restoreBoard, type Board, type Past } from './store.js'

/*
 * The app's own routes, for VAULT's pages in a browser that is signed in. Each
 * file in api/ is one line over `serve`; vercel.json maps the addresses:
 *
 *   GET    /api/board?base=<rev>       { rev, savedAt, doc, restored, schema }
 *   PUT    /api/board                  { base, doc, schema } -> { rev }, or 409 and the current copy
 *   GET    /api/history                { copies: [{ id, savedAt, rev }] }, newest first
 *   GET    /api/history/<id>           one copy, as /api/board gives it
 *   POST   /api/restore                { id, base } -> the board as it is now
 *   GET    /api/session                { setUp, signedIn }
 *   POST   /api/session                { passphrase }: sign in. DELETE: sign out
 *   GET    /api/signins                { signIns: [{ id, label, claude, createdAt, lastUsed, here }], lockedUntil, claudeAt }
 *   DELETE /api/signins/<id>           ends that one
 *   POST   /api/unlock                 lifts the lock on new sign-ins
 *
 * `claude` is true for a connector's sign-in, false for a browser's; `claudeAt`
 * is when one last changed the board, null for never or when that cannot be read.
 *
 * `base` is the rev the browser last agreed on, 0 if none. It is how a lost
 * board is told from a new one, so a browser that has one must always say it.
 *
 * In this order: 503 not set up, 405, 403 a write from another site, 401 not
 * signed in, 413 too big, 400 not understood. Then 404 no such thing, 409 the
 * board moved on, 410 it is lost or damaged (with the newest kept copy), 422
 * the page or the copy cannot be used, 503 try later.
 */

type Who = NonNullable<Awaited<ReturnType<typeof readSession>>>
type Act = (req: Request, wire: Wire, who: Who) => Promise<Response>

const nowOf = (wire: Wire) => wire.now?.() ?? Date.now()
const idOf = (req: Request) => new URL(req.url).searchParams.get('id') ?? ''
const shown = ({ rev, savedAt, doc, restored }: Board) => ({ rev, savedAt, doc, restored, schema: DOC_SCHEMA })
const named = ({ id, savedAt, rev }: Past) => ({ id, savedAt, rev })

/** A request that cannot be used as it stands. */
class BadRequest extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** A rev as a browser may hold one. The ceiling keeps a made-up one from pushing the count past what a number holds. */
function revFrom(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 2 ** 40) throw new BadRequest(400, 'no base rev')
  return value
}

async function readJson(req: Request, max: number): Promise<Record<string, unknown>> {
  const text = await readText(req, max)
  if (text === null) throw new BadRequest(413, max === MAX_BOARD_BYTES ? 'the board is over 4 MB' : 'too big')
  try {
    const body: unknown = JSON.parse(text)
    if (body && typeof body === 'object') return body as Record<string, unknown>
  } catch {
    // Falls through: the reason could quote the body.
  }
  throw new BadRequest(400, 'not JSON')
}

/* ----------------------------------------------------------------- board */

const getBoard: Act = async (req, wire) => {
  const given = new URL(req.url).searchParams.get('base')
  const base = given === null ? 0 : revFrom(/^\d+$/.test(given) ? Number(given) : null)
  const board = await readBoard(wire.store)
  // Revs only go up: this is not the board the browser knew.
  if (board.rev < base) throw new BoardFileError('missing', 'the stored board is older than the browser')
  return json(shown(board))
}

const LISTS = ['nodes', 'notes', 'events'] as const

const saveBoard: Act = async (req, wire) => {
  const body = await readJson(req, MAX_BOARD_BYTES)
  // An older page would strip the fields it does not know; a newer one has fields this server would strip.
  if (typeof body.schema !== 'number' || body.schema < DOC_SCHEMA) throw new BadRequest(422, 'this page is older than the online board. reload it')
  if (body.schema > DOC_SCHEMA) throw new BadRequest(422, 'this page is newer than the online board. try again in a minute')
  const base = revFrom(body.base)
  let doc: Doc
  try {
    // A missing list would be repaired to an empty one, and that reads as "everything was deleted".
    if (!LISTS.every((k) => Array.isArray((body.doc as Record<string, unknown>)[k]))) throw new Error('not a board')
    doc = sanitizeDoc(body.doc)
  } catch {
    throw new BadRequest(400, 'not a board')
  }
  const put = await putBoard(wire.store, doc, base, nowOf(wire))
  return put.ok ? json({ rev: put.rev }) : json({ error: 'the online board is newer', ...shown(put.board) }, 409)
}

/* --------------------------------------------------------------- history */

const noCopy = () => json({ error: 'no such copy' }, 404)

const getHistory: Act = async (req, wire) => {
  const id = idOf(req)
  if (!id) return json({ copies: (await listHistory(wire.store)).map(named) })
  const past = await readPast(wire.store, id)
  return past ? json(shown(past)) : noCopy()
}

const restore: Act = async (req, wire) => {
  const body = await readJson(req, 4096)
  const base = revFrom(body.base ?? 0)
  const board = typeof body.id === 'string' ? await restoreBoard(wire.store, body.id, base, nowOf(wire)) : null
  return board ? json(shown(board)) : noCopy()
}

/* -------------------------------------------------------------- sign-ins */

const getSignIns: Act = async (_req, wire, who) => {
  const now = nowOf(wire)
  const signIns = (await listSignIns(wire.store, now)).map((x) => ({ ...x, here: x.id === who.id }))
  // A lost board must not hide who is signed in.
  const claudeAt = await readBoard(wire.store).then((b) => b.claudeAt, () => null)
  return json({ signIns, lockedUntil: await lockedUntil(wire.store, now), claudeAt })
}

const deleteSignIn: Act = async (req, wire, who) => {
  const id = idOf(req)
  if (!(await endSignIn(wire.store, id, nowOf(wire)))) return json({ error: 'no such sign-in' }, 404)
  return json({ ok: true }, 200, id === who.id ? { 'Set-Cookie': SIGNED_OUT } : {})
}

const unlock: Act = async (_req, wire) => {
  await liftLock(wire.store, nowOf(wire))
  return json({ ok: true })
}

/* ---------------------------------------------------------------- router */

const ROUTES = {
  board: { GET: getBoard, PUT: saveBoard },
  history: { GET: getHistory },
  restore: { POST: restore },
  signins: { GET: getSignIns, DELETE: deleteSignIn },
  unlock: { POST: unlock },
} satisfies Record<string, Record<string, Act>>

/** What went wrong, in words that quote nothing. Only the kind of an unexpected error is logged: its message could hold anything. */
async function explain(err: unknown, wire: Wire): Promise<Response> {
  if (err instanceof BadRequest) return json({ error: err.message }, err.status)
  if (err instanceof BoardTooBigError) return json({ error: 'the board is over 4 MB' }, 413)
  if (err instanceof BoardFileError) {
    if (err.kind === 'past') return json({ error: 'that copy is damaged' }, 422)
    try {
      const [newest] = await listHistory(wire.store)
      return json({ error: `the online board is ${err.kind}`, newest: newest ? named(newest) : null }, 410)
    } catch {
      // The store went away meanwhile.
    }
  } else if (!(err instanceof AuthStateError)) console.error('vault api:', err instanceof Error ? err.constructor.name : typeof err)
  return json({ error: 'unavailable' }, 503)
}

async function handle(route: keyof typeof ROUTES, req: Request, wire: Wire | null): Promise<Response> {
  if (!wire) return notSetUp()
  const acts: Record<string, Act> = ROUTES[route]
  if (!Object.hasOwn(acts, req.method)) return json({ error: 'no such method' }, 405, { Allow: Object.keys(acts).join(', ') })
  if (req.method !== 'GET' && !fromHere(req, wire)) return json({ error: 'not from here' }, 403)
  let who: Who | null = null
  let res: Response
  try {
    who = await readSession(req, wire)
    if (!who) return json({ error: 'not signed in' }, 401)
    res = await acts[req.method](req, wire, who)
  } catch (err) {
    res = await explain(err, wire)
  }
  if (who?.setCookie && !res.headers.has('Set-Cookie')) res.headers.set('Set-Cookie', who.setCookie)
  return res
}

/** One per file in api/. `op` comes from the rewrites in vercel.json. */
export async function serve(fn: 'board' | 'history' | 'session' | 'oauth', req: Request, wire: Wire | null): Promise<Response> {
  const op = new URL(req.url).searchParams.get('op')
  if (fn === 'oauth') return handleOAuth(req, op, wire)
  if (fn === 'board') return handle('board', req, wire)
  if (fn === 'history') return handle(op === 'restore' ? 'restore' : 'history', req, wire)
  if (op === 'signins' || op === 'unlock') return handle(op, req, wire)
  try {
    return await handleSession(req, wire)
  } catch (err) {
    if (!wire) throw err
    return explain(err, wire)
  }
}
