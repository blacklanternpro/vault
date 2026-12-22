import { randomUUID } from 'node:crypto'
import { passphraseMatches, REFRESH_TTL, SESSION_TTL, type Held } from './auth.js'
import { ConflictError, setAside, type FileStore } from './store.js'

/*
 * The half of sign-in that has to be remembered: wrong guesses and the lock,
 * codes already used, and who is signed in. One file, `vault/auth.json`, changed
 * only over the copy that was read, so two function instances cannot disagree.
 *
 * It fails closed. If the file cannot be reached or will not take a write,
 * every question here throws AuthStateError and the caller refuses. If it is
 * reached but makes no sense, it is put aside under PARKED_PREFIX and a new one
 * takes its place: everyone signed out, and new sign-ins locked for 15 minutes,
 * so that damage is never a way to more guesses. Times are in ms.
 */

export const AUTH_PATH = 'vault/auth.json'
export const PARKED_PREFIX = 'vault/auth-unreadable-'

const MIN = 60 * 1000
const DAY = 24 * 60 * MIN
export const MAX_WRONG = 5
export const WRONG_WINDOW = 15 * MIN
const FIRST_LOCK = 15 * MIN
const LONGEST_LOCK = DAY
/** A sign-in unused this long has no live token left (plus an hour for clocks that differ). */
const IDLE = Math.max(REFRESH_TTL, SESSION_TTL) * 1000 + 60 * MIN
/** Used codes are remembered well past their minute, for the same reason. */
const CODE_MEMORY = 15 * MIN
/** A sign-in noted as used this recently is not noted again. */
const TOUCH_AFTER = DAY
/** How long the token just swapped may be sent again. A phone that lost the answer tries once more. */
const RETRY = MIN
/** Enough to watch five racing guesses land and then see the lock. */
const TRIES = 6

export class AuthStateError extends Error {
  override name = 'AuthStateError'
}

/** `claude`: it came through the connector (it holds a refresh token), not a browser. */
export type SignIn = { id: string; label: string; claude: boolean; createdAt: number; lastUsed: number }

type AuthFile = {
  /** Raised to end every sign-in at once. */
  version: number
  /** Attempts in the window, how many locks in a row, and when the current one ends. */
  failed: { at: number[]; locks: number; until: number }
  codes: { id: string; at: number }[]
  /** `refresh` is the id of the one refresh token that still works; a browser has none. `was` is the one it took over from, and when. */
  signIns: (Omit<SignIn, 'claude'> & { refresh: string | null; was?: { id: string; at: number } })[]
}

/** What a damaged file gives way to. The time is a version no earlier token or code can carry. */
const startedOver = (now: number): AuthFile => ({ version: now, failed: { at: [], locks: 1, until: now + FIRST_LOCK }, codes: [], signIns: [] })

const fresh = (): AuthFile => ({ version: 1, failed: { at: [], locks: 0, until: 0 }, codes: [], signIns: [] })

/* ------------------------------------------------------- reading, writing */

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0
const isStr = (v: unknown): v is string => typeof v === 'string'

/** Nothing is repaired here: a missing count or lock must never read as "none". */
function isAuthFile(raw: unknown): raw is AuthFile & { mark: string } {
  const f = raw as AuthFile & { mark: unknown }
  return (
    isNum(f.version) &&
    isStr(f.mark) &&
    f.failed.at.every(isNum) &&
    isNum(f.failed.locks) &&
    isNum(f.failed.until) &&
    f.codes.every((c) => isStr(c.id) && isNum(c.at)) &&
    f.signIns.every((x) => isStr(x.id) && isStr(x.label) && isNum(x.createdAt) && isNum(x.lastUsed) && (x.refresh === null || isStr(x.refresh)) && (x.was === undefined || (isStr(x.was.id) && isNum(x.was.at))))
  )
}

type Loaded = { file: AuthFile; mark: string; etag: string | null }

/** Null if the text is not a whole sign-in file. */
function parse(text: string): { file: AuthFile; mark: string } | null {
  try {
    const raw: unknown = JSON.parse(text)
    if (!isAuthFile(raw)) return null
    const { mark, ...file } = raw
    return { file, mark }
  } catch {
    return null
  }
}

