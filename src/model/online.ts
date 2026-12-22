import type { PullResult, PushResult } from './bridge.js'
import { DOC_SCHEMA, sanitizeDoc } from './doc.js'
import type { Doc } from './types.js'

/*
 * The browser side of the online board: the routes of wire/api.ts, on this
 * page's own address, by a cookie no script can read. Nothing here keeps, logs
 * or repeats a passphrase: it is handed on once and forgotten.
 *
 * Every failure is an `OnlineError` whose `kind` says what Jake can do about
 * it; the words for each are the home's (src/home/onlineWords.ts). None of
 * them stops work on this browser's own copy.
 */

/** Whether this browser syncs with the online board, and since when it was last told to (a new `at` starts a stopped tab again). */
export const ONLINE_KEY = 'vault:online'
/** The last doc this browser and the online board both had (bridge.ts `readBridgeBase` under this key). */
export const ONLINE_BASE_KEY = 'vault:online-base'

/**
 * `auth`: not signed in, or that sign-in was ended. `lost`, `damaged`: the
 * stored board. `big`: over the 4 MB a board may be. `old-page`, `new-page`:
 * the page and the server are on different board formats. `copy`: a kept copy
 * cannot be opened. `offline`: no answer at all. `away`: an answer that is no
 * use. `not-set-up`: this site has no online board.
 */
export type OnlineTrouble = 'auth' | 'lost' | 'damaged' | 'big' | 'old-page' | 'new-page' | 'copy' | 'offline' | 'away' | 'not-set-up'

/** One copy the online board keeps of itself. */
export type OnlineCopy = { id: string; savedAt: number; rev: number }
export type OnlineSignIn = { id: string; label: string; claude: boolean; createdAt: number; lastUsed: number; here: boolean }
/** `restored`: the rev a kept copy last came back as, 0 for never. */
export type OnlineBoard = PullResult & { restored: number }

export class OnlineError extends Error {
  readonly kind: OnlineTrouble
  /** With `lost` and `damaged`: the newest copy kept, if there is one. */
  readonly newest: OnlineCopy | null
  constructor(kind: OnlineTrouble, newest: OnlineCopy | null = null) {
    super(`online: ${kind}`)
    this.kind = kind
    this.newest = newest
  }
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

function copyFrom(raw: unknown): OnlineCopy | null {
  const c = (raw ?? {}) as Partial<OnlineCopy>
  return typeof c.id === 'string' && c.id ? { id: c.id, savedAt: num(c.savedAt), rev: num(c.rev) } : null
}

type Answer = { status: number; body: Record<string, unknown> }

/** One call. Resolves for a 2xx and for the statuses in `also`; anything else is an OnlineError. */
async function ask(path: string, { method = 'GET', body, also = [], ms = 20_000 }: { method?: string; body?: unknown; also?: number[]; ms?: number } = {}): Promise<Answer> {
  let res: Response
  let text: string
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(ms),
      ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
    text = await res.text()
  } catch {
    throw new OnlineError('offline')
  }
  let said: Record<string, unknown> | null = null
  try {
    const raw: unknown = JSON.parse(text)
    if (raw && typeof raw === 'object') said = raw as Record<string, unknown>
  } catch {
    /* a page, or `not set up` */
  }
  if (said && (res.ok || also.includes(res.status))) return { status: res.status, body: said }
  const word = typeof said?.error === 'string' ? said.error : ''
  switch (res.status) {
    case 401:
      throw new OnlineError('auth')
    case 410:
      throw new OnlineError(word.includes('damaged') ? 'damaged' : 'lost', copyFrom(said?.newest))
    case 413:
      throw new OnlineError('big')
    case 422:
      throw new OnlineError(word.includes('older') ? 'old-page' : word.includes('newer') ? 'new-page' : 'copy')
    case 404:
      throw new OnlineError(said ? 'copy' : 'not-set-up')
    case 503:
      throw new OnlineError(text.trim() === 'not set up' ? 'not-set-up' : 'away')
  }
  // A page where there should be an answer: this site is served with no functions behind it.
  throw new OnlineError(res.ok ? 'not-set-up' : 'away')
}

/** Whether this site has an online board, and whether this browser is signed in to it. A site with no functions at all has none. */
export async function onlineSession(): Promise<{ setUp: boolean; signedIn: boolean }> {
  try {
    const { body } = await ask('/api/session')
    return { setUp: body.setUp === true, signedIn: body.signedIn === true }
  } catch (err) {
    if (err instanceof OnlineError && err.kind === 'not-set-up') return { setUp: false, signedIn: false }
    throw err
  }
}

