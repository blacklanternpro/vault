import { createMcpHandler } from '@modelcontextprotocol/server'
import { SCOPE } from './auth.js'
import { AuthStateError } from './authState.js'
import { notSetUp, type Wire } from './env.js'
import { json } from './http.js'
import { checkAccess, prmUrlOf } from './oauth.js'
import { createServer } from './tools.js'

/*
 * /api/mcp, where Claude connects. No request reaches a tool without an access
 * token that VAULT signed for this address and whose sign-in still stands; the
 * 401 says where to get one. Only the Authorization header counts: a cookie is
 * nothing here, so no web page can act through Jake's browser.
 *
 * Each request gets a server of its own and nothing is kept between them.
 */

/** The biggest push the tools take is well under this. */
const MAX_BODY = 1024 * 1024

function unauthorized(wire: Wire, bad: boolean): Response {
  const parts = [...(bad ? ['error="invalid_token"'] : []), `resource_metadata="${prmUrlOf(wire.origin)}"`, `scope="${SCOPE}"`]
  return json({ error: bad ? 'invalid_token' : 'not signed in' }, 401, { 'WWW-Authenticate': `Bearer ${parts.join(', ')}` })
}

export async function handleMcp(req: Request, wire: Wire | null): Promise<Response> {
  if (!wire) return notSetUp()
  const bearer = /^Bearer +([\w.~+/=-]+)$/i.exec(req.headers.get('authorization') ?? '')?.[1]
  if (!bearer) return unauthorized(wire, false)
  try {
    if (!(await checkAccess(bearer, wire))) return unauthorized(wire, true)
  } catch (err) {
    if (!(err instanceof AuthStateError)) throw err
    return json({ error: 'unavailable' }, 503)
  }
  const res = await createMcpHandler(() => createServer(wire), {
    maxRequestBodySize: MAX_BODY,
    // The tools never change while it runs, so there is nothing to listen for, and an open stream is paid for by the second.
    maxSubscriptions: 0,
    // The message could quote what was sent.
    onerror: (err) => console.error('vault mcp:', err.constructor.name),
  }).fetch(req)
  res.headers.set('Cache-Control', 'no-store')
  return res
}
