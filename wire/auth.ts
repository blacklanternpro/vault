import { createHash, hkdfSync, timingSafeEqual } from 'node:crypto'
import { jwtVerify, SignJWT, type JWTPayload } from 'jose'

/*
 * The pure half of sign-in: keys, comparisons, the redirect list, and the
 * signed tokens. One owner, one passphrase. Every token is a JWT signed with
 * HS256 under a key derived from VAULT_SECRET, one key per purpose, so a token
 * of one kind can never pass as another. Times here are in seconds, as in a JWT.
 *
 * A signature only proves VAULT made a token. Whether it still counts (a code
 * unused, a sign-in not ended) is in authState.ts, and callers must ask it.
 */

export const ACCESS_TTL = 60 * 60 // 1 hour
export const REFRESH_TTL = 30 * 24 * 60 * 60 // 30 days
export const CODE_TTL = 60 // 1 minute, used once
export const SESSION_TTL = 30 * 24 * 60 * 60 // 30 days, renewed on use
export const TXN_TTL = 10 * 60 // the passphrase page stays valid for 10 minutes
export const SCOPE = 'vault'

export type Purpose = 'client' | 'code' | 'access' | 'refresh' | 'txn' | 'session'

export class AuthError extends Error {
  /** The OAuth error code. */
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

/* ------------------------------------------------------------------ keys */

export type Keys = Record<Purpose, Uint8Array>

/** One HS256 key per purpose, derived from the one secret with HKDF. */
export function deriveKeys(secret: string): Keys {
  const key = (purpose: Purpose) => new Uint8Array(hkdfSync('sha256', secret, 'vault-wire', `vault/${purpose}/v1`, 32))
  return { client: key('client'), code: key('code'), access: key('access'), refresh: key('refresh'), txn: key('txn'), session: key('session') }
}

/* ------------------------------------------------------------ passphrase */

/** Constant-time: both sides are hashed first, so length leaks nothing either. */
export function passphraseMatches(given: string, expected: string): boolean {
  if (!expected) return false
  const a = createHash('sha256').update(given, 'utf8').digest()
  const b = createHash('sha256').update(expected, 'utf8').digest()
  return timingSafeEqual(a, b)
}

/* ------------------------------------------------------------------ PKCE */

export function s256(verifier: string): string {
  return createHash('sha256').update(verifier, 'ascii').digest('base64url')
}

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/

export function isChallenge(value: string): boolean {
  return CHALLENGE.test(value)
}

/** RFC 7636 §4.6, constant-time on the derived challenge. */
export function pkceMatches(verifier: string, challenge: string): boolean {
  if (!VERIFIER.test(verifier) || !CHALLENGE.test(challenge)) return false
  const a = Buffer.from(s256(verifier))
  const b = Buffer.from(challenge)
  return a.length === b.length && timingSafeEqual(a, b)
}

/* ------------------------------------------------------- redirect allow-list */

/** The hosted Claude apps' callbacks (web, desktop, mobile, Cowork). */
export const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']
/**
 * Hosts (and their subdomains) whose Client ID Metadata Documents we will
 * fetch. Anthropic doesn't document the hosted apps' CIMD URL (Claude Code's
 * is https://claude.ai/oauth/claude-code-client-metadata), so this is a
 * little wider than claude.ai. The redirect allow-list holds either way.
 */
export const CIMD_HOSTS = ['claude.ai', 'claude.com', 'anthropic.com']

export function cimdHostAllowed(hostname: string): boolean {
  return CIMD_HOSTS.some((h) => hostname === h || hostname.endsWith('.' + h))
}

function isLoopback(u: URL): boolean {
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]')
}

/**
 * The only places a code may ever be sent: Claude's two callbacks exactly, or
 * a loopback address (Claude Code, local testing). Everything else is refused,
 * whatever a client registered.
 */
export function redirectAllowed(uri: string): boolean {
  let u: URL
  try {
    u = new URL(uri)
  } catch {
    return false
  }
  if (u.hash || u.username || u.password) return false
  if (CLAUDE_CALLBACKS.includes(uri)) return true
  return isLoopback(u)
}

/** RFC 8252 §7.3: loopback redirects match with the port ignored; everything else exactly. */
export function redirectMatches(requested: string, registered: string): boolean {
  if (requested === registered) return true
  try {
    const a = new URL(requested)
    const b = new URL(registered)
    if (!isLoopback(a) || !isLoopback(b)) return false
    return a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search
  } catch {
    return false
  }
}

export function isLoopbackUri(uri: string): boolean {
  try {
    return isLoopback(new URL(uri))
  } catch {
    return false
  }
}

/* ------------------------------------------------------------ signed blobs */

async function sign(keys: Keys, purpose: Purpose, claims: JWTPayload, ttl: number | null, now: number): Promise<string> {
  const jwt = new SignJWT({ ...claims, use: purpose }).setProtectedHeader({ alg: 'HS256', typ: `vault-${purpose}` }).setIssuedAt(now)
  if (ttl != null) jwt.setExpirationTime(now + ttl)
  return jwt.sign(keys[purpose])
}