/** Signs this browser in. `lockedFor`: seconds until another try counts, 0 for a plain wrong one. */
export async function onlineSignIn(passphrase: string): Promise<{ ok: true } | { ok: false; lockedFor: number }> {
  const { status, body } = await ask('/api/session', { method: 'POST', body: { passphrase }, also: [400, 401, 429] })
  return status === 200 ? { ok: true } : { ok: false, lockedFor: status === 429 ? num(body.retryAfter) || 60 : 0 }
}

export async function onlineSignOut(): Promise<void> {
  await ask('/api/session', { method: 'DELETE' })
}

/** A board this page can read whole; one in another format is not taken at all. */
function boardFrom(body: Record<string, unknown>): OnlineBoard {
  if (typeof body.schema !== 'number' || typeof body.rev !== 'number') throw new OnlineError('away')
  if (body.schema !== DOC_SCHEMA) throw new OnlineError(body.schema > DOC_SCHEMA ? 'old-page' : 'new-page')
  try {
    return { doc: sanitizeDoc(body.doc), savedAt: num(body.savedAt), rev: body.rev, restored: num(body.restored) }
  } catch {
    throw new OnlineError('away')
  }
}

/** `base`: the rev last agreed on, if any: it is how a lost board is told from a new one. */
export async function pullOnline(base?: number): Promise<OnlineBoard> {
  return boardFrom((await ask(base ? `/api/board?base=${base}` : '/api/board')).body)
}

/** Saves over `base`; refused when the online board has moved on, with what is there now. */
export async function pushOnline(doc: Doc, base: number): Promise<Exclude<PushResult, { conflict: false }> & { board?: OnlineBoard }> {
  const { status, body } = await ask('/api/board', { method: 'PUT', body: { base, doc, schema: DOC_SCHEMA }, also: [409] })
  if (status === 409) {
    const board = boardFrom(body)
    return { ok: false, conflict: true, doc: board.doc, savedAt: board.savedAt, rev: board.rev, board }
  }
  if (typeof body.rev !== 'number') throw new OnlineError('away')
  return { ok: true, savedAt: Date.now(), rev: body.rev }
}

/** Who is signed in, until when new sign-ins are locked (0: they are not), and when Claude last changed the board. */
export async function onlineSignIns(): Promise<{ signIns: OnlineSignIn[]; lockedUntil: number; claudeAt: number | null }> {
  const { body } = await ask('/api/signins')
  const list = Array.isArray(body.signIns) ? (body.signIns as Partial<OnlineSignIn>[]) : []
  return {
    signIns: list.flatMap((s) => (typeof s.id === 'string' ? [{ id: s.id, label: String(s.label ?? ''), claude: s.claude === true, createdAt: num(s.createdAt), lastUsed: num(s.lastUsed), here: s.here === true }] : [])),
    lockedUntil: num(body.lockedUntil),
    claudeAt: num(body.claudeAt) || null,
  }
}

/** Ends one sign-in. One that is gone already is no error. */
export async function endOnlineSignIn(id: string): Promise<void> {
  await ask(`/api/signins/${encodeURIComponent(id)}`, { method: 'DELETE', also: [404] })
}

export async function unlockOnline(): Promise<void> {
  await ask('/api/unlock', { method: 'POST' })
}

export async function onlineCopies(): Promise<OnlineCopy[]> {
  const { body } = await ask('/api/history')
  return Array.isArray(body.copies) ? body.copies.flatMap((c) => copyFrom(c) ?? []) : []
}

/** Puts a kept copy back as the online board. `base` as for `pullOnline`. */
export async function restoreOnline(id: string, base = 0): Promise<OnlineBoard> {
  return boardFrom((await ask('/api/restore', { method: 'POST', body: { id, base } })).body)
}

/* ------------------------------------------------------------ the switch */

export type OnlineSettings = { on: boolean; at: number }

export function readOnlineSettings(): OnlineSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(ONLINE_KEY) ?? 'null') as Partial<OnlineSettings> | null
    return { on: raw?.on === true, at: num(raw?.at) }
  } catch {
    return { on: false, at: 0 }
  }
}

export function writeOnlineSettings(settings: OnlineSettings): void {
  try {
    localStorage.setItem(ONLINE_KEY, JSON.stringify(settings))
  } catch {
    /* private mode: on for as long as the tab is */
  }
}
