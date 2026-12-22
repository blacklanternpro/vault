import { serve } from '../wire/api.js'
import { openWire } from '../wire/env.js'

/* Its kept copies: /api/history, /api/history/<id> and /api/restore. */
export default { fetch: (req: Request): Promise<Response> => serve('history', req, openWire()) }
