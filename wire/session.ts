import { AuthError, issueSession, readSessionToken, SESSION_TTL, type Held } from './auth.js'
import { AuthStateError, endSignIn, isSignedIn, startSession, touchSignIn, tryPassphrase } from './authState.js'
import { notSetUp, type Wire } from './env.js'
import { json, readText } from './http.js'

/*
 * The browser's way in: the same passphrase, posted to /api/session, for a
 * cookie no script can read. The app's own routes ask `readSession` who is
 * calling, and `fromHere` before any write.
 */

// `__Host-`: the browser takes it only when Secure, for this host alone and the whole site.
const COOKIE = '__Host-vault'
const RENEW_AFTER = 24 * 60 * 60
const MAX_BODY = 4096

const seconds = (wire: Wire) => Math.floor((wire.now?.() ?? Date.now()) / 1000)

/** A `Set-Cookie` that takes the cookie away. */
export const SIGNED_OUT = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`

async function cookieFor(wire: Wire, held: Held): Promise<string> {
  return `${COOKIE}=${await issueSession(wire.keys, wire.origin, held, seconds(wire))}; Path=/; Max-Age=${SESSION_TTL}; HttpOnly; Secure; SameSite=Strict`
}

/** True only for a request sent by VAULT's own pages. Every write by cookie needs it. */
export function fromHere(req: Request, wire: Wire): boolean {
  return req.headers.get('origin') === wire.origin
}

/** `Chrome on Windows`: enough to know a device by in the list of sign-ins. */
export function deviceLabel(userAgent: string): string {
  const pick = (names: [RegExp, string][]) => names.find(([re]) => re.test(userAgent))?.[1]
  const browser = pick([[/Edg/, 'Edge'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]) ?? 'a browser'
  const system = pick([[/Android/, 'Android'], [/iPhone|iPad/, 'iOS'], [/Windows/, 'Windows'], [/Mac OS/, 'macOS'], [/CrOS/, 'ChromeOS'], [/Linux/, 'Linux']])
  return system ? `${browser} on ${system}` : browser
}

/**
 * /api/session. GET: `{ setUp, signedIn }`, the one answer that is 200 with
 * nothing set up, so the app knows whether to offer the online board at all.
 * POST `{ passphrase }`: 200 and the cookie, 401 wrong, 429 locked. DELETE:
 * signs this browser out, and is no error when it was out already.
 */
export async function handleSession(req: Request, wire: Wire | null): Promise<Response> {
  if (req.method === 'GET' && !wire) return json({ setUp: false, signedIn: false })
  if (!wire) return notSetUp()
  if (!['GET', 'POST', 'DELETE'].includes(req.method)) return json({ error: 'no such method' }, 405, { Allow: 'GET, POST, DELETE' })
  if (req.method !== 'GET' && !fromHere(req, wire)) return json({ error: 'not from here' }, 403)
  if (req.method !== 'POST') return getOrEnd(req, wire)
  let given: unknown
  try {
    given = (JSON.parse((await readText(req, MAX_BODY)) ?? '') as { passphrase?: unknown } | null)?.passphrase
  } catch {
    given = undefined
  }
  if (typeof given !== 'string' || !given) return json({ error: 'no passphrase' }, 400)
  try {
    const now = wire.now?.() ?? Date.now()
    const tried = await tryPassphrase(wire.store, given, wire.passphrase, now)
    if (!tried.ok) {
      const wait = Math.ceil(tried.lockedFor / 1000)
      return wait ? json({ error: 'locked', retryAfter: wait }, 429, { 'Retry-After': String(wait) }) : json({ error: 'wrong passphrase' }, 401)
    }
    const held = await startSession(wire.store, tried.version, deviceLabel(req.headers.get('user-agent') ?? ''), now)
    if (!held) return json({ error: 'sign in again' }, 401)
    return json({ ok: true }, 200, { 'Set-Cookie': await cookieFor(wire, held) })
  } catch (err) {
    if (err instanceof AuthStateError) return json({ error: 'unavailable' }, 503)
    throw err
  }
}

async function getOrEnd(req: Request, wire: Wire): Promise<Response> {
  const who = await readSession(req, wire)
  if (req.method === 'GET') return json({ setUp: true, signedIn: who !== null }, 200, who?.setCookie ? { 'Set-Cookie': who.setCookie } : {})
  if (who) await endSignIn(wire.store, who.id, wire.now?.() ?? Date.now())
  return json({ ok: true }, 200, { 'Set-Cookie': SIGNED_OUT })
}

/**
 * Who is calling, by cookie: null if nobody. `setCookie`, when there is one, goes
 * on the answer and keeps the sign-in alive for another 30 days. Throws
 * AuthStateError when that cannot be known: answer 503.
 */
export async function readSession(req: Request, wire: Wire): Promise<{ id: string; setCookie: string | null } | null> {
  const token = (req.headers.get('cookie') ?? '')
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1)
  if (!token) return null
  let held: Held & { iat: number }
  try {
    held = await readSessionToken(wire.keys, token, wire.origin, seconds(wire))
  } catch (err) {
    if (err instanceof AuthError) return null
    throw err
  }
  const now = wire.now?.() ?? Date.now()
  const old = seconds(wire) - held.iat >= RENEW_AFTER
  const live = old ? await touchSignIn(wire.store, held, now) : await isSignedIn(wire.store, held, now)
  if (!live) return null
  return { id: held.sid, setCookie: old ? await cookieFor(wire, { sid: held.sid, v: held.v }) : null }
}
