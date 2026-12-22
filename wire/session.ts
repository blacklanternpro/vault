import { AuthError, issueSession, readSessionToken, SESSION_TTL, type Held } from './auth.js'
import { AuthStateError, isSignedIn, startSession, touchSignIn, tryPassphrase } from './authState.js'
import { notSetUp, type Wire } from './env.js'

/*
 * The browser's way in: the same passphrase, posted to /api/session, for a
 * cookie no script can read. The app's own routes ask `readSession` who is
 * calling, and `fromHere` before any write.
 */

// `__Host-`: the browser takes it only when Secure, for this host alone and the whole site.
const COOKIE = '__Host-vault'
const RENEW_AFTER = 24 * 60 * 60
const MAX_BODY = 4096

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } })
}

const seconds = (wire: Wire) => Math.floor((wire.now?.() ?? Date.now()) / 1000)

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

/** POST /api/session `{ passphrase }`: 200 and the cookie, 401 wrong, 429 locked. */
export async function handleSession(req: Request, wire: Wire | null): Promise<Response> {
  if (!wire) return notSetUp()
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405, { Allow: 'POST' })
  if (!fromHere(req, wire)) return json({ error: 'not from here' }, 403)
  let given: unknown
  try {
    const text = await req.text()
    given = text.length <= MAX_BODY ? (JSON.parse(text) as { passphrase?: unknown } | null)?.passphrase : undefined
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
