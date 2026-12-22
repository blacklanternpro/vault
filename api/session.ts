import { serve } from '../wire/api.js'
import { openWire } from '../wire/env.js'

/* Signing in from a browser: /api/session, /api/signins and /api/unlock. */
export default { fetch: (req: Request): Promise<Response> => serve('session', req, openWire()) }