async function load(s: FileStore, now: number): Promise<Loaded> {
  try {
    let bad: { text: string; etag: string } | null = null
    for (let i = 0; i < TRIES; i++) {
      const got = await s.read(AUTH_PATH)
      if (!got) return { file: fresh(), mark: '', etag: null }
      const good = parse(got.text)
      if (good) return { ...good, etag: got.etag }
      // Starting over signs everyone out, so one bad answer is not enough: the same copy must read the same way twice.
      if (bad?.etag !== got.etag || bad.text !== got.text) {
        bad = got
        continue
      }
      await setAside(s, PARKED_PREFIX, got.text, now)
      const next = { file: startedOver(now), mark: randomUUID() }
      try {
        return { ...next, etag: await s.write(AUTH_PATH, JSON.stringify({ ...next.file, mark: next.mark }), got.etag) }
      } catch (err) {
        // Another instance started over first. Theirs may have been used since, so read it.
        if (!(err instanceof ConflictError)) throw err
        bad = null
      }
    }
  } catch {
    // The reason could quote the file, so it stays here.
  }
  throw new AuthStateError('the sign-in state could not be read')
}

/**
 * Read, change, write if nobody else has; if somebody has, start over on their
 * copy. `step` may run several times, so it must not do anything but answer.
 * Handing the file back unchanged writes nothing.
 */
async function change<T>(s: FileStore, now: number, step: (file: AuthFile) => { file: AuthFile; result: T }): Promise<T> {
  const mark = randomUUID()
  let last: { result: T } | null = null
  for (let i = 0; i < TRIES; i++) {
    const cur = await load(s, now)
    // The refused write had landed after all: only its answer was lost. Without this, a refresh would look like a reuse of itself.
    if (last && cur.mark === mark) return last.result
    const { file, result } = step(cur.file)
    if (file === cur.file) return result
    last = { result }
    const tidy: AuthFile = {
      ...file,
      codes: file.codes.filter((c) => now - c.at < CODE_MEMORY),
      signIns: file.signIns.filter((x) => now - x.lastUsed < IDLE),
    }
    try {
      await s.write(AUTH_PATH, JSON.stringify({ ...tidy, mark }), cur.etag)
      return result
    } catch (err) {
      if (!(err instanceof ConflictError)) throw new AuthStateError('the sign-in state could not be written')
    }
  }
  throw new AuthStateError('the sign-in state kept changing')
}

/* ---------------------------------------------------------- the passphrase */

/** On a yes, `version` goes into whatever is issued. On a no, `lockedFor` is how long new sign-ins are shut, 0 if they are not. */
export type Attempt = { ok: true; version: number } | { ok: false; lockedFor: number }

/**
 * One guess. It is written down before it is compared, and the fifth in the
 * window writes the lock down too, so guesses arriving together are counted one
 * by one and at most five are ever compared. A right one wipes the count. An
 * empty one is a slip of the finger, not a guess: refused, and not counted.
 */
export async function tryPassphrase(s: FileStore, given: string, expected: string, now: number, matches: typeof passphraseMatches = passphraseMatches): Promise<Attempt> {
  if (!given) return { ok: false, lockedFor: 0 }
  const { counted, until } = await change(s, now, (file) => {
    const { failed } = file
    if (failed.until > now) return { file, result: { counted: false, until: failed.until } }
    const at = [...failed.at.filter((t) => now - t < WRONG_WINDOW), now]
    const next = at.length < MAX_WRONG ? { at, locks: failed.locks, until: 0 } : { at: [], locks: failed.locks + 1, until: now + Math.min(FIRST_LOCK * 2 ** failed.locks, LONGEST_LOCK) }
    return { file: { ...file, failed: next }, result: { counted: true, until: next.until } }
  })
  if (!counted || !matches(given, expected)) return { ok: false, lockedFor: Math.max(0, until - now) }
  const version = await change(s, now, (file) => ({ file: { ...file, failed: fresh().failed }, result: file.version }))
  return { ok: true, version }
}

/** When the lock on new sign-ins ends, 0 if there is none. */
export async function lockedUntil(s: FileStore, now: number): Promise<number> {
  const { until } = (await load(s, now)).file.failed
  return until > now ? until : 0
}

/** Lifts the lock and forgets the wrong guesses behind it. For someone already signed in: a stranger's guesses must not keep Jake off a new phone. */
export async function liftLock(s: FileStore, now: number): Promise<void> {
  await change(s, now, (file) => {
    const { at, locks, until } = file.failed
    return at.length || locks || until ? { file: { ...file, failed: fresh().failed }, result: null } : { file, result: null }
  })
}

/* ---------------------------------------------------------------- sign-ins */

