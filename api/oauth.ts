import { serve } from '../wire/api.js'
import { openWire } from '../wire/env.js'

/* Signing in from Claude: /.well-known/oauth-*, /register, /authorize and /token. */
export default { fetch: (req: Request): Promise<Response> => serve('oauth', req, openWire()) }
