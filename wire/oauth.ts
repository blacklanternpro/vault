import {
  AuthError,
  cimdHostAllowed,
  isChallenge,
  isLoopbackUri,
  issueClientId,
  issueCode,
  issueTokens,
  issueTxn,
  pkceMatches,
  readAccess,
  readClientId,
  readCode,
  readRefresh,
  readTxn,
  redirectAllowed,
  redirectMatches,
  SCOPE,
  type AccessClaims,
  type AuthRequest,
} from './auth.js'
import { AuthStateError, isSignedIn, redeemCode, rotateRefresh, tryPassphrase } from './authState.js'
import { notSetUp, type Wire } from './env.js'
import { readText } from './http.js'
import { authorizePage, errorPage, PAGE_HEADERS } from './page.js'

/*
 * The authorization server Claude signs in through, as one Web-standard
 * handler. Vercel rewrites send /.well-known/oauth-*, /register, /authorize and
 * /token here with ?op=…; a test calls it directly. Every address it hands out
 * is built on VAULT_ORIGIN, never on what a request says about itself.
 */

export const MCP_PATH = '/api/mcp'

const nowMs = (wire: Wire) => wire.now?.() ?? Date.now()
const nowSec = (wire: Wire) => Math.floor(nowMs(wire) / 1000)

export const resourceOf = (origin: string) => origin + MCP_PATH
export const prmUrlOf = (origin: string) => `${origin}/.well-known/oauth-protected-resource${MCP_PATH}`

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version', 'Access-Control-Max-Age': '86400' }

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS, ...extra } })
}

function oauthError(code: string, description: string, status = 400): Response {
  return json({ error: code, error_description: description }, status, { 'Cache-Control': 'no-store' })
}

function html(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, { status, headers: { ...PAGE_HEADERS, ...extra } })
}

/* -------------------------------------------------------------- metadata */