/** Uses a code up and starts the sign-in it was for. Null if it was used before, or every sign-in was ended since. */
export async function redeemCode(s: FileStore, code: { jti: string; v: number; label: string }, now: number): Promise<(Held & { rid: string }) | null> {
  const sid = randomUUID()
  const rid = randomUUID()
  return change(s, now, (file) => {
    // Already there: this very call wrote it, and was told it had not.
    if (file.signIns.some((x) => x.id === sid)) return { file, result: { sid, rid, v: file.version } }
    if (code.v !== file.version || file.codes.some((c) => c.id === code.jti)) return { file, result: null }
    const signIn = { id: sid, label: code.label, createdAt: now, lastUsed: now, refresh: rid }
    return { file: { ...file, codes: [...file.codes, { id: code.jti, at: now }], signIns: [...file.signIns, signIn] }, result: { sid, rid, v: file.version } }
  })
}

/**
 * Swaps a refresh token for the next one, returning the new id. The token just
 * swapped may come again for a minute and gets the same new id: nothing is
 * written, so two instances cannot disagree and the minute cannot be stretched.
 * After that, or for any token before it, two parties hold it, so that whole
 * sign-in ends. A thief who gets in within the minute shares one token with the
 * owner, and the first of them to be a step behind ends it for both.
 */
export async function rotateRefresh(s: FileStore, held: Held & { rid: string }, now: number): Promise<string | null> {
  const rid = randomUUID()
  return change<string | null>(s, now, (file) => {
    const mine = held.v === file.version && file.signIns.find((x) => x.id === held.sid)
    if (!mine) return { file, result: null }
    if (mine.was?.id === held.rid && now - mine.was.at <= RETRY) return { file, result: mine.refresh }
    if (mine.refresh !== held.rid) return { file: { ...file, signIns: file.signIns.filter((x) => x !== mine) }, result: null }
    return { file: { ...file, signIns: file.signIns.map((x) => (x === mine ? { ...x, refresh: rid, was: { id: held.rid, at: now }, lastUsed: now } : x)) }, result: rid }
  })
}

/** Starts a browser's sign-in. Null if every sign-in was ended since the passphrase was given. */
export async function startSession(s: FileStore, version: number, label: string, now: number): Promise<Held | null> {
  const sid = randomUUID()
  return change<Held | null>(s, now, (file) => {
    if (version !== file.version) return { file, result: null }
    if (file.signIns.some((x) => x.id === sid)) return { file, result: { sid, v: version } }
    return { file: { ...file, signIns: [...file.signIns, { id: sid, label, createdAt: now, lastUsed: now, refresh: null }] }, result: { sid, v: version } }
  })
}

/** Whether a sign-in still stands. Ask on every request: an access token outlives its sign-in by up to an hour. */
export async function isSignedIn(s: FileStore, held: Held, now = Date.now()): Promise<boolean> {
  const { file } = await load(s, now)
  return held.v === file.version && file.signIns.some((x) => x.id === held.sid)
}

/** Notes that a sign-in was used, at most once a day, so many requests at once do not fight over the file. False if it has ended. */
export async function touchSignIn(s: FileStore, held: Held, now: number): Promise<boolean> {
  return change(s, now, (file) => {
    const mine = held.v === file.version && file.signIns.find((x) => x.id === held.sid)
    if (!mine) return { file, result: false }
    if (now - mine.lastUsed < TOUCH_AFTER) return { file, result: true }
    return { file: { ...file, signIns: file.signIns.map((x) => (x === mine ? { ...x, lastUsed: now } : x)) }, result: true }
  })
}

/** Who is signed in, newest first. */
export async function listSignIns(s: FileStore, now = Date.now()): Promise<SignIn[]> {
  const { file } = await load(s, now)
  return file.signIns.map(({ id, label, refresh, createdAt, lastUsed }) => ({ id, label, claude: refresh !== null, createdAt, lastUsed })).sort((a, b) => b.createdAt - a.createdAt)
}

/** Ends one sign-in. False if there was none by that id. */
export async function endSignIn(s: FileStore, id: string, now: number): Promise<boolean> {
  return change(s, now, (file) => {
    const signIns = file.signIns.filter((x) => x.id !== id)
    return signIns.length === file.signIns.length ? { file, result: false } : { file: { ...file, signIns }, result: true }
  })
}

/** Ends every sign-in, and any code still on its way. */
export async function endEverySignIn(s: FileStore, now: number): Promise<void> {
  await change(s, now, (file) => ({ file: { ...file, version: file.version + 1, signIns: [] }, result: null }))
}