async function open<T extends JWTPayload>(keys: Keys, purpose: Purpose, token: string, now: number, extra: { audience?: string; issuer?: string } = {}): Promise<T> {
  try {
    const { payload, protectedHeader } = await jwtVerify(token, keys[purpose], { algorithms: ['HS256'], currentDate: new Date(now * 1000), ...extra })
    if (protectedHeader.typ !== `vault-${purpose}` || payload.use !== purpose) throw new Error('wrong kind of token')
    return payload as T
  } catch {
    throw new AuthError(purpose === 'client' ? 'invalid_client' : 'invalid_grant', `bad or expired ${purpose}`)
  }
}

/* ---- client ids (DCR): the registration itself, signed, handed back as the id */

export type Registration = { redirect_uris: string[]; client_name?: string }

export async function issueClientId(keys: Keys, reg: Registration, now: number): Promise<string> {
  return sign(keys, 'client', { r: reg.redirect_uris, n: reg.client_name ?? '', jti: crypto.randomUUID() }, null, now)
}

export async function readClientId(keys: Keys, clientId: string, now: number): Promise<Registration> {
  const p = await open<JWTPayload & { r?: unknown; n?: unknown }>(keys, 'client', clientId, now)
  if (!Array.isArray(p.r) || !p.r.every((u) => typeof u === 'string')) throw new AuthError('invalid_client', 'bad client id')
  return { redirect_uris: p.r as string[], client_name: typeof p.n === 'string' && p.n ? p.n : undefined }
}

/* ---- the passphrase page's transaction: the checked /authorize request, signed */

export type AuthRequest = { client_id: string; redirect_uri: string; code_challenge: string; state: string; resource: string; scope: string; label: string }

export async function issueTxn(keys: Keys, req: AuthRequest, now: number): Promise<string> {
  return sign(keys, 'txn', { ...req }, TXN_TTL, now)
}

export async function readTxn(keys: Keys, txn: string, now: number): Promise<AuthRequest> {
  const p = await open<JWTPayload & AuthRequest>(keys, 'txn', txn, now)
  return { client_id: p.client_id, redirect_uri: p.redirect_uri, code_challenge: p.code_challenge, state: p.state, resource: p.resource, scope: p.scope, label: p.label }
}

/* ---- authorization codes */

/** `jti` is what gets marked used; `v` is the version sign-ins had when the passphrase was given. */
export type CodeClaims = { jti: string; cid: string; ru: string; cc: string; res: string; scope: string; label: string; v: number }

export async function issueCode(keys: Keys, req: AuthRequest, version: number, now: number): Promise<string> {
  return sign(keys, 'code', { jti: crypto.randomUUID(), cid: req.client_id, ru: req.redirect_uri, cc: req.code_challenge, res: req.resource, scope: req.scope, label: req.label, v: version }, CODE_TTL, now)
}

export async function readCode(keys: Keys, code: string, now: number): Promise<CodeClaims> {
  return open<JWTPayload & CodeClaims>(keys, 'code', code, now)
}

/* ---- access + refresh tokens */

/** Which sign-in a token belongs to: its id, and the version it was made under. */
export type Held = { sid: string; v: number }

export type TokenResponse = { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }

export async function issueTokens(keys: Keys, opts: { issuer: string; resource: string; clientId: string; scope: string; held: Held; refreshId: string }, now: number): Promise<TokenResponse> {
  const both = { iss: opts.issuer, cid: opts.clientId, scope: opts.scope, ...opts.held }
  return {
    access_token: await sign(keys, 'access', { ...both, aud: opts.resource, sub: 'owner' }, ACCESS_TTL, now),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    refresh_token: await sign(keys, 'refresh', { ...both, res: opts.resource, rid: opts.refreshId }, REFRESH_TTL, now),
    scope: opts.scope,
  }
}

export type RefreshClaims = Held & { cid: string; scope: string; res: string; rid: string }

export async function readRefresh(keys: Keys, token: string, issuer: string, now: number): Promise<RefreshClaims> {
  return open<JWTPayload & RefreshClaims>(keys, 'refresh', token, now, { issuer })
}

export type AccessClaims = Held & { cid: string; scope: string; exp: number }

/** Checks signature, kind, issuer, audience (this resource) and expiry. Not whether the sign-in was ended: see `checkAccess`. */
export async function readAccess(keys: Keys, token: string, issuer: string, resource: string, now: number): Promise<AccessClaims> {
  return open<JWTPayload & AccessClaims>(keys, 'access', token, now, { issuer, audience: resource })
}

/* ---- the browser's cookie */

export async function issueSession(keys: Keys, issuer: string, held: Held, now: number): Promise<string> {
  return sign(keys, 'session', { iss: issuer, ...held }, SESSION_TTL, now)
}

export async function readSessionToken(keys: Keys, token: string, issuer: string, now: number): Promise<Held & { iat: number }> {
  return open<JWTPayload & Held & { iat: number }>(keys, 'session', token, now, { issuer })
}