export function protectedResourceMetadata(origin: string) {
  return {
    resource: resourceOf(origin),
    authorization_servers: [origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'VAULT',
  }
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/authorize`,
    token_endpoint: `${origin}/token`,
    registration_endpoint: `${origin}/register`,
    scopes_supported: [SCOPE, 'offline_access'],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  }
}

/* --------------------------------------------------------------- clients */

/** `label` is null for a client that registered itself: nothing vouches for its name, so it goes by the host it sends Jake back to. */
type Client = { id: string; label: string | null; redirectUris: string[] }

const MAX_CIMD_BYTES = 16 * 1024

async function fetchCimd(clientId: string, fetchImpl: typeof fetch): Promise<Client> {
  let url: URL
  try {
    url = new URL(clientId)
  } catch {
    throw new AuthError('invalid_client', 'client_id is not a URL')
  }
  if (url.protocol !== 'https:' || !cimdHostAllowed(url.hostname) || url.port || url.username || url.hash) {
    throw new AuthError('invalid_client', `client metadata from ${url.hostname} is not accepted here`)
  }
  let res: Response
  try {
    res = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } })
  } catch {
    throw new AuthError('invalid_client', 'could not fetch the client metadata document')
  }
  if (!res.ok) throw new AuthError('invalid_client', `client metadata document answered ${res.status}`)
  const text = await readText(res, MAX_CIMD_BYTES).catch(() => {
    throw new AuthError('invalid_client', 'could not fetch the client metadata document')
  })
  if (text === null) throw new AuthError('invalid_client', 'client metadata document too large')
  let doc: { client_id?: unknown; client_name?: unknown; redirect_uris?: unknown }
  try {
    doc = JSON.parse(text)
  } catch {
    throw new AuthError('invalid_client', 'client metadata document is not JSON')
  }
  if (doc.client_id !== clientId) throw new AuthError('invalid_client', 'client metadata document names a different client_id')
  if (!Array.isArray(doc.redirect_uris) || !doc.redirect_uris.every((u) => typeof u === 'string')) throw new AuthError('invalid_client', 'client metadata document has no redirect_uris')
  // Name the host of the client_id URL, not the self-asserted client_name.
  return { id: clientId, label: `Claude (${url.hostname})`, redirectUris: doc.redirect_uris as string[] }
}

async function resolveClient(clientId: string, wire: Wire): Promise<Client> {
  if (!clientId) throw new AuthError('invalid_client', 'missing client_id')
  if (clientId.startsWith('https://')) return fetchCimd(clientId, wire.fetchImpl ?? fetch)
  const reg = await readClientId(wire.keys, clientId, nowSec(wire))
  return { id: clientId, label: null, redirectUris: reg.redirect_uris }
}

/* -------------------------------------------------------------- register */

async function register(req: Request, wire: Wire): Promise<Response> {
  if (req.method !== 'POST') return oauthError('invalid_request', 'POST a JSON client registration', 405)
  let body: { redirect_uris?: unknown; client_name?: unknown; grant_types?: unknown; response_types?: unknown }
  try {
    const text = await readText(req, 8192)
    if (text === null) return oauthError('invalid_client_metadata', 'registration too large')
    body = JSON.parse(text) ?? {}
  } catch {
    return oauthError('invalid_client_metadata', 'body is not JSON')
  }
  const uris = body.redirect_uris
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === 'string')) {
    return oauthError('invalid_redirect_uri', 'redirect_uris must be a non-empty list of URLs')
  }
  const refused = (uris as string[]).filter((u) => !redirectAllowed(u))
  if (refused.length) return oauthError('invalid_redirect_uri', `not allowed here: ${refused.join(', ')} (only Claude's callbacks and loopback)`)
  const name = typeof body.client_name === 'string' ? body.client_name.slice(0, 80) : undefined
  const clientId = await issueClientId(wire.keys, { redirect_uris: uris as string[] }, nowSec(wire))
  return json(
    {
      client_id: clientId,
      client_id_issued_at: nowSec(wire),
      redirect_uris: uris,
      client_name: name,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    },
    201,
    { 'Cache-Control': 'no-store' },
  )
}

/* ------------------------------------------------------------- authorize */

function redirectWith(uri: string, params: Record<string, string>): Response {
  const u = new URL(uri)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  return new Response(null, { status: 302, headers: { Location: u.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
}

async function authorizeGet(req: Request, wire: Wire): Promise<Response> {
  const { origin } = wire
  const q = new URL(req.url).searchParams
  const p = (k: string) => q.get(k) ?? ''
  let client: Client
  try {
    client = await resolveClient(p('client_id'), wire)
  } catch (err) {
    return html(errorPage(err instanceof AuthError ? err.message : 'unknown client'), 400)
  }
  // Until the redirect URI is proven, errors are shown here, never sent anywhere.
  let redirectUri = p('redirect_uri')
  if (!redirectUri) {
    if (client.redirectUris.length !== 1) return html(errorPage('redirect_uri is required'), 400)
    redirectUri = client.redirectUris[0]
  }
  if (!client.redirectUris.some((r) => redirectMatches(redirectUri, r)) || !redirectAllowed(redirectUri)) {
    return html(errorPage(`${redirectUri} is not a redirect this client may use`), 400)
  }
  const state = p('state')
  const back = (error: string, description: string) => redirectWith(redirectUri, { error, error_description: description, ...(state ? { state } : {}), iss: origin })
  if (p('response_type') !== 'code') return back('unsupported_response_type', 'only response_type=code')
  if (!state) return back('invalid_request', 'state is required')
  if (p('code_challenge_method') !== 'S256' || !isChallenge(p('code_challenge'))) return back('invalid_request', 'PKCE with code_challenge_method=S256 is required')
  const resource = p('resource') || resourceOf(origin)
  if (resource.replace(/\/$/, '') !== resourceOf(origin)) return back('invalid_target', `this server issues tokens for ${resourceOf(origin)} only`)

  const request: AuthRequest = { client_id: client.id, redirect_uri: redirectUri, code_challenge: p('code_challenge'), state, resource: resourceOf(origin), scope: SCOPE, label: client.label ?? new URL(redirectUri).hostname }
  return html(passphrasePage(await issueTxn(wire.keys, request, nowSec(wire)), request))
}

function passphrasePage(txn: string, request: AuthRequest, error?: string): string {
  return authorizePage({ txn, clientLabel: request.label, returnHost: new URL(request.redirect_uri).host, loopback: isLoopbackUri(request.redirect_uri), error })
}

async function authorizePost(req: Request, wire: Wire): Promise<Response> {
  let form: URLSearchParams
  let request: AuthRequest
  try {
    form = await readForm(req)
    request = await readTxn(wire.keys, form.get('txn') ?? '', nowSec(wire))
  } catch {
    return html(errorPage('this sign-in page expired. go back to Claude and press connect again.'), 400)
  }
  // The redirect was checked when the txn was signed; the list may have changed since.
  if (!redirectAllowed(request.redirect_uri)) return html(errorPage('that redirect is not allowed.'), 400)
  const back = (params: Record<string, string>) => redirectWith(request.redirect_uri, { ...params, state: request.state, iss: wire.origin })
  if (form.get('deny')) return back({ error: 'access_denied', error_description: 'the owner said no' })

  const tried = await tryPassphrase(wire.store, form.get('passphrase') ?? '', wire.passphrase, nowMs(wire))
  if (!tried.ok) {
    const again = (error: string) => passphrasePage(form.get('txn') ?? '', request, error)
    if (!tried.lockedFor) return html(again('wrong passphrase.'), 401)
    return html(again(`too many wrong. locked for ${Math.ceil(tried.lockedFor / 60_000)} min.`), 429, { 'Retry-After': String(Math.ceil(tried.lockedFor / 1000)) })
  }
  return back({ code: await issueCode(wire.keys, request, tried.version, nowSec(wire)) })
}

/* ----------------------------------------------------------------- token */

async function readForm(req: Request): Promise<URLSearchParams> {
  const type = req.headers.get('content-type') ?? ''
  const text = await readText(req, 16 * 1024)
  if (text === null) throw new AuthError('invalid_request', 'body too large')
  if (type.includes('application/json')) {
    const obj = JSON.parse(text) as Record<string, unknown>
    return new URLSearchParams(Object.entries(obj).map(([k, v]) => [k, String(v)]))
  }
  return new URLSearchParams(text)
}

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

async function token(req: Request, wire: Wire): Promise<Response> {
  if (req.method !== 'POST') return oauthError('invalid_request', 'POST application/x-www-form-urlencoded', 405)
  let form: URLSearchParams
  try {
    form = await readForm(req)
  } catch {
    return oauthError('invalid_request', 'could not read the request body')
  }
  const f = (k: string) => form.get(k) ?? ''
  const { keys, store, origin } = wire
  const resource = resourceOf(origin)
  const now = nowSec(wire)
  const checkResource = (granted: string) => {
    if (granted !== resource || (f('resource') && f('resource').replace(/\/$/, '') !== resource)) throw new AuthError('invalid_target', 'wrong resource')
  }
  try {
    // Both: every check that costs nothing first, and the one that uses the token up last.
    if (f('grant_type') === 'authorization_code') {
      const code = await readCode(keys, f('code'), now)
      if (!f('client_id') || f('client_id') !== code.cid) throw new AuthError('invalid_grant', 'code was issued to another client')
      if (f('redirect_uri') && f('redirect_uri') !== code.ru) throw new AuthError('invalid_grant', 'redirect_uri does not match')
      if (!pkceMatches(f('code_verifier'), code.cc)) throw new AuthError('invalid_grant', 'PKCE verification failed')
      checkResource(code.res)
      const held = await redeemCode(store, code, nowMs(wire))
      if (!held) throw new AuthError('invalid_grant', 'code was already used')
      return json(await issueTokens(keys, { issuer: origin, resource, clientId: code.cid, scope: code.scope, held: { sid: held.sid, v: held.v }, refreshId: held.rid }, now), 200, NO_STORE)
    }
    if (f('grant_type') === 'refresh_token') {
      const old = await readRefresh(keys, f('refresh_token'), origin, now)
      if (f('client_id') && f('client_id') !== old.cid) throw new AuthError('invalid_grant', 'refresh token was issued to another client')
      checkResource(old.res)
      const refreshId = await rotateRefresh(store, old, nowMs(wire))
      if (!refreshId) throw new AuthError('invalid_grant', 'this sign-in has ended')
      return json(await issueTokens(keys, { issuer: origin, resource, clientId: old.cid, scope: old.scope, held: { sid: old.sid, v: old.v }, refreshId }, now), 200, NO_STORE)
    }
    return oauthError('unsupported_grant_type', 'authorization_code or refresh_token')
  } catch (err) {
    if (err instanceof AuthError) return oauthError(err.code, err.message, err.code === 'invalid_client' ? 401 : 400)
    throw err
  }
}

/**
 * For the MCP route: what a bearer token says, or null if it is bad, expired, or
 * its sign-in has ended. Throws AuthStateError when that cannot be known: answer 503.
 */
export async function checkAccess(bearer: string, wire: Wire): Promise<AccessClaims | null> {
  let claims: AccessClaims
  try {
    claims = await readAccess(wire.keys, bearer, wire.origin, resourceOf(wire.origin), nowSec(wire))
  } catch {
    return null
  }
  return (await isSignedIn(wire.store, claims, nowMs(wire))) ? claims : null
}

/* ---------------------------------------------------------------- router */

export async function handleOAuth(req: Request, op: string | null, wire: Wire | null): Promise<Response> {
  if (!wire) return notSetUp()
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })
  try {
    switch (op) {
      case 'prm':
        return json(protectedResourceMetadata(wire.origin), 200, { 'Cache-Control': 'max-age=300' })
      case 'as':
        return json(authorizationServerMetadata(wire.origin), 200, { 'Cache-Control': 'max-age=300' })
      case 'register':
        return await register(req, wire)
      case 'authorize':
        if (req.method === 'GET') return await authorizeGet(req, wire)
        if (req.method === 'POST') return await authorizePost(req, wire)
        return html(errorPage('GET or POST only.'), 405)
      case 'token':
        return await token(req, wire)
      default:
        return oauthError('invalid_request', 'no such route', 404)
    }
  } catch (err) {
    if (!(err instanceof AuthStateError)) throw err
    return op === 'authorize' ? html(errorPage('the sign-in state could not be read or written, so nobody can sign in. try again in a minute.'), 503) : oauthError('temporarily_unavailable', 'try again in a minute', 503)
  }
}
